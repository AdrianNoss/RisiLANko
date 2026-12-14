package web

import (
	"context"
	"encoding/json"
	"slices"
	"testing"
	"time"
)

func TestChatScopes(t *testing.T) {
	ts := testServer(t)
	join := func(name string) (*wsClient, string) {
		c := dial(t, ts, "")
		id := c.next("welcome")["playerId"].(string)
		c.send(map[string]any{"t": "join", "name": name})
		waitLobby(t, c, func(st map[string]any) bool {
			for _, s := range st["spectators"].([]any) {
				if s.(map[string]any)["playerId"] == id {
					return true
				}
			}
			return false
		})
		return c, id
	}
	anna, _ := join("Anna")
	ben, benID := join("Ben")
	clara, _ := join("Clara")

	anna.send(map[string]any{"t": "chat", "text": "nur für Ben", "to": benID})
	got := ben.next("chat")
	if got["text"] != "nur für Ben" || got["scope"] != "private" || got["toName"] != "Ben" {
		t.Fatalf("Ben bekommt die private Nachricht: %v", got)
	}
	if echo := anna.next("chat"); echo["scope"] != "private" {
		t.Fatalf("Anna sieht ihre private Nachricht: %v", echo)
	}
	anna.send(map[string]any{"t": "chat", "text": "an alle"})
	if got := clara.next("chat"); got["text"] != "an alle" {
		t.Fatalf("Clara darf die private Nachricht nicht sehen, bekam %v", got)
	}

	// Ohne Teams gibt es keinen Teamchat.
	anna.send(map[string]any{"t": "chat", "text": "Team?", "to": "team"})
	if msg := anna.next("error")["message"]; msg != "Du spielst in keinem Team." {
		t.Fatalf("Fehler erwartet, %v", msg)
	}
	anna.send(map[string]any{"t": "chat", "text": "x", "to": "unbekannt"})
	if msg := anna.next("error")["message"]; msg != "Diesen Spieler gibt es nicht." {
		t.Fatalf("Fehler erwartet, %v", msg)
	}
}

func TestTeamChatInLobby(t *testing.T) {
	ts := testServer(t)
	anna := dial(t, ts, "")
	anna.next("welcome")
	anna.send(map[string]any{"t": "join", "name": "Anna"})
	waitLobby(t, anna, func(st map[string]any) bool { return len(st["spectators"].([]any)) == 1 })
	others := []*wsClient{}
	for _, name := range []string{"Ben", "Clara"} {
		c := dial(t, ts, "")
		c.next("welcome")
		c.send(map[string]any{"t": "join", "name": name})
		others = append(others, c)
	}
	anna.send(map[string]any{"t": "setVariant", "variant": map[string]any{"mode": "world", "roundLimit": 12, "teams": true}})
	waitLobby(t, anna, func(st map[string]any) bool {
		return st["variant"].(map[string]any)["teams"] == true && len(st["spectators"].([]any)) == 3
	})
	// Plätze 0 und 2 sind Team 1, Platz 1 ist Team 2.
	anna.send(map[string]any{"t": "takeSeat", "seat": 0})
	others[0].send(map[string]any{"t": "takeSeat", "seat": 1})
	others[1].send(map[string]any{"t": "takeSeat", "seat": 2})
	waitLobby(t, anna, func(st map[string]any) bool {
		seats := st["seats"].([]any)
		return seats[0] != nil && seats[1] != nil && seats[2] != nil
	})
	anna.send(map[string]any{"t": "chat", "text": "Plan", "to": "team"})
	if got := others[1].next("chat"); got["text"] != "Plan" || got["scope"] != "team" {
		t.Fatalf("Clara aus Team 1 bekommt die Teamnachricht: %v", got)
	}
	anna.send(map[string]any{"t": "chat", "text": "Hallo alle"})
	if got := others[0].next("chat"); got["text"] != "Hallo alle" {
		t.Fatalf("Ben aus Team 2 darf die Teamnachricht nicht sehen, bekam %v", got)
	}
}

func TestChatEasterEgg(t *testing.T) {
	ts := testServer(t)
	join := func(name string) *wsClient {
		c := dial(t, ts, "")
		c.next("welcome")
		c.send(map[string]any{"t": "join", "name": name})
		return c
	}
	anna := join("Anna")
	ben := join("Ben")
	waitLobby(t, ben, func(st map[string]any) bool { return len(st["spectators"].([]any)) == 2 })

	// Auch privat an Ben geht der Sound an alle, die Eingabe bleibt unsichtbar.
	anna.send(map[string]any{"t": "chat", "text": " /Aquaman ", "to": "x"})
	anna.send(map[string]any{"t": "chat", "text": "/autobahn"}) // zu schnell, wird verschluckt
	anna.send(map[string]any{"t": "chat", "text": "danach"})
	for _, c := range []*wsClient{anna, ben} {
		var eggs []any
		for {
			m := c.nextOf("easterEgg", "chat")
			if m["t"] == "chat" {
				if m["text"] != "danach" {
					t.Fatalf("Befehl darf nicht im Chat stehen: %v", m)
				}
				break
			}
			eggs = append(eggs, m["name"])
		}
		if len(eggs) != 1 || eggs[0] != "aquaman" {
			t.Fatalf("genau ein Sound erwartet, bekam %v", eggs)
		}
	}
}

// nextOf liefert die nächste Nachricht eines der genannten Typen.
func (c *wsClient) nextOf(types ...string) map[string]any {
	c.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for {
		_, data, err := c.conn.Read(ctx)
		if err != nil {
			c.t.Fatalf("warte auf %v: %v", types, err)
		}
		var m map[string]any
		_ = json.Unmarshal(data, &m)
		if t, _ := m["t"].(string); slices.Contains(types, t) {
			return m
		}
	}
}
