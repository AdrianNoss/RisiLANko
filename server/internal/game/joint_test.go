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
		if joint == nil || len(joint.Joint) != 2 || joint.Stage != StageMultiFront {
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
