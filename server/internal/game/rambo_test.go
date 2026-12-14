package game

import "testing"

// rolls baut Würfe aus Verlustpaaren {Angreiferverlust, Verteidigerverlust}.
func rolls(losses ...[2]int) []Roll {
	out := make([]Roll, len(losses))
	for i, l := range losses {
		out[i] = Roll{ALoss: l[0], DLoss: l[1]}
	}
	return out
}

func track(g *Game, round int, evs ...Event) {
	g.Round = round
	g.Events = evs
	g.trackRambos()
}

func TestRamboDefenderFalls(t *testing.T) {
	g := &Game{}
	// Ein Verteidiger allein gegen 6: besiegt fünf, fällt dann.
	track(g, 2, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 6, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{0, 1}), Winner: "a"})
	want := []Rambo{{Player: "b", Territory: "x", Round: 2, Kills: 5, Fell: true}}
	if len(g.Rambos) != 1 || g.Rambos[0] != want[0] {
		t.Fatalf("Rambos = %+v, erwartet %+v", g.Rambos, want)
	}
}

func TestRamboNeedsFive(t *testing.T) {
	g := &Game{}
	track(g, 1, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 6, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{0, 1}), Winner: "a"})
	if len(g.Rambos) != 0 {
		t.Fatalf("vier Siege sind kein Rambo: %+v", g.Rambos)
	}
}

// Kills vor dem Moment, in dem die Seite allein ist, zählen nicht.
func TestRamboOnlyWhenAlone(t *testing.T) {
	g := &Game{}
	track(g, 1, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 11, Defenders: 3,
		Rolls: rolls([2]int{2, 0}, [2]int{0, 2}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}), Winner: "b"})
	if len(g.Rambos) != 1 || g.Rambos[0].Kills != 6 || g.Rambos[0].Fell {
		t.Fatalf("Rambos = %+v", g.Rambos)
	}
}

// Ein einzelner Verteidiger hält mehrere Angriffe und Runden aus.
func TestRamboAcrossBattlesAndRounds(t *testing.T) {
	g := &Game{}
	track(g, 3,
		Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 3, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{1, 0}, [2]int{1, 0}), Winner: "b"},
		Event{Kind: "battle", Player: "c", Opponent: "b", Target: "x", Armies: 2, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{1, 0}), Winner: "b"},
	)
	if len(g.Rambos) != 1 || g.Rambos[0].Kills != 5 || g.Rambos[0].Round != 3 {
		t.Fatalf("Rambos = %+v", g.Rambos)
	}
	track(g, 4, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 3, Defenders: 1, Rolls: rolls([2]int{2, 0}, [2]int{0, 1}), Winner: "a"})
	if len(g.Rambos) != 1 || g.Rambos[0].Kills != 7 || !g.Rambos[0].Fell {
		t.Fatalf("Rambos = %+v", g.Rambos)
	}
	// Verstärkt: neue Runde mit mehreren Armeen, kein alter Rambo mehr.
	g2 := &Game{}
	track(g2, 1, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 2, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{1, 0}), Winner: "b"})
	track(g2, 2, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "x", Armies: 2, Defenders: 4, Rolls: rolls([2]int{1, 0}), Winner: "a"})
	if len(g2.Rambos) != 0 {
		t.Fatalf("verstärkter Verteidiger zählt weiter: %+v", g2.Rambos)
	}
}

// Ein einzelner Angreifer nimmt ein Gebiet und hält es danach allein.
func TestRamboAttacker(t *testing.T) {
	g := &Game{}
	track(g, 5, Event{Kind: "battle", Player: "a", Opponent: "b", Target: "y", Armies: 1, Defenders: 5, Rolls: rolls([2]int{0, 1}, [2]int{0, 1}, [2]int{0, 1}, [2]int{0, 1}, [2]int{0, 1}), Winner: "a"})
	if len(g.Rambos) != 1 || g.Rambos[0] != (Rambo{Player: "a", Territory: "y", Round: 5, Kills: 5}) {
		t.Fatalf("Rambos = %+v", g.Rambos)
	}
	track(g, 6, Event{Kind: "battle", Player: "c", Opponent: "a", Target: "y", Armies: 4, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{0, 1}), Winner: "c"})
	if len(g.Rambos) != 1 || g.Rambos[0].Kills != 6 || !g.Rambos[0].Fell {
		t.Fatalf("Rambos = %+v", g.Rambos)
	}
}

// Grenzgefecht: beide Seiten können Rambos stellen; im gemeinsamen Angriff
// zählt nur der Verteidiger.
func TestRamboClashAndJoint(t *testing.T) {
	g := &Game{}
	track(g, 1,
		Event{Kind: "clash", Player: "a", Opponent: "b", Target: "x", Armies: 6, Defenders: 1, Rolls: rolls([2]int{1, 0}, [2]int{1, 0}, [2]int{2, 0}, [2]int{2, 0}), Winner: "b"},
		Event{Kind: "battle", Player: "c", Opponent: "d", Target: "z", Armies: 1, Defenders: 5, Joint: []JointForce{{Player: "c", Armies: 1}}, Rolls: rolls([2]int{0, 1}, [2]int{0, 1}, [2]int{0, 1}, [2]int{0, 1}, [2]int{0, 1}), Winner: "c"},
	)
	if len(g.Rambos) != 1 || g.Rambos[0].Player != "b" || g.Rambos[0].Kills != 6 {
		t.Fatalf("Rambos = %+v", g.Rambos)
	}
}

// In echten Partien hat jeder Rambo mindestens fünf Siege.
func TestRamboSimulation(t *testing.T) {
	total := 0
	for seed := uint64(1); seed <= 8; seed++ {
		g := simulate(t, seed)
		for _, r := range g.Rambos {
			if r.Kills < RamboMin || r.Player == "" || r.Territory == "" {
				t.Fatalf("seed %d: ungültiger Rambo %+v", seed, r)
			}
		}
		total += len(g.Rambos)
	}
	t.Logf("%d Rambos in 8 Partien", total)
}
