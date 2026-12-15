package web

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

// Phasenzeit 0 = ohne Zeitlimit: keine Uhr, die Phase endet, sobald alle
// abgegeben haben, und nicht von selbst.
func TestPhaseWithoutTimeLimit(t *testing.T) {
	timing := fastGates(DefaultTiming())
	timing.Reinforce, timing.Planning = 0, 0
	ts := testServerWith(t, timing)
	a, b, view := startTwoPlayerGameOn(t, ts)
	if view["phase"] != "planning" {
		t.Fatalf("Planung erwartet: %v", view["phase"])
	}
	// Anna gibt ab, Ben nicht: Eine Weile lang bleibt es bei der Planung ohne Uhr.
	a.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	ctx, cancel := context.WithTimeout(context.Background(), 400*time.Millisecond)
	defer cancel()
	for {
		_, data, err := a.conn.Read(ctx)
		if err != nil {
			break // Zeit um (die Verbindung schließt dabei), nichts Unerwartetes passiert
		}
		var m map[string]any
		_ = json.Unmarshal(data, &m)
		if m["t"] != "game" {
			continue
		}
		if v := m["view"].(map[string]any); v["phase"] != "planning" || m["deadline"].(float64) != 0 {
			t.Fatalf("Planung muss ohne Uhr auf Ben warten: %v %v", v["phase"], m["deadline"])
		}
	}
	b.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	// Bens Warteschlange enthält noch ältere Stände: erst bis zur Planung, dann
	// muss sie enden.
	planning := false
	for {
		v := b.next("game")["view"].(map[string]any)
		if v["phase"] == "planning" {
			planning = true
		} else if planning {
			return
		}
	}
}

func TestPhaseSecondsAllowZero(t *testing.T) {
	_, hs := adminServer(t, "")
	if code, out := adminDo(t, hs, "POST", "/api/admin/settings", `{"planSeconds":0,"placeSeconds":0,"reinforceSeconds":0,"moveSeconds":0}`); code != 200 {
		t.Fatalf("0 = ohne Zeitlimit muss erlaubt sein: %d %v", code, out)
	}
	for _, body := range []string{`{"planSeconds":5}`, `{"moveSeconds":601}`, `{"reinforceSeconds":-1}`} {
		if code, _ := adminDo(t, hs, "POST", "/api/admin/settings", body); code != 400 {
			t.Errorf("%s: 400 erwartet, %d", body, code)
		}
	}
}
