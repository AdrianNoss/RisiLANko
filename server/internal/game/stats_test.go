package game

import (
	"math/rand/v2"
	"path/filepath"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func simulate(t *testing.T, seed uint64) *Game {
	t.Helper()
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	rng := rand.New(rand.NewPCG(seed, 99))
	s := []Seat{{ID: "a"}, {ID: "b"}, {ID: "c"}, {ID: "d"}}
	g, err := New(l.Map, s, DefaultRules(), Variant{}, rand.New(rand.NewPCG(seed, seed)))
	if err != nil {
		t.Fatal(err)
	}
	g.EndPhase()
	// Jede Runde besteht aus mehreren Phasen, gezählt werden Runden.
	for g.Round < 400 && g.Phase != PhaseFinished {
		for _, p := range g.Active() {
			if err := g.Submit(p.ID, randomOrders(g, p, rng)); err != nil {
				t.Fatal(err)
			}
		}
		g.EndPhase()
		if g.Phase == PhaseReview {
			g.EndPhase()
		}
	}
	return g
}

// Eine ganze Partie mit Zufallsbefehlen: der Verlauf hat eine Zeile je Runde
// plus Runde 0, und Verluste und Abschüsse gleichen sich aus.
func TestHistory(t *testing.T) {
	for seed := uint64(1); seed <= 8; seed++ {
		checkHistory(t, simulate(t, seed))
	}
}

func checkHistory(t *testing.T, g *Game) {
	t.Helper()
	if g.Phase != PhaseFinished {
		return
	}
	if len(g.History) != g.Round+1 {
		t.Fatalf("%d Einträge für %d Runden", len(g.History), g.Round)
	}
	if g.History[0].Round != 0 {
		t.Fatalf("erste Zeile ist Runde %d", g.History[0].Round)
	}
	var losses, kills, conquered, lost int
	for _, h := range g.History {
		for i := range g.Players {
			losses += h.Losses[i]
			kills += h.Kills[i]
			conquered += h.Conquered[i]
			lost += h.Lost[i]
		}
	}
	if losses == 0 || conquered == 0 {
		t.Fatalf("keine Kämpfe gezählt: %d Verluste, %d Eroberungen", losses, conquered)
	}
	if kills != losses {
		t.Fatalf("%d Abschüsse, aber %d Verluste", kills, losses)
	}
	if conquered != lost {
		t.Fatalf("%d eroberte, aber %d verlorene Gebiete", conquered, lost)
	}
	last := g.History[len(g.History)-1]
	total := 0
	for _, n := range last.Territories {
		total += n
	}
	if total != len(g.Map.Territories) {
		t.Fatalf("Gebiete am Ende %d statt %d", total, len(g.Map.Territories))
	}
	if v := g.ViewFor(""); len(v.History) != len(g.History) {
		t.Fatal("Verlauf fehlt in der Ansicht nach Partieende")
	}
}
