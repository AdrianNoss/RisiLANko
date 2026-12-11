package game

import (
	"fmt"
	"math/rand/v2"
	"path/filepath"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// recordingPacer schreibt mit, an welchen Übergängen die Auflösung anhält.
type recordingPacer struct {
	AutoRoller
	g     *Game
	log   []string
	open  bool
	stage int
	err   error
}

func (p *recordingPacer) fail(format string, args ...any) {
	if p.err == nil {
		p.err = fmt.Errorf(format, args...)
	}
}

func (p *recordingPacer) Reinforced([]string) { p.log = append(p.log, "reinforce") }

func (p *recordingPacer) Marched(territories []string) {
	if p.stage != 0 || len(territories) == 0 {
		p.fail("Angriffe erst zeigen, dann kämpfen: %v", territories)
	}
	p.log = append(p.log, "march")
}

func (p *recordingPacer) Stage(stage int) {
	if stage <= p.stage {
		p.fail("Stufe %d nach Stufe %d angesagt", stage, p.stage)
	}
	p.stage = stage
	p.log = append(p.log, fmt.Sprintf("stage%d", stage))
}

func (p *recordingPacer) BattleStart(b *LiveBattle) {
	if p.open {
		p.fail("Kampf beginnt, bevor der vorige bestätigt ist")
	}
	if len(b.Rolls) != 0 || b.Stage != p.stage || p.g.Live != b {
		p.fail("Kampfbeginn falsch: %+v", b)
	}
	p.open = true
	p.log = append(p.log, "battle")
}

func (p *recordingPacer) BattleEnd(b *LiveBattle) {
	if !p.open || !b.Over || p.g.Live != b {
		p.fail("Kampfende falsch: %+v", b)
	}
	if b.Winner == "" && !b.Spoils && b.Armies > 0 && b.Defenders > 0 {
		p.fail("Sieger fehlt: %+v", b)
	}
	p.open = false
	p.log = append(p.log, "result")
}

func TestPacerSeesEveryTransition(t *testing.T) {
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	battles := 0
	for seed := uint64(1); seed <= 10; seed++ {
		rng := rand.New(rand.NewPCG(seed, 7))
		seats := make([]Seat, 2+int(seed%5))
		for i := range seats {
			seats[i] = Seat{ID: string(rune('a' + i))}
		}
		g, err := New(l.Map, seats, DefaultRules(), Variant{}, rand.New(rand.NewPCG(seed, seed)))
		if err != nil {
			t.Fatal(err)
		}
		g.EndPhase()
		for round := 0; round < 30 && g.Phase != PhaseFinished; round++ {
			for _, p := range g.Active() {
				if err := g.Submit(p.ID, randomOrders(g, p, rng)); err != nil {
					t.Fatal(err)
				}
			}
			g.EndPhase() // Verstärkung
			for _, p := range g.Active() {
				if err := g.Submit(p.ID, randomOrders(g, p, rng)); err != nil {
					t.Fatal(err)
				}
			}
			p := &recordingPacer{g: g}
			g.StartResolution()
			g.Resolve(p, nil)
			if p.err != nil {
				t.Fatalf("Seed %d Runde %d: %v (%v)", seed, g.Round, p.err, p.log)
			}
			if p.open || g.Live != nil {
				t.Fatalf("Seed %d: Kampf am Rundenende noch offen", seed)
			}
			for _, e := range p.log {
				if e == "battle" {
					battles++
				}
			}
			if len(p.log) > 0 && p.log[0] != "march" {
				t.Fatalf("Seed %d: vor den Kämpfen sehen alle die Angriffe: %v", seed, p.log)
			}
			if g.Phase == PhaseReview {
				g.EndPhase() // Bewegungsphase
				for _, p := range g.Active() {
					if err := g.Submit(p.ID, randomOrders(g, p, rng)); err != nil {
						t.Fatal(err)
					}
				}
				g.EndPhase()
			}
		}
	}
	if battles == 0 {
		t.Fatal("kein einziger Kampf")
	}
}
