package game

import (
	"math/rand/v2"
	"testing"
)

func TestJointAttackAndSpoils(t *testing.T) {
	sawSpoils := false
	for seed := uint64(1); seed <= 40; seed++ {
		g := planningGame(t, 4, map[string]TerritoryState{
			"a": {"anna", 20}, "b": {"clara", 3}, "c": {"ben", 15}, "d": {"ben", 1}, "e": {"dora", 1},
		})
		g.rng = rand.New(rand.NewPCG(seed, 7))
		mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "a", To: "b", Armies: 19}}})
		mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "c", To: "b", Armies: 14}}})
		g.StartResolution()
		g.Resolve(AutoRoller{}, nil)
		var joint, last *Event
		for i := range g.Events {
			ev := &g.Events[i]
			if ev.Target == "b" && (ev.Kind == "battle" || ev.Kind == "spoils") {
				if ev.Kind == "battle" {
					joint = ev
				}
				last = ev
			}
		}
		if joint == nil || len(joint.Joint) != 2 || joint.Stage != StageSpoils {
			t.Fatalf("Seed %d: gemeinsamer Angriff erwartet, %+v", seed, joint)
		}
		for _, r := range joint.Rolls {
			if len(r.D) != 1 || len(r.AL) != 2 || len(r.A) != len(r.AP) || len(r.A) < 1 || len(r.A) > 2 {
				t.Fatalf("Seed %d: ein Würfel je angreifender Armee erwartet: %+v", seed, r)
			}
		}
		b := g.Territories["b"]
		if len(last.Changes) != 1 || last.Changes[0].Owner != b.Owner || last.Changes[0].Armies != b.Armies {
			t.Fatalf("Seed %d: letztes Ereignis muss den Stand von b tragen: %+v / %+v", seed, last.Changes, *b)
		}
		if b.Armies < 1 || b.Armies > 33 {
			t.Fatalf("Seed %d: unmögliche Armeezahl %d", seed, b.Armies)
		}
		if joint.Spoils {
			sawSpoils = true
			if last.Kind != "spoils" || (b.Owner != "anna" && b.Owner != "ben" && b.Owner != "clara") {
				t.Fatalf("Seed %d: Beutekampf erwartet, Besitzer %s", seed, b.Owner)
			}
		}
	}
	if !sawSpoils {
		t.Fatal("in 40 Partien kein Kampf um die Beute")
	}
}

// lossesOf zählt die Verluste jedes Angreifers im gemeinsamen Angriff.
func lossesOf(ev Event) map[string]int {
	out := map[string]int{}
	for _, r := range ev.Rolls {
		for k, l := range r.AL {
			out[ev.Joint[k].Player] += l
		}
	}
	return out
}

func TestTeamAttackSmallerWithdraws(t *testing.T) {
	flipped := false
	for seed := uint64(1); seed <= 40; seed++ {
		// Anna (a) und Ben (c, d) gehören zusammen; Ben greift knapp stärker an.
		g := variantGame(t, teamSeats(1, 1, 2), Variant{Teams: true}, map[string]TerritoryState{
			"a": {"anna", 11}, "b": {"clara", 6}, "c": {"ben", 13}, "d": {"clara", 1}, "e": {"clara", 1},
		})
		g.rng = rand.New(rand.NewPCG(seed, 7))
		mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "a", To: "b", Armies: 10}}})
		mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "c", To: "b", Armies: 11}}})
		g.StartResolution()
		g.Resolve(AutoRoller{}, nil)
		loss := lossesOf(eventsOf(g, "battle")[0])
		anna, ben := 10-loss["anna"], 11-loss["ben"]
		if anna <= 0 || ben <= 0 {
			continue
		}
		flipped = flipped || anna > ben
		if b := *g.Territories["b"]; b != (TerritoryState{"ben", ben}) {
			t.Fatalf("Seed %d: Ben soll b allein mit %d halten, ist %+v", seed, ben, b)
		}
		if a := *g.Territories["a"]; a != (TerritoryState{"anna", 1 + anna}) {
			t.Fatalf("Seed %d: Annas %d Überlebende sollen nach a zurück, ist %+v", seed, anna, a)
		}
		moves := eventsOf(g, "move")
		if len(moves) != 1 || !moves[0].Retreat || moves[0].Player != "anna" || moves[0].Target != "a" || moves[0].Armies != anna || moves[0].Changes[0].Armies != 1+anna {
			t.Fatalf("Seed %d: Rückzug soll gemeldet werden: %+v", seed, moves)
		}
	}
	if !flipped {
		t.Fatal("kein Fall, in dem der kleinere Angreifer mehr Überlebende hat")
	}
}

