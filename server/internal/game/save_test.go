package game

import (
	"bytes"
	"encoding/json"
	"math/rand/v2"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func saveJSON(t *testing.T, g *Game) []byte {
	t.Helper()
	raw, err := json.Marshal(g.Save())
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func restoreJSON(t *testing.T, m *gamemap.Map, raw []byte) *Game {
	t.Helper()
	var s Saved
	if err := json.Unmarshal(raw, &s); err != nil {
		t.Fatal(err)
	}
	g, err := Restore(m, s, rand.New(rand.NewPCG(7, 7)))
	if err != nil {
		t.Fatal(err)
	}
	return g
}

// Ein gespeicherter und wieder geladener Stand spielt sich genau so weiter
// wie die Partie, aus der er stammt: gleiche Befehle und gleiche Würfel
// ergeben in jeder Phase denselben Stand.
func TestSavedGameContinuesIdentically(t *testing.T) {
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	for _, variant := range []Variant{{}, {Mode: ModeMission}, {Mode: ModeRounds, RoundLimit: 8, Teams: true}} {
		s := make([]Seat, 6)
		for i := range s {
			s[i] = Seat{ID: string(rune('a' + i)), Name: string(rune('A' + i)), Team: i%2 + 1}
		}
		g, err := New(l.Map, s, DefaultRules(), variant, rand.New(rand.NewPCG(3, 4)))
		if err != nil {
			t.Fatal(err)
		}
		g.EndPhase()
		rng := rand.New(rand.NewPCG(11, 12))
		phases := 0
		for g.Phase != PhaseFinished && g.Round < 12 {
			if g.Phase == PhaseReview {
				g.EndPhase()
				continue
			}
			if !g.Resumable() {
				t.Fatalf("Phase %s sollte fortsetzbar sein", g.Phase)
			}
			// Jede dritte Phase: speichern, laden und ab hier mit dem
			// geladenen Stand weiterspielen. Beide Würfel gleich setzen.
			if phases%3 == 0 {
				raw := saveJSON(t, g)
				h := restoreJSON(t, l.Map, raw)
				if again := saveJSON(t, h); !bytes.Equal(raw, again) {
					t.Fatalf("Runde %d %s: Stand nach dem Laden anders\n%s\n%s", g.Round, g.Phase, raw, again)
				}
				g.rng = rand.New(rand.NewPCG(uint64(phases), 1))
				h.rng = rand.New(rand.NewPCG(uint64(phases), 1))
				orders := map[string]Orders{}
				for _, p := range g.Active() {
					orders[p.ID] = randomOrders(g, p, rng)
				}
				for _, gg := range []*Game{g, h} {
					for id, o := range orders {
						if err := gg.Submit(id, o); err != nil {
							t.Fatalf("Befehle abgelehnt: %v", err)
						}
					}
					gg.EndPhase()
				}
				if a, b := saveJSON(t, g), saveJSON(t, h); !bytes.Equal(a, b) {
					t.Fatalf("Runde %d: geladene Partie läuft anders weiter", g.Round)
				}
				g = h
			} else {
				for _, p := range g.Active() {
					if err := g.Submit(p.ID, randomOrders(g, p, rng)); err != nil {
						t.Fatal(err)
					}
				}
				g.EndPhase()
			}
			phases++
		}
		if phases < 10 {
			t.Fatalf("zu wenige Phasen gespielt: %d", phases)
		}
	}
}

func TestRestoreRejectsChangedMap(t *testing.T) {
	g, err := New(testMap(), seats(2), DefaultRules(), Variant{}, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatal(err)
	}
	s := g.Save()
	m := testMap()
	m.Territories = m.Territories[:4]
	m.Links = m.Links[:3]
	if _, err := Restore(m, s, rand.New(rand.NewPCG(1, 2))); err == nil || !strings.Contains(err.Error(), "geändert") {
		t.Fatalf("geänderte Karte sollte abgelehnt werden: %v", err)
	}
	g.Phase = PhaseResolving
	if g.Resumable() {
		t.Fatal("während der Kämpfe gibt es keinen Stand zum Fortsetzen")
	}
	if _, err := Restore(testMap(), g.Save(), nil); err == nil {
		t.Fatal("Stand aus der Kampfphase sollte abgelehnt werden")
	}
}
