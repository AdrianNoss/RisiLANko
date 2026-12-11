package game

// RamboMin ist die Zahl gegnerischer Armeen, die eine einzelne Armee besiegen
// muss, damit sie als Rambo gilt.
const RamboMin = 3

// Rambo ist eine einzelne Armee, die mindestens RamboMin gegnerische Armeen
// besiegt hat, bevor sie selbst gefallen ist (oder bis heute steht).
type Rambo struct {
	Player string `json:"player"`
	// Gebiet, um das die Armee gekämpft hat
	Territory string `json:"territory"`
	// Runde, in der die Armee allein dastand
	Round int `json:"round"`
	Kills int `json:"kills"`
	// Die Armee ist am Ende doch gefallen.
	Fell bool `json:"fell"`
}

// loneArmy verfolgt eine Seite, die nur noch eine Armee hat.
type loneArmy struct {
	player    string
	territory string
	round     int
	kills     int
	// Index in Game.Rambos, sobald sie als Rambo zählt, sonst -1
	idx int
}

func newLone(player, territory string, round int) *loneArmy {
	return &loneArmy{player: player, territory: territory, round: round, idx: -1}
}

// loneHit zählt besiegte Gegner und trägt die Armee ab RamboMin in g.Rambos ein.
func (g *Game) loneHit(l *loneArmy, kills int) {
	if l == nil || kills <= 0 {
		return
	}
	l.kills += kills
	if l.kills < RamboMin {
		return
	}
	if l.idx < 0 {
		l.idx = len(g.Rambos)
		g.Rambos = append(g.Rambos, Rambo{Player: l.player, Territory: l.territory, Round: l.round})
	}
	g.Rambos[l.idx].Kills = l.kills
}

func (g *Game) loneFell(l *loneArmy) {
	if l != nil && l.idx >= 0 {
		g.Rambos[l.idx].Fell = true
	}
}

// trackRambos sucht in den Kämpfen einer Runde einzelne Armeen, die viele
// Gegner besiegen. Ein Verteidiger, der allein ein Gebiet hält, bleibt über
// mehrere Angriffe und Runden derselbe, solange niemand dazukommt; eine
// einzelne Angriffsarmee, die ein Gebiet nimmt, hält es danach weiter allein.
// Bei gemeinsamen Angriffen zählt nur der Verteidiger.
func (g *Game) trackRambos() {
	if g.lone == nil {
		g.lone = map[string]*loneArmy{}
	}
	for _, ev := range g.Events {
		switch ev.Kind {
		case "move":
			// Verstärkung im Kampf: das Gebiet ist nicht mehr allein.
			delete(g.lone, ev.Target)
			continue
		case "clash", "battle", "spoils":
		default:
			continue
		}
		battle := ev.Kind == "battle"
		joint := len(ev.Joint) > 0
		a, d := ev.Armies, ev.Defenders
		var att, def *loneArmy
		if l := g.lone[ev.Target]; battle && l != nil && l.player == ev.Opponent && d == 1 {
			def = l
		}
		if battle {
			delete(g.lone, ev.Target)
		}
		for _, r := range ev.Rolls {
			if d == 1 && def == nil {
				def = newLone(ev.Opponent, ev.Target, g.Round)
			}
			if a == 1 && att == nil && !joint {
				att = newLone(ev.Player, ev.Target, g.Round)
			}
			g.loneHit(def, r.ALoss)
			g.loneHit(att, r.DLoss)
			a -= r.ALoss
			d -= r.DLoss
			if r.DLoss > 0 && def != nil {
				g.loneFell(def)
				def = nil
			}
			if r.ALoss > 0 && att != nil {
				g.loneFell(att)
				att = nil
			}
		}
		if !battle {
			continue
		}
		switch {
		case def != nil && d == 1 && ev.Winner == ev.Opponent:
			g.lone[ev.Target] = def
		case att != nil && a == 1 && ev.Winner == ev.Player && !ev.Retreat:
			att.territory = ev.Target
			g.lone[ev.Target] = att
		}
	}
}
