package game

import (
	"math/rand/v2"
	"path/filepath"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// randomOrders erzeugt gültige, angriffslustige Befehle für einen Spieler:
// in der Verstärkungsphase Nachschub und Kartentausch, in der Planung Angriffe
// und Vorstöße, in der Bewegungsphase einmal Verschieben.
func randomOrders(g *Game, p *Player, rng *rand.Rand) Orders {
	if g.Phase == PhaseMove {
		var o Orders
		for _, t := range g.Map.Territories {
			from := g.Territories[t.ID]
			if from.Owner != p.ID || from.Armies < 2 {
				continue
			}
			for to := range g.adj[t.ID] {
				if g.Territories[to].Owner == p.ID && rng.IntN(2) == 0 {
					o.Move = &Move{From: t.ID, To: to, Armies: 1 + rng.IntN(from.Armies-1)}
					return o
				}
			}
		}
		return o
	}
	o := Orders{Reinforce: map[string]int{}}
	if set, ok := g.bestSet(p.ID, p.Cards); ok && g.Phase != PhasePlanning && rng.IntN(2) == 0 {
		o.Trades = [][3]int{set}
	}
	var own []string
	for _, t := range g.Map.Territories {
		if g.Territories[t.ID].Owner == p.ID {
			own = append(own, t.ID)
		}
	}
	pl, err := g.check(p, &o)
	if err != nil {
		panic(err)
	}
	budget := p.Budget + pl.tradeValue
	limit := g.reinforceCap(p.ID, budget)
	for range budget {
		id := own[rng.IntN(len(own))]
		for limit > 0 && o.Reinforce[id] >= limit {
			id = own[rng.IntN(len(own))]
		}
		o.Reinforce[id]++
	}
	if g.Phase != PhasePlanning {
		return o
	}
	pl, _ = g.check(p, &o)
	free := map[string]int{}
	for id, n := range pl.available {
		free[id] = n - 1
	}
	for _, from := range own {
		for to := range g.adj[from] {
			if !g.allied(p.ID, g.Territories[to].Owner) && free[from] > 1 && rng.IntN(3) == 0 {
				n := 1 + rng.IntN(free[from])
				o.Attacks = append(o.Attacks, Attack{From: from, To: to, Armies: n})
				free[from] -= n
				if len(o.Surges) < g.Rules.MaxSurges {
					for next := range g.adj[to] {
						if owner := g.Territories[next].Owner; owner != p.ID && g.allied(p.ID, owner) {
							continue
						}
						o.Surges = append(o.Surges, Surge{From: to, To: next, Armies: n})
						break
					}
				}
			}
		}
	}
	return o
}

// Spielt viele komplette Partien mit Zufallsbefehlen und prüft dabei die Grundregeln.
func TestRandomGamesKeepInvariants(t *testing.T) {
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	finished := 0
	for seed := uint64(1); seed <= 30; seed++ {
		rng := rand.New(rand.NewPCG(seed, 99))
		players := 2 + int(seed%9)
		s := make([]Seat, players)
		for i := range s {
			s[i] = Seat{ID: string(rune('a' + i))}
		}
		g, err := New(l.Map, s, DefaultRules(), Variant{}, rand.New(rand.NewPCG(seed, seed)))
		if err != nil {
			t.Fatal(err)
		}
		g.EndPhase() // Verteilphase ohne Befehle: alles zufällig
		// Jede Runde besteht aus mehreren Phasen, gezählt werden Runden.
		for g.Round < 400 && g.Phase != PhaseFinished {
			for _, p := range g.Active() {
				o := randomOrders(g, p, rng)
				if err := g.Submit(p.ID, o); err != nil {
					t.Fatalf("Seed %d Runde %d: gültige Befehle abgelehnt: %v", seed, g.Round, err)
				}
			}
			g.EndPhase()
			for id, st := range g.Territories {
				if st.Armies < 1 {
					t.Fatalf("Seed %d Runde %d: %s hat %d Armeen", seed, g.Round, id, st.Armies)
				}
				if p := g.Player(st.Owner); p == nil || p.Eliminated {
					t.Fatalf("Seed %d: %s gehört keinem aktiven Spieler", seed, id)
				}
			}
			if g.Phase == PhaseReview {
				g.EndPhase()
			}
		}
		if g.Phase == PhaseFinished {
			finished++
			if g.territoryCount(g.Winner) != len(g.Territories) {
				t.Fatalf("Seed %d: Sieger hält nicht alle Gebiete", seed)
			}
		}
	}
	if finished == 0 {
		t.Fatal("keine einzige Partie wurde entschieden")
	}
	t.Logf("%d von 30 Partien entschieden", finished)
}
