package game

import (
	"maps"
	"math/rand/v2"
	"path/filepath"
	"slices"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func teamSeats(teams ...int) []Seat {
	s := seats(len(teams))
	for i, t := range teams {
		s[i].Team = t
	}
	return s
}

func variantGame(t *testing.T, s []Seat, v Variant, board map[string]TerritoryState) *Game {
	t.Helper()
	g, err := New(testMap(), s, DefaultRules(), v, rand.New(rand.NewPCG(5, 6)))
	if err != nil {
		t.Fatal(err)
	}
	for id, st := range board {
		*g.Territories[id] = st
	}
	g.Phase = PhasePlanning
	g.Round = 1
	for _, p := range g.Players {
		p.Budget = 0
	}
	return g
}

func TestVariantValidation(t *testing.T) {
	for _, v := range []Variant{{Mode: "quatsch"}, {Mode: ModeRounds, RoundLimit: 1}, {Mode: ModeMission, Teams: true}} {
		if _, err := New(testMap(), seats(2), DefaultRules(), v, rand.New(rand.NewPCG(1, 1))); err == nil {
			t.Errorf("Variante %+v müsste abgelehnt werden", v)
		}
	}
	if _, err := New(testMap(), teamSeats(1, 1), DefaultRules(), Variant{Teams: true}, rand.New(rand.NewPCG(1, 1))); err == nil {
		t.Error("ein einziges Team müsste abgelehnt werden")
	}
	if _, err := New(testMap(), teamSeats(1, 0), DefaultRules(), Variant{Teams: true}, rand.New(rand.NewPCG(1, 1))); err == nil {
		t.Error("Spieler ohne Team müsste abgelehnt werden")
	}
}

func TestTeamsCannotAttackAllies(t *testing.T) {
	board := map[string]TerritoryState{"a": {"anna", 5}, "b": {"clara", 5}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"clara", 1}}
	g := variantGame(t, teamSeats(1, 2, 1), Variant{Teams: true}, board)
	if err := g.Submit("anna", Orders{Attacks: []Attack{{From: "a", To: "b", Armies: 2}}}); err == nil {
		t.Fatal("Angriff auf Verbündete müsste abgelehnt werden")
	}
	// Verschieben ins Teamgebiet ist erlaubt
	g.Phase = PhaseMove
	mustSubmit(t, g, "anna", Orders{Move: &Move{From: "a", To: "b", Armies: 3}})
	mustSubmit(t, g, "ben", Orders{})
	mustSubmit(t, g, "clara", Orders{})
	g.EndPhase()
	if a, b := g.Territories["a"], g.Territories["b"]; a.Armies != 2 || b.Armies != 8 || b.Owner != "clara" {
		t.Fatalf("nach dem Verschieben: a=%+v b=%+v", *a, *b)
	}
}

func TestTeamWinsTogether(t *testing.T) {
	board := map[string]TerritoryState{"a": {"anna", 1}, "b": {"clara", 1}, "c": {"anna", 30}, "d": {"ben", 1}, "e": {"clara", 1}}
	g := variantGame(t, teamSeats(1, 2, 1), Variant{Teams: true}, board)
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "c", To: "d", Armies: 29}}})
	g.EndPhase()
	if g.Phase != PhaseFinished {
		t.Fatalf("Team 1 hält alles, Phase %s", g.Phase)
	}
	if !slices.Equal(g.Winners, []string{"anna", "clara"}) {
		t.Fatalf("beide aus Team 1 gewinnen, Sieger %v", g.Winners)
	}
}

