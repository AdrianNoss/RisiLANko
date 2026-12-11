package web

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func finishedGame(names ...string) *game.Game {
	g := &game.Game{
		Phase: game.PhaseFinished,
		Map:   &gamemap.Map{Territories: []gamemap.Territory{{ID: "ural", Name: "Ural", Names: map[string]string{"en": "Urals"}}}},
	}
	h := game.RoundStats{Conquered: make([]int, len(names)), Kills: make([]int, len(names)), Losses: make([]int, len(names))}
	for i, n := range names {
		g.Players = append(g.Players, &game.Player{ID: string(rune('a' + i)), Name: n})
		h.Conquered[i], h.Kills[i], h.Losses[i] = i+1, 2*(i+1), 3
	}
	g.History = []game.RoundStats{h}
	g.Winners = []string{"a"}
	return g
}

func TestLeaderboardRecordAndPersist(t *testing.T) {
	dir := t.TempDir()
	st, err := openLeaderboard(dir)
	if err != nil {
		t.Fatal(err)
	}
	g1 := finishedGame("Anna", "Bert")
	g1.Players[1].Eliminated, g1.Players[1].EliminatedBy = true, "a"
	g1.Rambos = []game.Rambo{{Player: "b", Territory: "ural", Round: 4, Kills: 5, Fell: true}, {Player: "b", Territory: "x", Kills: 3}}
	if err := st.record(g1, time.Now()); err != nil {
		t.Fatal(err)
	}
	// Gleicher Name in anderer Schreibweise ist derselbe Feldherr.
	if err := st.record(finishedGame(" bert ", "Cleo"), time.Now()); err != nil {
		t.Fatal(err)
	}
	// Abgebrochene Partien zählen nicht.
	running := finishedGame("Anna")
	running.Phase = game.PhasePlanning
	_ = st.record(running, time.Now())

	st2, err := openLeaderboard(dir)
	if err != nil {
		t.Fatal(err)
	}
	lb := st2.snapshot()
	if lb.Games != 2 || len(lb.Players) != 3 || lb.Since.IsZero() {
		t.Fatalf("Stand: %+v", lb)
	}
	bert := lb.Players[1]
	want := LeaderEntry{Name: "bert", Games: 2, Wins: 1, Conquered: 3, Kills: 6, Losses: 6, Rambos: 2, BestRambo: 5, BestRamboWhere: "Ural", BestRamboWhereEn: "Urals", BestRamboFell: true}
	if bert != want {
		t.Fatalf("Bert = %+v\nerwartet %+v", bert, want)
	}
	if lb.Players[0].Eliminated != 1 || lb.Players[0].Wins != 1 {
		t.Fatalf("Anna = %+v", lb.Players[0])
	}
	if err := st2.reset(); err != nil {
		t.Fatal(err)
	}
	st3, _ := openLeaderboard(dir)
	if lb := st3.snapshot(); lb.Games != 0 || len(lb.Players) != 0 {
		t.Fatalf("nach Zurücksetzen: %+v", lb)
	}
}

func TestLeaderboardAPI(t *testing.T) {
	ts := testServer(t)
	res, err := http.Get(ts.URL + "/api/leaderboard")
	if err != nil {
		t.Fatal(err)
	}
	var lb Leaderboard
	_ = json.NewDecoder(res.Body).Decode(&lb)
	res.Body.Close()
	if res.StatusCode != 200 || lb.Players == nil {
		t.Fatalf("%s %+v", res.Status, lb)
	}
	req, _ := http.NewRequest("DELETE", ts.URL+"/api/admin/leaderboard", nil)
	res, _ = http.DefaultClient.Do(req)
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("ohne Passwort: %s", res.Status)
	}
	req.Header.Set("X-Admin-Password", "geheim")
	res, _ = http.DefaultClient.Do(req)
	if res.StatusCode != 200 {
		t.Fatalf("mit Passwort: %s", res.Status)
	}
}
