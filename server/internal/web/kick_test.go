package web

import "testing"

// Der entfernte Spieler erfährt es in allen offenen Tabs und wird getrennt,
// die anderen sehen den Platz frei.
func TestHostKicksPlayer(t *testing.T) {
	ts := testServer(t)
	a := dial(t, ts, "")
	a.next("welcome")
	a.send(map[string]any{"t": "join", "name": "Anna"})
	b := dial(t, ts, "")
	w := b.next("welcome")
	b.send(map[string]any{"t": "join", "name": "Ben"})
	b.send(map[string]any{"t": "takeSeat", "seat": 1})
	b2 := dial(t, ts, w["token"].(string))
	b2.next("welcome")
	waitLobby(t, a, func(st map[string]any) bool { return st["seats"].([]any)[1] != nil })

	a.send(map[string]any{"t": "kick", "playerId": w["playerId"]})
	for _, c := range []*wsClient{b, b2} {
		if d := c.next("denied"); d["reason"] != "kicked" {
			t.Fatalf("Grund kicked erwartet: %v", d)
		}
		for {
			if _, _, err := c.conn.Read(t.Context()); err != nil {
				break
			}
		}
	}
	waitLobby(t, a, func(st map[string]any) bool {
		return st["seats"].([]any)[1] == nil && len(st["spectators"].([]any)) == 1
	})
}
