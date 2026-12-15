package game

import (
	"math/rand/v2"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// orderMap: Spieler anna (a*), ben (b*), clara verteidigt x, y, z, w, v.
func orderMap() *gamemap.Map {
	ids := []string{"a1", "a2", "a3", "a4", "b1", "b2", "x", "y", "z", "w", "v"}
	m := &gamemap.Map{ID: "order", Name: "Order", MaxPlayers: 4, Continents: []gamemap.Continent{{ID: "k", Name: "K", Bonus: 1}}}
	for _, id := range ids {
		m.Territories = append(m.Territories, gamemap.Territory{ID: id, Name: id, Continent: "k", SVGID: "t-" + id})
	}
	for _, l := range [][2]string{{"a1", "x"}, {"b1", "x"}, {"a2", "y"}, {"a3", "y"}, {"b2", "z"}, {"a4", "w"}, {"w", "v"}, {"b2", "v"}} {
		m.Links = append(m.Links, gamemap.Link{A: l[0], B: l[1], Type: gamemap.Land})
	}
	return m
}

func orderGame(t *testing.T) *Game {
	t.Helper()
	g, err := New(orderMap(), seats(3), DefaultRules(), Variant{}, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatal(err)
	}
	for id, st := range map[string]TerritoryState{
		"a1": {"anna", 40}, "a2": {"anna", 40}, "a3": {"anna", 40}, "a4": {"anna", 40},
		"b1": {"ben", 40}, "b2": {"ben", 40},
		"x": {"clara", 1}, "y": {"clara", 1}, "z": {"clara", 1}, "w": {"clara", 1}, "v": {"clara", 1},
	} {
		*g.Territories[id] = st
	}
	g.Phase, g.Round = PhasePlanning, 1
	for _, p := range g.Players {
		p.Budget = 0
	}
	return g
}

// battleStages: Stufe und Ziel aller Kämpfe in Reihenfolge.
func battleStages(g *Game) (stages []int, targets []string) {
	for _, e := range g.Events {
		if e.Stage > 0 && (e.Kind == "battle" || e.Kind == "spoils" || e.Kind == "clash") {
			stages = append(stages, e.Stage)
			targets = append(targets, e.Target)
		}
	}
	return
}

func TestBattleOrderSpoilsMassAttackSurge(t *testing.T) {
	g := orderGame(t)
	mustSubmit(t, g, "anna", Orders{
		Attacks: []Attack{{From: "a1", To: "x", Armies: 30}, {From: "a2", To: "y", Armies: 30}, {From: "a3", To: "y", Armies: 30}, {From: "a4", To: "w", Armies: 30}},
		Surges:  []Surge{{From: "w", To: "v", Armies: 20}},
	})
	mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "b1", To: "x", Armies: 30}, {From: "b2", To: "z", Armies: 30}}})
	mustSubmit(t, g, "clara", Orders{})
	g.EndPhase()
	stages, targets := battleStages(g)
	for i := 1; i < len(stages); i++ {
		if stages[i] < stages[i-1] {
			t.Fatalf("Stufen müssen aufsteigen: %v %v", stages, targets)
		}
	}
	want := map[string]int{"x": StageSpoils, "y": StageMassInvasion, "z": StageNormal, "w": StageNormal, "v": StageSurge}
	for i, id := range targets {
		if stages[i] != want[id] {
			t.Fatalf("%s: Stufe %d erwartet, %d (%v %v)", id, want[id], stages[i], stages, targets)
		}
	}
}

func TestSurgeAndAttackOnSameTargetFightLast(t *testing.T) {
	g := orderGame(t)
	mustSubmit(t, g, "anna", Orders{
		Attacks: []Attack{{From: "a4", To: "w", Armies: 30}, {From: "a2", To: "y", Armies: 30}},
		Surges:  []Surge{{From: "w", To: "v", Armies: 20}},
	})
	mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "b2", To: "v", Armies: 5}}})
	mustSubmit(t, g, "clara", Orders{})
	g.EndPhase()
	var last []Event
	for _, e := range g.Events {
		if e.Kind == "battle" || e.Kind == "move" {
			if e.Target == "v" || e.Stage == StageFinal {
				last = append(last, e)
			}
		}
	}
	if len(last) != 2 || last[0].Player != "ben" || last[0].Stage != StageFinal || last[0].Surge ||
		last[1].Player != "anna" || last[1].Stage != StageFinal || !last[1].Surge {
		t.Fatalf("erst bens Angriff, dann annas Vorstoß als Schlussgefecht: %+v", last)
	}
	stages, _ := battleStages(g)
	if stages[len(stages)-1] != StageFinal {
		t.Fatalf("Schlussgefechte zuletzt: %v", stages)
	}
}
