package web

import "testing"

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