// Hält ein Team einen Kontinent gemeinsam, teilt es sich den Bonus nach
// Gebieten; die Summe ist immer genau der Bonus.
func TestTeamSharesContinentBonus(t *testing.T) {
	// Kontinent k mit fünf Gebieten a bis e, f liegt außerhalb.
	order := []string{"a", "b", "c", "d", "e"}
	cases := []struct {
		name   string
		bonus  int
		teams  []int
		owners []string // Besitzer von a bis e
		f      string
		want   map[string]int
	}{
		{"glatt nach Anteil", 5, []int{1, 2, 1}, []string{"anna", "anna", "anna", "clara", "clara"}, "ben", map[string]int{"anna": 3, "clara": 2}},
		{"größter Rest bekommt die übrige Armee", 2, []int{1, 2, 1}, []string{"anna", "anna", "anna", "anna", "clara"}, "ben", map[string]int{"anna": 2}},
		{"kleiner Anteil mit größtem Rest", 3, []int{1, 1, 1, 2}, []string{"anna", "anna", "ben", "ben", "clara"}, "anna", map[string]int{"anna": 1, "ben": 1, "clara": 1}},
		{"Gleichstand entscheidet die Gebietszahl", 1, []int{1, 1, 1, 2}, []string{"anna", "anna", "ben", "ben", "clara"}, "anna", map[string]int{"ben": 1}},
		{"Gleichstand entscheidet zuletzt der Platz", 1, []int{1, 1, 1, 2}, []string{"anna", "anna", "ben", "ben", "clara"}, "dora", map[string]int{"anna": 1}},
		{"allein gehalten", 5, []int{1, 2, 1}, []string{"anna", "anna", "anna", "anna", "anna"}, "ben", map[string]int{"anna": 5}},
		{"Gegner hält ein Gebiet", 5, []int{1, 2, 1}, []string{"anna", "anna", "clara", "clara", "ben"}, "ben", map[string]int{}},
		{"ohne Teams kein geteilter Bonus", 5, nil, []string{"anna", "anna", "anna", "clara", "clara"}, "ben", map[string]int{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			m := &gamemap.Map{ID: "k", Name: "K", MaxPlayers: 4, Continents: []gamemap.Continent{{ID: "k", Name: "K", Bonus: c.bonus}, {ID: "rest", Name: "Rest"}}}
			board := map[string]TerritoryState{"f": {c.f, 1}}
			for i, id := range order {
				m.Territories = append(m.Territories, gamemap.Territory{ID: id, Name: id, Continent: "k"})
				board[id] = TerritoryState{c.owners[i], 1}
			}
			m.Territories = append(m.Territories, gamemap.Territory{ID: "f", Name: "f", Continent: "rest"})
			s := seats(4)
			if c.teams != nil {
				s = teamSeats(c.teams...)
			}
			g, err := New(m, s, DefaultRules(), Variant{Teams: c.teams != nil}, rand.New(rand.NewPCG(1, 2)))
			if err != nil {
				t.Fatal(err)
			}
			for id, st := range board {
				*g.Territories[id] = st
			}
			for _, p := range g.Players {
				if got := g.Reinforcement(p.ID) - g.Rules.MinReinforcement; got != c.want[p.ID] {
					t.Errorf("%s: Bonus %d erwartet, %d", p.ID, c.want[p.ID], got)
				}
			}
		})
	}
}

// Die Übersicht zum Rundenbeginn zeigt den Bonusanteil je Kontinent.
func TestViewShowsContinentShare(t *testing.T) {
	board := map[string]TerritoryState{"a": {"ben", 1}, "b": {"ben", 1}, "c": {"anna", 1}, "d": {"clara", 1}, "e": {"clara", 1}}
	v := variantGame(t, teamSeats(1, 2, 1), Variant{Teams: true}, board).ViewFor("anna")
	for i, want := range []map[string]int{{"ost": 1}, {"west": 2}, {"ost": 2}} {
		if p := v.Players[i]; !maps.Equal(p.ContinentBonus, want) || p.Income != 3+want["ost"]+want["west"] {
			t.Errorf("%s: Anteile %v erwartet, %v bei Nachschub %d", p.ID, want, p.ContinentBonus, p.Income)
		}
	}
}

