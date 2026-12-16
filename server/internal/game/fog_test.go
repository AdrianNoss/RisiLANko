package game

import (
	"slices"
	"testing"
)

// Karte: a-b, b-c, c-d, b-e. Anna hält a und sieht damit a und b.
func fogBoardSetup() map[string]TerritoryState {
	return map[string]TerritoryState{"a": {"anna", 4}, "b": {"clara", 5}, "c": {"ben", 6}, "d": {"ben", 7}, "e": {"clara", 8}}
}

func TestFogHidesFarArmies(t *testing.T) {
	g := variantGame(t, seats(3), Variant{Fog: true}, fogBoardSetup())
	v := g.ViewFor("anna")
	for id, want := range map[string]int{"a": 4, "b": 5} {
		if st := v.Territories[id]; st.Hidden || st.Armies != want {
			t.Errorf("%s müsste sichtbar sein: %+v", id, st)
		}
	}
	for _, id := range []string{"c", "d", "e"} {
		st := v.Territories[id]
		if !st.Hidden || st.Armies != 0 || st.Owner == "" {
			t.Errorf("%s müsste im Nebel liegen, Besitzer bleibt sichtbar: %+v", id, st)
		}
	}
	for _, p := range v.Players {
		if p.ArmiesHidden != (p.ID != "anna") || (p.ID != "anna" && p.Armies != 0) {
			t.Errorf("Armeezahl von %s: %+v", p.ID, p)
		}
	}
	// Ben hält c und d und sieht damit auch b, aber nicht a und e.
	v = g.ViewFor("ben")
	if !v.Territories["a"].Hidden || v.Territories["b"].Hidden || !v.Territories["e"].Hidden {
		t.Errorf("Bens Sicht stimmt nicht: %+v", v.Territories)
	}
	// Zuschauer sehen keine Armeen.
	for id, st := range g.ViewFor("").Territories {
		if !st.Hidden {
			t.Errorf("Zuschauer sieht %s", id)
		}
	}
}

func TestFogOffShowsEverything(t *testing.T) {
	g := variantGame(t, seats(3), Variant{}, fogBoardSetup())
	v := g.ViewFor("anna")
	for id, st := range v.Territories {
		if st.Hidden || st.Armies != fogBoardSetup()[id].Armies {
			t.Errorf("ohne Nebel müsste %s sichtbar sein: %+v", id, st)
		}
	}
	if v.Players[1].ArmiesHidden {
		t.Error("ohne Nebel sind Armeezahlen öffentlich")
	}
}

func TestFogTeamSharesSight(t *testing.T) {
	// Anna und Ben im selben Team: Anna sieht über Ben auch c und d.
	g := variantGame(t, teamSeats(1, 1, 2), Variant{Teams: true, Fog: true}, fogBoardSetup())
	v := g.ViewFor("anna")
	for _, id := range []string{"a", "b", "c", "d"} {
		if v.Territories[id].Hidden {
			t.Errorf("%s müsste im Team sichtbar sein", id)
		}
	}
	if !v.Territories["e"].Hidden {
		t.Error("e liegt nur an Claras Gebiet und müsste verborgen sein")
	}
	if v.Players[1].ArmiesHidden || !v.Players[2].ArmiesHidden {
		t.Errorf("Armeezahl: Teamkamerad offen, Gegnerin verborgen: %+v", v.Players)
	}
}

func TestFogLiftsAfterGame(t *testing.T) {
	g := variantGame(t, seats(3), Variant{Fog: true}, fogBoardSetup())
	g.Phase = PhaseFinished
	for id, st := range g.ViewFor("anna").Territories {
		if st.Hidden {
			t.Errorf("nach Partieende müsste %s sichtbar sein", id)
		}
	}
}

func TestFogFiltersEvents(t *testing.T) {
	g := variantGame(t, seats(3), Variant{Fog: true}, fogBoardSetup())
	g.Phase = PhaseReview
	g.Before = g.snapshot()
	g.Events = []Event{
		{Kind: "reinforce", Changes: []Change{{Territory: "a", Owner: "anna", Armies: 4}, {Territory: "d", Owner: "ben", Armies: 7}}},
		{Kind: "battle", Player: "ben", Opponent: "clara", From: []string{"d"}, Target: "e", Armies: 5, Defenders: 3, Changes: []Change{{Territory: "e", Owner: "ben", Armies: 2}}},
		{Kind: "move", Player: "ben", From: []string{"d"}, Target: "c", Armies: 3, Changes: []Change{{Territory: "d", Owner: "ben", Armies: 4}, {Territory: "c", Owner: "ben", Armies: 9}}},
	}
	v := g.ViewFor("anna")
	if len(v.Events) != 2 || v.Events[1].Kind != "battle" {
		t.Fatalf("Verschieben ganz im Nebel müsste wegfallen: %+v", v.Events)
	}
	if c := v.Events[0].Changes; c[0].Hidden || c[0].Armies != 4 || !c[1].Hidden || c[1].Armies != 0 {
		t.Errorf("Verstärkung: %+v", c)
	}
	// Der Kampf selbst bleibt öffentlich, der Stand danach liegt im Nebel.
	if b := v.Events[1]; b.Armies != 5 || b.Defenders != 3 || !b.Changes[0].Hidden || b.Changes[0].Owner != "ben" {
		t.Errorf("Kampf: %+v", b)
	}
	if !v.Before["d"].Hidden || v.Before["b"].Hidden {
		t.Errorf("Stand vor der Auflösung: %+v", v.Before)
	}
	// g.Events selbst bleibt unverändert.
	if g.Events[0].Changes[1].Hidden || len(g.Events) != 3 {
		t.Error("die Filterung darf den Spielstand nicht verändern")
	}
	if got := g.FogTerritories("anna", []string{"a", "c", "b"}); !slices.Equal(got, []string{"a", "b"}) {
		t.Errorf("FogTerritories: %v", got)
	}
}

func TestFogKeepsLostTerritoryVisibleDuringReview(t *testing.T) {
	g := variantGame(t, seats(3), Variant{Fog: true}, fogBoardSetup())
	g.Phase = PhaseReview
	g.Before = g.snapshot()
	// Anna verliert a an Clara: im Rückblick sieht sie den Verlust noch.
	*g.Territories["a"] = TerritoryState{"clara", 2}
	if v := g.ViewFor("anna"); v.Territories["a"].Hidden || v.Territories["a"].Armies != 2 {
		t.Errorf("verlorenes Gebiet im Rückblick: %+v", v.Territories["a"])
	}
	g.Phase = PhasePlanning
	if v := g.ViewFor("anna"); !v.Territories["a"].Hidden {
		t.Error("ohne eigenes Gebiet liegt danach alles im Nebel")
	}
}