func TestWithdrawByFront(t *testing.T) {
	for _, tc := range []struct {
		name        string
		owners      [2]string // Besitzer von a und d nach dem Kampf
		a, d, stays int
	}{
		{"jede Front in ihr Startgebiet", [2]string{"anna", "anna"}, 4, 3, 5},
		{"Startgebiet verloren: anderes Startgebiet", [2]string{"clara", "anna"}, 1, 6, 5},
		{"alle Startgebiete verloren: bleibt beim Mitspieler", [2]string{"clara", "ben"}, 1, 1, 10},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := variantGame(t, teamSeats(1, 1, 2), Variant{Teams: true}, map[string]TerritoryState{
				"a": {tc.owners[0], 1}, "b": {"ben", 5}, "c": {"ben", 1}, "d": {tc.owners[1], 1}, "e": {"clara", 1},
			})
			r := &resolution{g: g}
			r.withdraw(&force{player: "anna", target: "b", sources: []string{"a", "d"}, parts: []int{3, 2}, armies: 5})
			if a, d, b := g.Territories["a"].Armies, g.Territories["d"].Armies, g.Territories["b"].Armies; a != tc.a || d != tc.d || b != tc.stays {
				t.Fatalf("a=%d d=%d b=%d, erwartet %d %d %d", a, d, b, tc.a, tc.d, tc.stays)
			}
		})
	}
}

// Im Kampf um die Beute fallen Armeen, ohne dass die Fronten mitzählen.
func TestWithdrawAfterSpoilsLosses(t *testing.T) {
	g := variantGame(t, teamSeats(1, 1, 2), Variant{Teams: true}, map[string]TerritoryState{
		"a": {"anna", 1}, "b": {"ben", 5}, "c": {"ben", 1}, "d": {"clara", 1}, "e": {"clara", 1},
	})
	r := &resolution{g: g}
	r.withdraw(&force{player: "anna", target: "b", sources: []string{"a"}, parts: []int{6}, armies: 2})
	if a := g.Territories["a"].Armies; a != 3 {
		t.Fatalf("nur die 2 Überlebenden kehren zurück, a=%d", a)
	}
}

// Fällt der Stärkste im Kampf um die Beute, kämpft sein Mitspieler weiter:
// Am Ende darf nur ein Team noch Armeen haben.
func TestSpoilsTeamMateFightsOn(t *testing.T) {
	avenged := false
	for seed := uint64(1); seed <= 60; seed++ {
		g := variantGame(t, teamSeats(1, 1, 2), Variant{Teams: true}, nil)
		g.rng = rand.New(rand.NewPCG(seed, 7))
		anna := &force{player: "anna", target: "b", armies: 10}
		ben := &force{player: "ben", target: "b", armies: 9}
		clara := &force{player: "clara", target: "b", armies: 8}
		r := &resolution{g: g, roller: AutoRoller{}}
		out, last := r.spoils("b", []*force{anna, ben, clara})
		if clara.armies > 0 && anna.armies+ben.armies > 0 {
			t.Fatalf("Seed %d: Kampf endet zu früh: anna %d, ben %d, clara %d", seed, anna.armies, ben.armies, clara.armies)
		}
		if last == nil || (anna.armies+ben.armies+clara.armies > 0 && out[0].armies == 0) {
			t.Fatalf("Seed %d: falscher Sieger %+v", seed, out[0])
		}
		avenged = avenged || (anna.armies == 0 && ben.armies > 0 && clara.armies == 0)
	}
	if !avenged {
		t.Fatal("kein Fall, in dem Ben nach Annas Niederlage noch gewinnt")
	}
}