func TestRoundLimitScore(t *testing.T) {
	// Anna: a, b (West, Bonus 2) = 2 + 2*2 = 6 Punkte; Ben: c, d, e (Ost, Bonus 3) = 3 + 6 = 9
	board := map[string]TerritoryState{"a": {"anna", 9}, "b": {"anna", 9}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}}
	g := variantGame(t, seats(2), Variant{Mode: ModeRounds, RoundLimit: 3}, board)
	if g.Score("anna") != 6 || g.Score("ben") != 9 {
		t.Fatalf("Punkte anna=%d ben=%d", g.Score("anna"), g.Score("ben"))
	}
	for round := 1; round <= 3; round++ {
		if g.Phase == PhaseReview {
			nextRound(g)
		}
		if g.Round != round {
			t.Fatalf("Runde %d erwartet, %d", round, g.Round)
		}
		// keine Angriffe, Verstärkung landet zufällig
		endRound(g)
	}
	if g.Phase != PhaseFinished || g.Winner != "ben" {
		t.Fatalf("nach 3 Runden gewinnt Ben nach Punkten, Phase %s Sieger %q", g.Phase, g.Winner)
	}
}

func TestMissionDestroyAndFallback(t *testing.T) {
	board := map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"clara", 30}, "d": {"ben", 1}, "e": {"clara", 1}}
	g := variantGame(t, seats(3), Variant{Mode: ModeMission}, board)
	for _, p := range g.Players {
		if p.Mission == nil || p.Mission.Text == "" {
			t.Fatalf("%s hat keine Mission", p.ID)
		}
	}
	// Anna soll Ben besiegen, aber Clara nimmt ihm das letzte Gebiet.
	g.Player("anna").Mission = &Mission{Kind: "destroy", Target: "ben", Text: "Besiege ben"}
	g.Player("clara").Mission = &Mission{Kind: "continents", Continents: []string{"west"}, Text: "West"}
	g.Player("ben").Mission = &Mission{Kind: "territories", Count: 5, Text: "5"}
	mustSubmit(t, g, "clara", Orders{Attacks: []Attack{{From: "c", To: "d", Armies: 29}}})
	g.EndPhase()
	if g.Phase == PhaseFinished {
		t.Fatalf("niemand hat sein Ziel erreicht, Sieger %v", g.Winners)
	}
	if m := g.Player("anna").Mission; m.Kind != "territories" || m.Count != 3 { // 5 Gebiete * (1/3 + 0,2)
		t.Fatalf("Anna bekommt ein Ersatzziel, hat %+v", m)
	}
	// Clara erfüllt ihre Mission, sobald sie West hält.
	nextRound(g)
	*g.Territories["a"] = TerritoryState{"clara", 1}
	*g.Territories["b"] = TerritoryState{"clara", 1}
	endRound(g)
	if g.Phase != PhaseFinished || g.Winner != "clara" {
		t.Fatalf("Clara erfüllt ihre Mission, Phase %s Sieger %q", g.Phase, g.Winner)
	}
	if v := g.ViewFor("ben"); v.Players[0].Mission == nil {
		t.Fatal("nach Spielende sind alle Missionen sichtbar")
	}
}

func TestMissionsHiddenFromOthers(t *testing.T) {
	g := variantGame(t, seats(3), Variant{Mode: ModeMission}, nil)
	v := g.ViewFor("anna")
	if v.You.Mission == nil {
		t.Fatal("Anna sieht ihre Mission")
	}
	for _, p := range v.Players {
		if p.Mission != nil {
			t.Fatalf("Mission von %s ist sichtbar", p.ID)
		}
	}
}

func TestMapMissions(t *testing.T) {
	m := testMap()
	m.Missions = []gamemap.Mission{
		{ID: "west", Text: "Halte A und B gleichzeitig.", Texts: map[string]string{"en": "Hold A and B."}, Territories: []string{"a", "b"}},
		{ID: "ost", Text: "Halte D und E gleichzeitig.", Territories: []string{"d", "e"}},
	}
	rules := DefaultRules()
	rules.Missions = MissionRules{TerritoryExtra: 20, StrongExtra: 10, StrongArmies: 3}
	g, err := New(m, seats(2), rules, Variant{Mode: ModeMission}, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatal(err)
	}
	a, b := g.Players[0].Mission, g.Players[1].Mission
	if a.Kind != "places" || b.Kind != "places" || slices.Equal(a.Territories, b.Territories) {
		t.Fatalf("beide bekommen verschiedene Kartenmissionen: %+v / %+v", a, b)
	}
	p := g.Players[0]
	for _, id := range p.Mission.Territories {
		g.Territories[id].Owner = p.ID
	}
	if !g.missionDone(p) {
		t.Fatal("alle Gebiete gehalten, Mission erfüllt")
	}
	g.Territories[p.Mission.Territories[0]].Owner = g.Players[1].ID
	if g.missionDone(p) {
		t.Fatal("ein Gebiet fehlt, Mission nicht erfüllt")
	}
	// Abgeschaltet: keine Kartenmission, Ersatz "Halte n Gebiete"
	rules.Missions.NoMap = true
	if err := rules.Validate(); err == nil {
		t.Fatal("ohne jede Missionsart ungültig")
	}
	rules.Missions.Territories = true
	g, _ = New(m, seats(2), rules, Variant{Mode: ModeMission}, rand.New(rand.NewPCG(1, 2)))
	if k := g.Players[0].Mission.Kind; k != "territories" {
		t.Fatalf("Kartenmissionen aus, bekommen %s", k)
	}
}

