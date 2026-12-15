package web

import (
	"testing"

	"github.com/coder/websocket"
)

// Wer mitten in der Partie ohne Token zurückkommt, etwa von einem anderen
// Gerät, übernimmt seinen Platz wieder und bekommt sein Token und seine Sicht.
func TestReclaimSeatDuringGame(t *testing.T) {
	ts := testServerWith(t, fastGates(DefaultTiming()))
	a, b, view := startTwoPlayerGameOn(t, ts)
	var benID string
	for _, p := range view["players"].([]any) {
		if p := p.(map[string]any); p["name"] == "Ben" {
			benID = p["id"].(string)
		}
	}
	b.conn.Close(websocket.StatusNormalClosure, "")
	waitLobby(t, a, func(st map[string]any) bool {
		return st["seats"].([]any)[1].(map[string]any)["connected"] == false
	})

	c := dial(t, ts, "")
	if w := c.next("welcome"); w["name"] != "" {
		t.Fatalf("neuer Browser sollte ohne Namen starten: %v", w)
	}
	c.send(map[string]any{"t": "reclaim", "playerId": benID})
	w := c.next("welcome")
	if w["playerId"] != benID || w["name"] != "Ben" || w["token"] == "" {
		t.Fatalf("Rückkehr fehlgeschlagen: %v", w)
	}
	g := c.next("game")
	if you, _ := g["view"].(map[string]any)["you"].(map[string]any); you == nil {
		t.Fatalf("zurückgekehrter Spieler braucht seine eigene Sicht: %v", g["view"])
	}
	waitLobby(t, a, func(st map[string]any) bool {
		return st["seats"].([]any)[1].(map[string]any)["connected"] == true && len(st["spectators"].([]any)) == 0
	})

	// Ein zweiter Versuch auf denselben, jetzt verbundenen Platz scheitert.
	d := dial(t, ts, "")
	d.next("welcome")
	d.send(map[string]any{"t": "join", "name": "Ben"})
	if msg := d.next("error")["message"].(string); msg == "" {
		t.Fatal("Fehler erwartet")
	}
}
