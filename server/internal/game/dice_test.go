package game

import (
	"math/rand/v2"
	"testing"
)

func TestDiceColors(t *testing.T) {
	d := DefaultDice()
	cases := []struct {
		armies   int
		attacker bool
		want     int
	}{
		{1, true, DiceWhite}, {3, true, DiceWhite}, {4, true, DiceYellow}, {7, true, DiceYellow},
		{8, true, DiceOrange}, {12, true, DiceOrange}, {13, true, DiceRed}, {18, true, DiceRed}, {19, true, DiceBlack},
		{6, false, DiceWhite}, {7, false, DiceYellow}, {13, false, DiceOrange}, {20, false, DiceOrange}, {21, false, DiceRed}, {99, false, DiceRed},
	}
	for _, c := range cases {
		if got := d.Color(c.armies, c.attacker); got != c.want {
			t.Errorf("Color(%d, %v) = %d, erwartet %d", c.armies, c.attacker, got, c.want)
		}
	}
}

func TestDiceWeights(t *testing.T) {
	d := DefaultDice()
	rng := rand.New(rand.NewPCG(1, 2))
	const n = 120000
	for c := range DiceColors {
		var count [7]int
		for range n {
			count[d.Roll(rng, c)]++
		}
		for pip := 1; pip <= 6; pip++ {
			want := float64(n) * float64(d.Faces[c][pip-1]) / 12
			if got := float64(count[pip]); got < want*0.93 || got > want*1.07 {
				t.Errorf("Farbe %d, Auge %d: %v mal, erwartet etwa %v", c, pip, got, want)
			}
		}
	}
}

func TestDiceValidate(t *testing.T) {
	d := DefaultDice()
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
	d.Attack[2] = 5
	if d.Validate() == nil {
		t.Fatal("fallende Grenzen müssen abgelehnt werden")
	}
	d = DefaultDice()
	d.Faces[DiceRed] = [6]int{}
	if d.Validate() == nil {
		t.Fatal("Würfel ohne Seiten muss abgelehnt werden")
	}
}

func TestDamageOf(t *testing.T) {
	d := DefaultDice()
	if got := d.DamageOf(DiceBlack, DiceRed); got != 4 {
		t.Fatalf("Schwarz gegen Rot: %d, erwartet 4", got)
	}
	if got := d.DamageOf(DiceBlack, DiceWhite); got != 1 {
		t.Fatalf("Schwarz gegen Weiß: %d, erwartet 1", got)
	}
	if got := d.DamageOf(DiceOrange, DiceBlack, DiceRed); got != 3 {
		t.Fatalf("Orange, Schwarz, Rot: %d, erwartet 3", got)
	}
}

// Ein Angriff aus mehreren Gebieten wirft trotzdem nur einen Würfel je Seite,
// gefärbt nach der Summe der Armeen.
// Jede angreifende Armee (jedes Startgebiet) wirft ihren eigenen Würfel;
// wer seinen Vergleich verliert, verliert an seiner Front.
func TestMultiSourceAttackOneDiePerFront(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{
		"a": {"anna", 6}, "c": {"anna", 9}, "e": {"anna", 1}, "b": {"ben", 20}, "d": {"ben", 1},
	})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "a", To: "b", Armies: 5}, {From: "c", To: "b", Armies: 8}}})
	g.StartResolution()
	g.Resolve(AutoRoller{}, nil)
	found := false
	for _, ev := range g.Events {
		if ev.Kind != "battle" || ev.Target != "b" {
			continue
		}
		found = true
		if len(ev.From) != 2 || len(ev.Parts) != 2 || ev.Parts[0] != 5 || ev.Parts[1] != 8 {
			t.Fatalf("Angriff aus zwei Gebieten mit 5 und 8 erwartet: %+v %+v", ev.From, ev.Parts)
		}
		parts := []int{5, 8}
		for i, r := range ev.Rolls {
			if len(r.D) != 1 || len(r.A) != len(r.AF) || len(r.FL) != 2 {
				t.Fatalf("Wurf %d: ein Würfel je Front erwartet: %+v", i, r)
			}
			if i == 0 && (len(r.A) != 2 || r.AC[0] != g.Rules.Dice.Color(5, true) || r.AC[1] != g.Rules.Dice.Color(8, true)) {
				t.Fatalf("erster Wurf: Farben nach 5 und 8 Armeen erwartet: %+v", r)
			}
			hit := g.Rules.Dice.DamageOf(append(append([]int{}, r.AC...), r.DC...)...)
			lost := 0
			for k, v := range r.A {
				f := r.AF[k]
				if v < r.D[0] && r.FL[f] != min(hit, parts[f]) {
					t.Fatalf("Wurf %d: Front %d verliert %d, erwartet %d", i, f, r.FL[f], min(hit, parts[f]))
				}
				if v >= r.D[0] && r.FL[f] != 0 {
					t.Fatalf("Wurf %d: Front %d hat gewonnen und trotzdem verloren", i, f)
				}
			}
			for f := range parts {
				parts[f] -= r.FL[f]
				lost += r.FL[f]
			}
			if lost != r.ALoss {
				t.Fatalf("Wurf %d: Summe der Frontverluste %d != %d", i, lost, r.ALoss)
			}
		}
	}
	if !found {
		t.Fatal("kein Kampf um b")
	}
}
