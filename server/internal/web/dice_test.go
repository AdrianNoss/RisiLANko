package web

import (
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// startTwoPlayerGame bringt Anna und Ben bis in die Planung von Runde 1.
func startTwoPlayerGame(t *testing.T, timing Timing) (a, b *wsClient, view map[string]any) {
	t.Helper()
	return startTwoPlayerGameOn(t, testServerWith(t, timing))
}

func startTwoPlayerGameOn(t *testing.T, ts *testSrv) (a, b *wsClient, view map[string]any) {
	t.Helper()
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
	// Aufstellung, dann die Verstärkung der ersten Runde: nach beiden blinken
	// die neuen Armeen, beide bestätigen, dann beginnt die nächste Phase.
	for _, next := range []string{"reinforce", "planning"} {
		a.send(map[string]any{"t": "orders", "orders": map[string]any{}})
		b.send(map[string]any{"t": "orders", "orders": map[string]any{}})
		confirmed := false
		for {
			m := a.next("game")
			v := m["view"].(map[string]any)
			gate, _ := m["gate"].(map[string]any)
			if gate != nil && !confirmed {
				if gate["kind"] != "reinforce" || v["phase"] != next || m["deadline"].(float64) != 0 {
					t.Fatalf("erwartet Bestätigung vor %s ohne Uhr: %v", next, m)
				}
				a.send(map[string]any{"t": "orders", "orders": map[string]any{}})
				a.next("error") // vor der Bestätigung keine Befehle
				a.send(map[string]any{"t": "confirm"})
				b.send(map[string]any{"t": "confirm"})
				confirmed = true
			}
			if gate == nil && v["phase"] == next && confirmed {
				// Phasenzeit 0 = ohne Zeitlimit, sonst läuft eine Uhr.
				limit := ts.timing.Reinforce
				if next == "planning" {
					limit = ts.timing.Planning
				}
				if (m["deadline"].(float64) != 0) != (limit > 0) {
					t.Fatalf("%s: Uhr %v passt nicht zur Phasenzeit %v", next, m["deadline"], limit)
				}
				if next == "planning" {
					return a, b, v
				}
				break
			}
		}
	}
	panic("unerreichbar")
}

// fastGates: Pausen an den Übergängen fast null, damit Tests schnell laufen.
func fastGates(timing Timing) Timing {
	timing.Highlight = time.Millisecond
	timing.StagePause = time.Millisecond
	return timing
}

// confirmGates bestätigt für c jedes Tor, an dem c gefragt ist, und liefert
// die Nachricht, für die stop true ergibt. kinds sammelt die gesehenen Tore.
func confirmGates(t *testing.T, c *wsClient, me string, kinds *[]string, stop func(m map[string]any) bool) map[string]any {
	t.Helper()
	for {
		m := c.next("game")
		if gate, _ := m["gate"].(map[string]any); gate != nil && gate["kind"] != "" {
			if kinds != nil && (len(*kinds) == 0 || (*kinds)[len(*kinds)-1] != gate["kind"]) {
				*kinds = append(*kinds, gate["kind"].(string))
			}
			players, _ := gate["players"].([]any)
			for _, p := range players {
				p := p.(map[string]any)
				if p["id"] == me && p["ready"] != true {
					c.send(map[string]any{"t": "confirm"})
				}
			}
		}
		if stop(m) {
			return m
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
	timing := fastGates(DefaultTiming())
	timing.AutoDice = 0 // ohne Zeitlimit: nur die Knöpfe würfeln
	timing.Confirm = 0  // ohne Zeitlimit: alle müssen bestätigen
	timing.Review = 10 * time.Millisecond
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

	// Ben bestätigt die Verstärkung und den Kampfbeginn im Hintergrund.
	bDone := make(chan []string, 1)
	go func() {
		var kinds []string
		confirmGates(t, b, other, &kinds, func(m map[string]any) bool {
			g, _ := m["gate"].(map[string]any)
			if g == nil || g["kind"] != "battle" {
				return false
			}
			for _, p := range g["players"].([]any) {
				if p := p.(map[string]any); p["id"] == other && p["ready"] == true {
					return true
				}
			}
			return false
		})
		bDone <- kinds
	}()
	// Der Kampf wartet auf beide Knöpfe.
	var kinds []string
	m := confirmGates(t, a, me, &kinds, func(m map[string]any) bool {
		l := liveOf(m)
		return l != nil && l["waiting"] == true
	})
	live := liveOf(m)
	got := <-bDone
	// Bens Strom kann noch Nachrichten von der Verstärkung davor enthalten.
	got = slices.DeleteFunc(got, func(k string) bool { return k == "reinforce" })
	if len(got) < 3 || got[0] != "attacks" || got[1] != "stage" || got[2] != "battle" {
		t.Fatalf("Übergänge vor dem Kampf: %v", got)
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
	// Durchkämpfen: der Rest läuft ohne Knöpfe. Am Ende bleibt der Kampf
	// offen, bis der Sieger bestätigt.
	if live != nil {
		a.send(map[string]any{"t": "dice", "action": "blitz"})
	}
	var result map[string]any
	for result == nil {
		m := a.next("game")
		if g, _ := m["gate"].(map[string]any); g != nil && g["kind"] == "result" {
			result = m
		}
	}
	l := liveOf(result)
	if l == nil || l["over"] != true {
		t.Fatalf("Kampffenster muss beim Ergebnis offen bleiben: %v", result)
	}
	winner := l["winner"].(string)
	waiting := result["gate"].(map[string]any)["players"].([]any)
	if len(waiting) != 1 || waiting[0].(map[string]any)["id"] != winner {
		t.Fatalf("nur der Sieger bestätigt: %v", waiting)
	}
	loser := b
	if winner == other {
		loser = a
	}
	loser.send(map[string]any{"t": "confirm"})
	loser.next("error")
	winnerConn := a
	if winner == other {
		winnerConn = b
	}
	winnerConn.send(map[string]any{"t": "confirm"})
	// Nach den Kämpfen und dem Rückblick folgt die Bewegungsphase mit eigener Uhr.
	for {
		m := a.next("game")
		v := m["view"].(map[string]any)
		if v["phase"] == "finished" {
			return
		}
		if v["phase"] == "move" {
			if m["deadline"].(float64) == 0 {
				t.Fatal("die Bewegungsphase braucht eine Uhr")
			}
			return
		}
	}
}

func TestAutoDiceAfterTimeout(t *testing.T) {
	timing := fastGates(DefaultTiming())
	timing.AutoDice = 50 * time.Millisecond
	timing.Confirm = 50 * time.Millisecond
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
	// Niemand drückt oder bestätigt: nach der Wartezeit geht es von selbst weiter.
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
