package game

import (
	"fmt"
	"math/rand/v2"
)

// Farbwürfel: Die Stärke einer Armee bestimmt die Farbe ihres Würfels. Jeder
// Würfel hat zwölf Seiten mit den Augen 1 bis 6, starke Würfel tragen die
// hohen Augen öfter.
const (
	DiceWhite = iota
	DiceYellow
	DiceOrange
	DiceRed
	DiceBlack
	DiceColors
)

// DiceRules ist die einstellbare Würfeltabelle.
type DiceRules struct {
	// Faces[Farbe][Auge-1] = Anzahl der Seiten mit diesem Auge.
	Faces [DiceColors][6]int `json:"faces"`
	// Ab so vielen Armeen würfelt der Angreifer Gelb, Orange, Rot, Schwarz.
	Attack [DiceColors - 1]int `json:"attack"`
	// Ab so vielen Armeen würfelt der Verteidiger Gelb, Orange, Rot, Schwarz
	// (0 = diese Farbe gibt es für den Verteidiger nicht).
	Defense [DiceColors - 1]int `json:"defense"`
	// Damage[Farbe] = Verluste pro verlorenem Vergleich. Maßstab ist der
	// schwächste Würfel des Wurfs.
	Damage [DiceColors]int `json:"damage"`
}

// DefaultDice ist die Tabelle aus der Recherche zum Gleichzug-Modus.
func DefaultDice() DiceRules {
	return DiceRules{
		Faces: [DiceColors][6]int{
			{4, 3, 2, 1, 1, 1}, // Weiß
			{2, 4, 2, 2, 1, 1}, // Gelb
			{1, 2, 3, 3, 2, 1}, // Orange
			{1, 1, 2, 2, 4, 2}, // Rot
			{1, 1, 1, 2, 3, 4}, // Schwarz
		},
		Attack:  [DiceColors - 1]int{4, 8, 13, 19},
		Defense: [DiceColors - 1]int{7, 13, 21, 0},
		Damage:  [DiceColors]int{1, 2, 3, 4, 5},
	}
}

// Color liefert die Würfelfarbe für eine Armee dieser Größe.
func (d DiceRules) Color(armies int, attacker bool) int {
	steps := d.Defense
	if attacker {
		steps = d.Attack
	}
	c := DiceWhite
	for i, from := range steps {
		if from > 0 && armies >= from {
			c = i + 1
		}
	}
	return c
}

// DamageOf liefert die Verluste je Vergleich: den Wert des schwächsten
// beteiligten Würfels (mindestens 1).
func (d DiceRules) DamageOf(colors ...int) int {
	low := DiceBlack
	for _, c := range colors {
		low = min(low, c)
	}
	return max(1, d.Damage[low])
}

// Roll würfelt einen Würfel der Farbe c.
func (d DiceRules) Roll(rng *rand.Rand, c int) int {
	faces := d.Faces[c]
	total := 0
	for _, n := range faces {
		total += n
	}
	k := rng.IntN(total)
	for pip, n := range faces {
		if k < n {
			return pip + 1
		}
		k -= n
	}
	return 6
}

// Validate prüft eine Tabelle aus dem Admin-Panel.
func (d DiceRules) Validate() error {
	names := [DiceColors]string{"Weiß", "Gelb", "Orange", "Rot", "Schwarz"}
	for c, faces := range d.Faces {
		total := 0
		for _, n := range faces {
			if n < 0 || n > 20 {
				return fmt.Errorf("Würfel %s: jede Seitenzahl muss zwischen 0 und 20 liegen.", names[c])
			}
			total += n
		}
		if total == 0 {
			return fmt.Errorf("Würfel %s braucht mindestens eine Seite.", names[c])
		}
	}
	for c, n := range d.Damage {
		if n < 1 || n > 20 {
			return fmt.Errorf("Der Verlustwert für %s muss zwischen 1 und 20 liegen.", names[c])
		}
	}
	for _, steps := range [][DiceColors - 1]int{d.Attack, d.Defense} {
		last := 0
		for i, from := range steps {
			if from == 0 {
				continue
			}
			if from < 2 || from > 999 {
				return fmt.Errorf("Die Armeegrenze für %s muss zwischen 2 und 999 liegen.", names[i+1])
			}
			if from <= last {
				return fmt.Errorf("Die Armeegrenzen müssen von Gelb bis Schwarz steigen.")
			}
			last = from
		}
	}
	return nil
}
