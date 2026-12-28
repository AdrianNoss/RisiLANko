package web

import (
	"strings"
	"testing"
)

func TestPactOverWebSocket(t *testing.T) {
	a, b, view := startTwoPlayerGame(t, fastGates(DefaultTiming()))
	me := view["you"].(map[string]any)["playerId"].(string)
	var other string
	for _, p := range view["players"].([]any) {
		if id := p.(map[string]any)["id"].(string); id != me {
			other = id
		}
	}

	a.send(map[string]any{"t": "pact", "action": "offer", "to": other, "rounds": 99})
	if msg := a.next("error")["message"].(string); !strings.Contains(msg, "1 bis 10") {
		t.Fatalf("Laufzeit wird geprüft: %q", msg)
	}
	a.send(map[string]any{"t": "pact", "action": "offer", "to": other, "rounds": 2})
	for {
		v := b.next("game")["view"].(map[string]any)
		if offers := v["you"].(map[string]any)["offers"].([]any); len(offers) == 1 {
			break
		}
	}
	b.send(map[string]any{"t": "pact", "action": "accept", "to": me})
	for {
		v := a.next("game")["view"].(map[string]any)
		pacts := v["pacts"].([]any)
		if len(pacts) == 1 {
			p := pacts[0].(map[string]any)
			// In der Planung von Runde 1 geschlossen: gilt in Runde 2 und 3.
			if p["since"].(float64) != 2 || p["until"].(float64) != 3 {
				t.Fatalf("Pakt Runde 2 bis 3 erwartet: %v", p)
			}
			break
		}
	}

	// Einvernehmlich beenden: a schlägt vor, b lehnt ab, a schlägt wieder vor, b stimmt zu.
	waitEndBy := func(c *wsClient, want string) {
		t.Helper()
		for {
			pacts := c.next("game")["view"].(map[string]any)["pacts"].([]any)
			if len(pacts) == 1 {
				if by, _ := pacts[0].(map[string]any)["endBy"].(string); by == want {
					return
				}
			}
		}
	}
	a.send(map[string]any{"t": "pact", "action": "end", "to": other})
	waitEndBy(b, me)
	b.send(map[string]any{"t": "pact", "action": "keep", "to": me})
	waitEndBy(b, "")
	a.send(map[string]any{"t": "pact", "action": "end", "to": other})
	waitEndBy(b, me)
	b.send(map[string]any{"t": "pact", "action": "end", "to": me})
	for len(b.next("game")["view"].(map[string]any)["pacts"].([]any)) > 0 {
	}
}
