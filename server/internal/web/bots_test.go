package web

import (
	"net/http"
	"strings"
	"testing"
)

func adminPost(t *testing.T, ts *testSrv, path, body string) int {
	t.Helper()
	req, _ := http.NewRequest("POST", ts.URL+path, strings.NewReader(body))
	req.Header.Set("X-Admin-Password", "geheim")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

const botSettings = `{"planSeconds":90,"placeSeconds":60,"reinforceSeconds":120,"moveSeconds":90,"autoDiceSeconds":8,"smallBattle":0,"confirmSeconds":45,"allowBlitz":true,"allowRounds":true,"allowMission":true,"allowTeams":true,"allowBots":%s}`

// Ein Mensch spielt gegen zwei KI-Gegner: sie sitzen bereit, geben von selbst
// ab und halten keine Phase auf.
func TestHumanAgainstBots(t *testing.T) {
	ts := testServer(t)
	a := dial(t, ts, "")
	a.next("welcome")
	a.send(map[string]any{"t": "join", "name": "Anna"})
	a.send(map[string]any{"t": "takeSeat", "seat": 0})
	a.send(map[string]any{"t": "bot", "action": "add", "seat": 1, "level": "amok"})
	if msg := a.next("error")["message"].(string); !strings.Contains(msg, "Admin-Panel") {
		t.Fatalf("ohne Freigabe keine KI: %q", msg)
	}
	if code := adminPost(t, ts, "/api/admin/settings", strings.Replace(botSettings, "%s", "true", 1)); code != http.StatusOK {
		t.Fatalf("Einstellungen: %d", code)
	}
	a.send(map[string]any{"t": "bot", "action": "add", "seat": 1, "level": "amok"})
	a.send(map[string]any{"t": "bot", "action": "add", "seat": 2, "level": "spaziergang"})
	a.send(map[string]any{"t": "setReady", "ready": true})
	waitLobby(t, a, func(st map[string]any) bool {
		seats := st["seats"].([]any)
		return seatReady(seats, 0) && seatReady(seats, 1) && seatReady(seats, 2) && seats[1].(map[string]any)["bot"] == "amok"
	})
	a.send(map[string]any{"t": "startGame"})
	view := a.next("game")["view"].(map[string]any)
	bots := 0
	for _, p := range view["players"].([]any) {
		p := p.(map[string]any)
		if p["bot"] != nil {
			bots++
			if p["submitted"] != true {
				t.Fatalf("KI hat die Startarmeen nicht gesetzt: %v", p)
			}
		}
	}
	if bots != 2 {
		t.Fatalf("2 KI-Gegner erwartet, %d", bots)
	}
	a.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	confirmed := false
	for {
		m := a.next("game")
		v := m["view"].(map[string]any)
		if m["gate"] != nil && !confirmed {
			a.send(map[string]any{"t": "confirm"})
			confirmed = true
		}
		if m["gate"] == nil && v["phase"] == "reinforce" {
			break
		}
	}
}
