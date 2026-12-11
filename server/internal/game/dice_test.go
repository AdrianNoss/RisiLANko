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

func TestFronts(t *testing.T) {
	for _, c := range []struct {
		armies, sources int
		want            []int
	}{{10, 1, []int{10}}, {10, 3, []int{4, 3, 3}}, {2, 3, []int{1, 1}}} {
		got := fronts(c.armies, c.sources)
		if len(got) != len(c.want) {
			t.Fatalf("fronts(%d, %d) = %v", c.armies, c.sources, got)
		}
		for i := range got {
			if got[i] != c.want[i] {
				t.Fatalf("fronts(%d, %d) = %v", c.armies, c.sources, got)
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
