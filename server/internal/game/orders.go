package game

import (
	"errors"
	"fmt"
)

// plan ist das geprüfte Ergebnis eines Befehlssatzes.
type plan struct {
	tradeValue int
	bonusAt    []string
	available  map[string]int // Armeen je Gebiet nach Verstärkung und Gebietsbonus
}

// Submit prüft die Befehle eines Spielers und merkt sie vor. Bis zum Ende der
// Phase darf der Spieler neu abgeben; es gilt die letzte Abgabe.
func (g *Game) Submit(playerID string, o Orders) error {
	p := g.Player(playerID)
	if p == nil || p.Eliminated {
		return errors.New("Du spielst in dieser Partie nicht mit.")
	}
	switch g.Phase {
	case PhasePlacement:
		if len(o.Trades) > 0 || len(o.Attacks) > 0 || len(o.Surges) > 0 || o.Move != nil {
			return errors.New("In der Verteilphase werden nur Armeen gesetzt.")
		}
	case PhaseReinforce:
		if len(o.Attacks) > 0 || len(o.Surges) > 0 || o.Move != nil {
			return errors.New("In der Verstärkungsphase werden nur Armeen gesetzt und Karten eingetauscht.")
		}
	case PhasePlanning:
		if len(o.Trades) > 0 {
			return errors.New("Karten werden in der Verstärkungsphase eingetauscht.")
		}
		if o.Move != nil {
			return errors.New("Verschoben wird erst in der Bewegungsphase nach den Kämpfen.")
		}
	case PhaseMove:
		if len(o.Trades) > 0 || len(o.Reinforce) > 0 || len(o.Attacks) > 0 || len(o.Surges) > 0 {
			return errors.New("In der Bewegungsphase wird nur einmal verschoben.")
		}
	default:
		return errors.New("Gerade werden keine Befehle angenommen.")
	}
	if _, err := g.check(p, &o); err != nil {
		return err
	}
	p.Orders = &o
	p.Submitted = true
	return nil
}

func (g *Game) owns(playerID, territory string) bool {
	t, ok := g.Territories[territory]
	return ok && t.Owner == playerID
}

func (g *Game) name(territory string) string {
	for _, t := range g.Map.Territories {
		if t.ID == territory {
			return t.Name
		}
	}
	return territory
}

