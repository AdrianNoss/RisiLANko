package web

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

func TestHallOfFameSurvivesNewEvening(t *testing.T) {
	dir := t.TempDir()
	lb, _ := openLeaderboard(dir)
	hf, err := openHallOfFame(dir, lb.snapshot())
	if err != nil {
		t.Fatal(err)
	}
	play := func(g *game.Game) {
		t.Helper()
		if err := lb.record(g, time.Now()); err != nil {
			t.Fatal(err)
		}
		if err := hf.record(g, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	// Abend 1: Anna gewinnt zweimal, Bert hat den besten Rambo.
	g1 := finishedGame("Anna", "Bert")
	g1.Map.ID, g1.Map.Name = "erde", "Erde"
	g1.Rambos = []game.Rambo{{Player: "b", Territory: "ural", Kills: 6}}
	play(g1)
	g2 := finishedGame("Anna", "Bert")
	g2.Map.ID, g2.Map.Name = "saarland", "Saarland"
	play(g2)

	// Laufender Abend: Titel zählen schon in der Anzeige mit.
	snap := hf.snapshot(lb.snapshot())
	if snap.Evenings != 1 || snap.Players[0].GeneralTitles != 1 || snap.Players[1].RamboTitles != 1 {
		t.Fatalf("laufender Abend: %+v", snap)
	}

	// Neuer Abend: Rangliste leer, ewige Liste behält alles und schreibt Titel gut.
	if err := hf.closeEvening(lb.snapshot()); err != nil {
		t.Fatal(err)
	}
	if err := lb.reset(); err != nil {
		t.Fatal(err)
	}
	// Abend 2: Bert gewinnt (andere Schreibweise).
	g3 := finishedGame("BERT", "Cleo")
	g3.Map.ID, g3.Map.Name = "erde", "Erde"
	play(g3)

	hf2, err := openHallOfFame(dir, lb.snapshot())
	if err != nil {
		t.Fatal(err)
	}
	s := hf2.snapshot(lb.snapshot())
	if s.Games != 3 || s.Evenings != 2 || len(s.Players) != 3 {
		t.Fatalf("Stand: %+v", s)
	}
	anna, bert := s.Players[0], s.Players[1]
	if anna.Wins != 2 || anna.Evenings != 1 || anna.GeneralTitles != 1 || anna.RamboTitles != 0 {
		t.Fatalf("Anna = %+v", anna)
	}
	// Bert: Rambo des ersten Abends, Feldherr des zweiten (laufend)
	if bert.Name != "BERT" || bert.Wins != 1 || bert.Evenings != 2 || bert.Games != 3 || bert.RamboTitles != 1 || bert.GeneralTitles != 1 ||
		bert.BestRambo != 6 || bert.BestRamboWhere != "Ural" || bert.Maps["erde"] != 2 || bert.Maps["saarland"] != 1 {
		t.Fatalf("Bert = %+v", bert)
	}
	if len(s.Maps) != 2 || s.Maps[0].ID != "erde" || s.Maps[0].Games != 2 {
		t.Fatalf("Karten = %+v", s.Maps)
	}
	if err := hf2.reset(); err != nil {
		t.Fatal(err)
	}
	if s := hf2.snapshot(lb.snapshot()); s.Games != 0 || len(s.Players) != 0 {
		t.Fatalf("nach Löschen: %+v", s)
	}
}

// Beim ersten Start mit der ewigen Bestenliste zählt der laufende Abend mit.
func TestHallOfFameSeedsFromRunningEvening(t *testing.T) {
	dir := t.TempDir()
	lb, _ := openLeaderboard(dir)
	_ = lb.record(finishedGame("Anna", "Bert"), time.Now())
	hf, err := openHallOfFame(dir, lb.snapshot())
	if err != nil {
		t.Fatal(err)
	}
	s := hf.snapshot(lb.snapshot())
	if s.Games != 1 || s.Evenings != 1 || len(s.Players) != 2 || s.Players[0].Wins != 1 || s.Players[0].GeneralTitles != 1 {
		t.Fatalf("übernommen: %+v", s)
	}
}

func TestHallOfFameAPI(t *testing.T) {
	ts := testServer(t)
	res, err := http.Get(ts.URL + "/api/halloffame")
	if err != nil {
		t.Fatal(err)
	}
	var hf HallOfFame
	_ = json.NewDecoder(res.Body).Decode(&hf)
	res.Body.Close()
	if res.StatusCode != 200 || hf.Players == nil || hf.Maps == nil {
		t.Fatalf("%s %+v", res.Status, hf)
	}
	req, _ := http.NewRequest("DELETE", ts.URL+"/api/admin/halloffame", nil)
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
