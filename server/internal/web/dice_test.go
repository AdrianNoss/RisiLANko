package web

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// startTwoPlayerGame bringt Anna und Ben bis in die Planung von Runde 1.
func startTwoPlayerGame(t *testing.T, timing Timing) (a, b *wsClient, view map[string]any) {
	t.Helper()
	ts := testServerWith(t, timing)
	a = dial(t, ts, "")
	a.next("welcome")
	b = dial(t, ts, "")
	b.next("welcome")
	// Anna tritt zuerst bei und ist damit Gastgeberin. Erst danach kommt Ben,
	// sonst entscheidet die Reihenfolge der Verbindungen.
	a.send(map[string]any{"t": "join", "name": "Anna"})
	waitLobby(t, a, func(st map[string]any) bool { return len(st["spectators"].([]any)) == 1 })
	b.send(map[string]any{"t": "join", "name": "Ben"})
	a.send(map[string]any{"t": "takeSeat", "seat": 0})
	b.send(map[string]any{"t": "takeSeat", "seat": 1})
	a.send(map[string]any{"t": "setReady", "ready": true})
	b.send(map[string]any{"t": "setReady", "ready": true})
	for {
		seats := a.next("lobby")["state"].(map[string]any)["seats"].([]any)
		if seatReady(seats, 0) && seatReady(seats, 1) {
			break
		}
	}
	a.send(map[string]any{"t": "startGame"})
	a.next("game")
	a.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	b.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	for {
		v := a.next("game")["view"].(map[string]any)
		if v["phase"] == "planning" {
			return a, b, v
		}
	}
}

// attackFor sucht ein Gebiet von me mit mindestens 2 Armeen neben einem Gebiet von other.
func attackFor(t *testing.T, view map[string]any, me, other string) (from, to string, armies int) {
	t.Helper()
	terr := view["territories"].(map[string]any)
	maps := loadTestMap(t)
	for _, l := range maps.Links {
		for _, pair := range [][2]string{{l.A, l.B}, {l.B, l.A}} {
			f := terr[pair[0]].(map[string]any)
			g := terr[pair[1]].(map[string]any)
			if f["owner"] == me && g["owner"] == other && f["armies"].(float64) >= 2 {
				return pair[0], pair[1], int(f["armies"].(float64)) - 1
			}
		}
	}
	t.Fatal("kein möglicher Angriff gefunden")
	return
}

func liveOf(m map[string]any) map[string]any {
	v, _ := m["view"].(map[string]any)
	if v == nil {
		return nil
	}
	l, _ := v["live"].(map[string]any)
	return l
}

func TestDiceButtonsDriveBattle(t *testing.T) {
	timing := DefaultTiming()
	timing.AutoDice = 0 // ohne Zeitlimit: nur die Knöpfe würfeln
	timing.RollPace = time.Millisecond
	a, b, view := startTwoPlayerGame(t, timing)
	me := view["you"].(map[string]any)["playerId"].(string)
	var other string
	for _, p := range view["players"].([]any) {
		if id := p.(map[string]any)["id"].(string); id != me {
			other = id
		}
	}
	from, to, n := attackFor(t, view, me, other)
	a.send(map[string]any{"t": "orders", "orders": map[string]any{"attacks": []any{map[string]any{"from": from, "to": to, "armies": n}}}})
	b.send(map[string]any{"t": "orders", "orders": map[string]any{}})

	// Der Kampf wartet auf beide Knöpfe.
	var live map[string]any
	for live == nil || live["waiting"] != true {
		live = liveOf(a.next("game"))
	}
	if live["attacker"] != me || live["target"] != to || live["canRetreat"] != true {
		t.Fatalf("falscher Kampf: %v", live)
	}
	a.send(map[string]any{"t": "dice", "action": "roll"})
	for live["attackerReady"] != true {
		live = liveOf(b.next("game"))
	}
	if len(live["rolls"].([]any)) != 0 {
		t.Fatal("ohne Bens Knopf wird nicht gewürfelt")
	}
	// Zuschauer und Fremde dürfen nicht würfeln: Ben ist Verteidiger, darf also.
	b.send(map[string]any{"t": "dice", "action": "retreat"})
	b.next("error")
	b.send(map[string]any{"t": "dice", "action": "roll"})
	for live == nil || len(live["rolls"].([]any)) == 0 {
		live = liveOf(a.next("game"))
		if live == nil {
			break // Kampf schon mit dem ersten Wurf entschieden
		}
	}
	// Durchkämpfen: der Rest läuft ohne Knöpfe bis zum Rückblick.
	a.send(map[string]any{"t": "dice", "action": "blitz"})
	deadline := time.After(10 * time.Second)
	for {
		select {
		case <-deadline:
			t.Fatal("Auflösung endet nicht")
		default:
		}
		v := a.next("game")["view"].(map[string]any)
		if v["phase"] == "review" || v["phase"] == "finished" {
			return
		}
	}
}

func TestAutoDiceAfterTimeout(t *testing.T) {
	timing := DefaultTiming()
	timing.AutoDice = 50 * time.Millisecond
	timing.RollPace = time.Millisecond
	a, b, view := startTwoPlayerGame(t, timing)
	me := view["you"].(map[string]any)["playerId"].(string)
	var other string
	for _, p := range view["players"].([]any) {
		if id := p.(map[string]any)["id"].(string); id != me {
			other = id
		}
	}
	from, to, n := attackFor(t, view, me, other)
	a.send(map[string]any{"t": "orders", "orders": map[string]any{"attacks": []any{map[string]any{"from": from, "to": to, "armies": n}}}})
	b.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	// Niemand drückt: nach der Wartezeit wird automatisch gewürfelt.
	for {
		v := a.next("game")["view"].(map[string]any)
		if v["phase"] == "review" || v["phase"] == "finished" {
			return
		}
	}
}

func loadTestMap(t *testing.T) *gamemap.Map {
	t.Helper()
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	return l.Map
}