func (g *Game) check(p *Player, o *Orders) (*plan, error) {
	pl := &plan{available: map[string]int{}}

	// Kartentausch
	used := map[int]bool{}
	hand := map[int]Card{}
	for _, c := range p.Cards {
		hand[c.ID] = c
	}
	for _, ids := range o.Trades {
		var set [3]Card
		for i, id := range ids {
			c, ok := hand[id]
			if !ok || used[id] {
				return nil, errors.New("Diese Karten kannst du nicht eintauschen.")
			}
			used[id] = true
			set[i] = c
		}
		v := g.Rules.SetValue(set)
		if v == 0 {
			return nil, errors.New("Ein Satz braucht drei gleiche Einheiten oder je einen Soldaten, Reiter und eine Kanone (Joker zählen für jede).")
		}
		pl.tradeValue += v
		for _, c := range set {
			if g.owns(p.ID, c.Territory) {
				pl.bonusAt = append(pl.bonusAt, c.Territory)
				break
			}
		}
	}

	// Verstärkung
	budget := p.Budget + pl.tradeValue
	sum := 0
	for id, n := range o.Reinforce {
		if !g.owns(p.ID, id) {
			return nil, fmt.Errorf("%s gehört dir nicht.", g.name(id))
		}
		if n < 0 {
			return nil, errors.New("Negative Verstärkung gibt es nicht.")
		}
		sum += n
	}
	if sum > budget {
		return nil, fmt.Errorf("Du hast nur %d Armeen zum Setzen, nicht %d.", budget, sum)
	}
	if limit := g.reinforceCap(p.ID, budget); limit > 0 {
		for id, n := range o.Reinforce {
			if n > limit {
				return nil, fmt.Errorf("Auf %s darfst du höchstens %d Armeen setzen.", g.name(id), limit)
			}
		}
	}
	for id, t := range g.Territories {
		if t.Owner == p.ID {
			pl.available[id] = t.Armies + o.Reinforce[id]
		}
	}
	for _, id := range pl.bonusAt {
		pl.available[id] += g.Rules.TerritoryBonus
	}

	// Angriffe
	outgoing := map[string]int{}
	attacked := map[string]bool{}
	pairs := map[[2]string]bool{}
	for _, a := range o.Attacks {
		if !g.owns(p.ID, a.From) {
			return nil, fmt.Errorf("Angriff aus %s: das Gebiet gehört dir nicht.", g.name(a.From))
		}
		if _, ok := g.Territories[a.To]; !ok || g.owns(p.ID, a.To) {
			return nil, fmt.Errorf("Angriff auf %s ist nicht möglich.", g.name(a.To))
		}
		if g.allied(p.ID, g.Territories[a.To].Owner) {
			return nil, fmt.Errorf("%s gehört deinem Team.", g.name(a.To))
		}
		if !g.adj[a.From][a.To] {
			return nil, fmt.Errorf("%s grenzt nicht an %s.", g.name(a.From), g.name(a.To))
		}
		if a.Armies < 1 {
			return nil, errors.New("Ein Angriff braucht mindestens eine Armee.")
		}
		key := [2]string{a.From, a.To}
		if pairs[key] {
			return nil, fmt.Errorf("Der Angriff von %s auf %s ist doppelt.", g.name(a.From), g.name(a.To))
		}
		pairs[key] = true
		outgoing[a.From] += a.Armies
		attacked[a.To] = true
	}

	// Vorstöße
	if len(o.Surges) > g.Rules.MaxSurges {
		return nil, fmt.Errorf("Höchstens %d Vorstöße pro Runde.", g.Rules.MaxSurges)
	}
	for _, s := range o.Surges {
		if !attacked[s.From] {
			return nil, fmt.Errorf("Ein Vorstoß aus %s braucht einen Angriff auf %s in derselben Runde.", g.name(s.From), g.name(s.From))
		}
		if _, ok := g.Territories[s.To]; !ok || !g.adj[s.From][s.To] {
			return nil, fmt.Errorf("%s grenzt nicht an %s.", g.name(s.From), g.name(s.To))
		}
		if s.Armies < 1 {
			return nil, errors.New("Ein Vorstoß braucht mindestens eine Armee.")
		}
		if owner := g.Territories[s.To].Owner; owner != p.ID && g.allied(p.ID, owner) {
			return nil, fmt.Errorf("%s gehört deinem Team.", g.name(s.To))
		}
	}

	// Verschieben
	if m := o.Move; m != nil {
		to, ok := g.Territories[m.To]
		if !g.owns(p.ID, m.From) || !ok || !g.allied(p.ID, to.Owner) || m.From == m.To {
			if g.Variant.Teams {
				return nil, errors.New("Verschieben geht nur von einem eigenen Gebiet in ein Gebiet deines Teams.")
			}
			return nil, errors.New("Verschieben geht nur zwischen zwei eigenen Gebieten.")
		}
		if !g.connectedTeam(p.ID, m.From, m.To) {
			return nil, fmt.Errorf("%s und %s sind nicht über eigene Gebiete verbunden.", g.name(m.From), g.name(m.To))
		}
		if m.Armies < 1 {
			return nil, errors.New("Verschieben braucht mindestens eine Armee.")
		}
		outgoing[m.From] += m.Armies
	}

	for id, n := range outgoing {
		if n > pl.available[id]-1 {
			return nil, fmt.Errorf("Aus %s kannst du höchstens %d Armeen abziehen, eine muss bleiben.", g.name(id), pl.available[id]-1)
		}
	}
	return pl, nil
}
