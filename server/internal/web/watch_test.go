package web

import "testing"

// Der Beamer läuft oft im selben Browser wie ein Feldherr und schickt dessen
// Token mit. Er bekommt trotzdem nur die Zuschauersicht und darf nichts tun.
func TestWatcherSeesOnlyPublicView(t *testing.T) {
	ts := testServerWith(t, fastGates(Timing{}))
	a, _, view := startTwoPlayerGameOn(t, ts)
	token := a.token // Annas Token liegt im selben Browser
	if view["you"] == nil {
		t.Fatal("Anna sieht ihre eigene Ansicht")
	}

	w := dialHello(t, ts, ts.session, map[string]any{"t": "hello", "token": token, "watch": true})
	wel := w.next("welcome")
	if wel["playerId"] != "" || wel["token"] != "" {
		t.Fatalf("Beamer bekommt keine Spieler-ID und kein Token: %v", wel)
	}
	v := w.next("game")["view"].(map[string]any)
	if v["you"] != nil {
		t.Fatalf("Beamer sieht private Daten: %v", v["you"])
	}
	if v["phase"] != "planning" {
		t.Fatalf("Beamer sieht die laufende Partie: %v", v["phase"])
	}
	for _, msg := range []map[string]any{
		{"t": "join", "name": "Beamer"},
		{"t": "orders", "orders": map[string]any{}},
		{"t": "chat", "text": "hallo"},
		{"t": "confirm"},
		{"t": "dice", "action": "roll"},
	} {
		w.send(msg)
		if e := w.next("error"); e["message"] != "Der Beamer schaut nur zu." {
			t.Fatalf("%v: %v", msg["t"], e)
		}
	}
	// In der Lobby taucht er nicht auf, weder als Platz noch als Zuschauer.
	a.send(map[string]any{"t": "chat", "text": "hallo"})
	w.conn.CloseNow()
	st := a.next("lobby")["state"].(map[string]any)
	if n := len(st["spectators"].([]any)); n != 0 {
		t.Fatalf("Beamer erscheint als Zuschauer: %v", st["spectators"])
	}
}
