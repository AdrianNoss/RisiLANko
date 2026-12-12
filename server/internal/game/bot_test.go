package game

import (
	"math/rand/v2"
	"path/filepath"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// playBots spielt eine Partie nur mit KI-Gegnern und liefert den Sieger
// (leer, wenn nach maxRounds keiner gewonnen hat).
func playBots(t *testing.T, m *gamemap.Map, levels []BotLevel, variant Variant, seed uint64, maxRounds int) *Game {
	t.Helper()
	seats := make([]Seat, len(levels))
	for i, l := range levels {
		seats[i] = Seat{ID: string(rune('a' + i)), Name: string(levels[i]) + string(rune('A'+i)), Bot: l, Team: 1 + i%2}
	}
	g, err := New(m, seats, DefaultRules(), variant, rand.New(rand.NewPCG(seed, 7)))
	if err != nil {
		t.Fatal(err)
	}
	for g.Round <= maxRounds && g.Phase != PhaseFinished {
		switch g.Phase {
		case PhasePlacement, PhaseReinforce, PhasePlanning, PhaseMove:
			for _, p := range g.Active() {
				if err := g.BotSubmit(p.ID); err != nil {
					t.Fatalf("Seed %d Runde %d Phase %s: %s (%s) gibt ungültige Befehle ab: %v", seed, g.Round, g.Phase, p.Name, p.Bot, err)
				}
				if !p.Submitted {
					t.Fatalf("%s hat nicht abgegeben", p.Name)
				}
			}
		}
		g.EndPhase()
		for id, st := range g.Territories {
			if st.Armies < 1 {
				t.Fatalf("Seed %d: %s hat %d Armeen", seed, id, st.Armies)
			}
		}
	}
	return g
}

func loadErde(t *testing.T) *gamemap.Map {
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	return l.Map
}

func TestBotsPlayValidGames(t *testing.T) {
	m := loadErde(t)
	variants := []Variant{{}, {Mode: ModeRounds, RoundLimit: 10}, {Mode: ModeMission}, {Teams: true}}
	for seed := uint64(1); seed <= 12; seed++ {
		n := 2 + int(seed%9)
		levels := make([]BotLevel, n)
		for i := range levels {
			levels[i] = BotLevels[(i+int(seed))%3]
		}
		playBots(t, m, levels, variants[seed%4], seed, 150)
	}
}

// Im direkten Vergleich gewinnt jeweils die schwerere Stufe die meisten Partien.
func TestBotLevelsDiffer(t *testing.T) {
	m := loadErde(t)
	for _, pair := range [][2]BotLevel{{BotEasy, BotMedium}, {BotMedium, BotHard}, {BotEasy, BotHard}} {
		wins := map[BotLevel]int{}
		const games = 20
		for seed := uint64(1); seed <= games; seed++ {
			// je zwei von jeder Stufe, Plätze abwechselnd
			levels := []BotLevel{pair[0], pair[1], pair[0], pair[1]}
			if seed%2 == 0 {
				levels = []BotLevel{pair[1], pair[0], pair[1], pair[0]}
			}
			g := playBots(t, m, levels, Variant{Mode: ModeRounds, RoundLimit: 15}, seed, 20)
			for _, w := range g.Winners {
				wins[g.Player(w).Bot]++
			}
		}
		t.Logf("%s gegen %s: %d zu %d", pair[0], pair[1], wins[pair[0]], wins[pair[1]])
		if wins[pair[1]] < 2*wins[pair[0]] || wins[pair[1]] < games/2 {
			t.Errorf("%s ist nicht deutlich stärker als %s: %v", pair[1], pair[0], wins)
		}
	}
}

// Ohne Rundenlimit bringen die KI-Gegner eine Partie auch zu Ende.
func TestBotsFinishWorldDomination(t *testing.T) {
	m := loadErde(t)
	finished := 0
	for seed := uint64(1); seed <= 10; seed++ {
		g := playBots(t, m, []BotLevel{BotHard, BotMedium, BotHard, BotEasy, BotMedium}, Variant{}, seed, 200)
		if g.Phase == PhaseFinished {
			finished++
		}
	}
	t.Logf("%d von 10 Partien entschieden", finished)
	if finished < 8 {
		t.Fatalf("nur %d von 10 Partien entschieden", finished)
	}
}

func TestBotAnswersPact(t *testing.T) {
	m := loadErde(t)
	g, err := New(m, []Seat{{ID: "a", Bot: BotEasy}, {ID: "b", Bot: BotHard}, {ID: "c"}}, DefaultRules(), Variant{}, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatal(err)
	}
	if !g.BotAnswersPact("a", "c") {
		t.Error("Spaziergang sollte annehmen")
	}
	if g.BotAnswersPact("b", "c") {
		t.Error("Amok sollte ablehnen")
	}
}
