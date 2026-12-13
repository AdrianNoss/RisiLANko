package game

import (
	"math/rand/v2"
	"strings"
	"testing"
)

func TestMissionKindsFromRules(t *testing.T) {
	r := DefaultRules()
	r.Missions = MissionRules{Strong: true, StrongExtra: 0, StrongArmies: 4}
	for seed := range uint64(20) {
		g, err := New(testMap(), seats(3), r, Variant{Mode: ModeMission}, rand.New(rand.NewPCG(seed, 1)))
		if err != nil {
			t.Fatal(err)
		}
		for _, p := range g.Players {
			if p.Mission.Kind != "strong" || p.Mission.MinArmies != 4 || !strings.Contains(p.Mission.Text, "4 Armeen") {
				t.Fatalf("nur starke Gebiete mit 4 Armeen erwartet: %+v", p.Mission)
			}
		}
	}
}

func TestRulesValidate(t *testing.T) {
	if err := DefaultRules().Validate(); err != nil {
		t.Fatal(err)
	}
	r := DefaultRules()
	r.StartArmies[5] = 0
	if r.Validate() == nil {
		t.Fatal("0 Startarmeen muss abgelehnt werden")
	}
}

func TestNoPacts(t *testing.T) {
	r := DefaultRules()
	r.NoPacts = true
	g, err := New(testMap(), seats(2), r, Variant{}, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatal(err)
	}
	if err := g.OfferPact(g.Players[0].ID, g.Players[1].ID, 3); err == nil {
		t.Fatal("Pakt trotz Abschaltung möglich")
	}
	if !g.ViewFor("").Rules.NoPacts {
		t.Fatal("Ansicht meldet die Abschaltung nicht")
	}
}