// Zufallspartien in allen Varianten: Regeln bleiben gültig, Sieger passen zur Variante.
func TestRandomVariantGames(t *testing.T) {
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	variants := []Variant{
		{Mode: ModeRounds, RoundLimit: 8},
		{Mode: ModeMission},
		{Mode: ModeWorld, Teams: true},
		{Mode: ModeRounds, RoundLimit: 6, Teams: true},
	}
	maps := []*gamemap.Map{l.Map}
	for _, id := range []string{"deutschland", "saarland", "mainzweiler"} {
		r, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", id))
		if err != nil {
			t.Fatal(err)
		}
		maps = append(maps, r.Map)
	}
	for vi, v := range variants {
		for seed := uint64(1); seed <= 8; seed++ {
			l.Map = maps[seed%uint64(len(maps))]
			rng := rand.New(rand.NewPCG(seed, 7))
			players := 3 + int(seed%6)
			s := make([]Seat, players)
			for i := range s {
				s[i] = Seat{ID: string(rune('a' + i)), Name: string(rune('A' + i)), Team: 1 + i%2}
			}
			g, err := New(l.Map, s, DefaultRules(), v, rand.New(rand.NewPCG(seed, uint64(vi))))
			if err != nil {
				t.Fatal(err)
			}
			g.EndPhase()
			// Jede Runde besteht aus mehreren Phasen, gezählt werden Runden.
			for g.Round < 400 && g.Phase != PhaseFinished {
				for _, p := range g.Active() {
					if err := g.Submit(p.ID, randomOrders(g, p, rng)); err != nil {
						t.Fatalf("%+v Seed %d: gültige Befehle abgelehnt: %v", v, seed, err)
					}
				}
				g.EndPhase()
				if g.Phase == PhaseReview {
					g.EndPhase()
				}
			}
			if v.Mode == ModeRounds && (g.Phase != PhaseFinished || g.Round > v.RoundLimit) {
				t.Fatalf("%+v Seed %d: Rundenlimit nicht eingehalten (Runde %d, Phase %s)", v, seed, g.Round, g.Phase)
			}
			if g.Phase != PhaseFinished {
				continue
			}
			if len(g.Winners) == 0 || g.Winner != g.Winners[0] {
				t.Fatalf("%+v Seed %d: Sieger %q / %v", v, seed, g.Winner, g.Winners)
			}
			if v.Teams {
				team := g.Player(g.Winner).Team
				for _, w := range g.Winners {
					if g.Player(w).Team != team && v.Mode == ModeWorld {
						t.Fatalf("%+v Seed %d: Sieger aus verschiedenen Teams %v", v, seed, g.Winners)
					}
				}
			}
			if v.Mode == ModeMission && len(g.Active()) > 1 && !g.missionDone(g.Player(g.Winner)) {
				t.Fatalf("Seed %d: Sieger hat seine Mission nicht erfüllt", seed)
			}
		}
	}
}

// nextRound führt vom Rückblick über die Bewegungsphase in die nächste Runde.
func nextRound(g *Game) {
	g.EndPhase()
	g.EndPhase()
}

// endRound spielt eine Runde ohne Befehle zu Ende: Verstärkung und Auflösung.
func endRound(g *Game) {
	if g.Phase == PhaseReinforce {
		g.EndPhase()
	}
	g.EndPhase()
}
