package game

import (
	"math"
	"slices"
	"sort"
)

// KI-Gegner: Ein Computer-Feldherr gibt in jeder Phase seine Befehle ab wie
// ein Mensch. Er sieht nur, was alle sehen (Besitz und Armeen), dazu seine
// eigenen Karten. Drei Stufen:
//
//   - Spaziergang: setzt zufällig, greift selten und nur mit klarer
//     Übermacht an, verschiebt nichts.
//   - Herausfordernd: baut Fronten auf, holt sich Kontinente, behält
//     Verteidiger an gefährdeten Grenzen, zieht Armeen aus dem Hinterland nach.
//   - Amok: ballt den Nachschub, greift überall an, wo es sich lohnt, auch
//     gemeinsam aus mehreren Gebieten, nutzt Vorstöße, bricht fremde
//     Kontinente und jagt schwache Spieler.

// BotLevel ist die Stufe eines KI-Gegners, leer = Mensch.
type BotLevel string

const (
	BotEasy   BotLevel = "spaziergang"
	BotMedium BotLevel = "herausfordernd"
	BotHard   BotLevel = "amok"
)

// BotLevels sind alle Stufen, von leicht nach schwer.
var BotLevels = []BotLevel{BotEasy, BotMedium, BotHard}

// Valid meldet, ob es die Stufe gibt.
func (l BotLevel) Valid() bool { return slices.Contains(BotLevels, l) }

type botProfile struct {
	// Angriff erst ab Armeen >= ratio * Verteidiger + extra
	ratio float64
	extra int
	// Höchstzahl Angriffe pro Runde
	maxAttacks int
	// Wahrscheinlichkeit, eine Runde ganz auszusetzen
	idle float64
	// Nachschub auf so viele Frontgebiete bündeln (0 = zufällig verteilen)
	focus int
	// Karten schon ab so vielen eintauschen (0 = nur, wenn es Pflicht ist)
	tradeAt int
	// Vorstöße, gemeinsame Angriffe aus mehreren Gebieten, Truppen nachziehen
	surges, joint, move bool
	// An Grenzen Verteidiger zurückbehalten (Anteil der stärksten Nachbararmee)
	guard float64
	// Kontinente und schwache Gegner bei der Zielwahl beachten
	strategic bool
}

func (l BotLevel) profile() botProfile {
	switch l {
	case BotHard:
		return botProfile{ratio: 1.0, extra: 2, maxAttacks: 99, focus: 2, tradeAt: 3, surges: true, joint: true, move: true, guard: 0.3, strategic: true}
	case BotMedium:
		return botProfile{ratio: 1.3, extra: 2, maxAttacks: 4, focus: 3, tradeAt: 4, move: true, guard: 0.6, strategic: true}
	default:
		return botProfile{ratio: 2.0, extra: 2, maxAttacks: 1, idle: 0.35}
	}
}

// BotSubmit lässt den KI-Gegner playerID seine Befehle für die laufende
// Phase abgeben. Gelingt das nicht, gibt er leere Befehle ab (Armeen landen
// dann zufällig), damit die Partie nie an ihm hängt.
func (g *Game) BotSubmit(playerID string) error {
	p := g.Player(playerID)
	if p == nil || p.Eliminated || p.Bot == "" {
		return nil
	}
	o := g.botOrders(p)
	if err := g.Submit(playerID, o); err != nil {
		_ = g.Submit(playerID, Orders{})
		return err
	}
	return nil
}

// BotAnswersPact: Spaziergang nimmt jeden Waffenstillstand an, Herausfordernd
// nur, wenn der Anbieter nicht der Stärkste ist, Amok nie.
func (g *Game) BotAnswersPact(botID, from string) bool {
	p := g.Player(botID)
	if p == nil {
		return false
	}
	switch p.Bot {
	case BotEasy:
		return true
	case BotMedium:
		for _, q := range g.Active() {
			if q.ID != from && g.territoryCount(q.ID) >= g.territoryCount(from) {
				return true
			}
		}
		return false
	default:
		return false
	}
}

func (g *Game) botOrders(p *Player) Orders {
	pr := p.Bot.profile()
	switch g.Phase {
	case PhasePlacement:
		return Orders{Reinforce: g.botPlace(p, pr, p.Budget, 0, true)}
	case PhaseReinforce:
		o := Orders{Trades: g.botTrades(p, pr)}
		budget := p.Budget
		for _, t := range o.Trades {
			budget += g.setTotal(p.ID, g.cardsOf(p, t))
		}
		o.Reinforce = g.botPlace(p, pr, budget, g.reinforceCap(p.ID, budget), false)
		return o
	case PhasePlanning:
		return g.botPlan(p, pr)
	case PhaseMove:
		return Orders{Move: g.botMove(p, pr)}
	}
	return Orders{}
}

func (g *Game) cardsOf(p *Player, ids [3]int) [3]Card {
	var set [3]Card
	for i, id := range ids {
		for _, c := range p.Cards {
			if c.ID == id {
				set[i] = c
			}
		}
	}
	return set
}

// botTrades tauscht, solange die Hand einen Satz hergibt.
func (g *Game) botTrades(p *Player, pr botProfile) [][3]int {
	if pr.tradeAt == 0 || len(p.Cards) < pr.tradeAt {
		return nil
	}
	hand := slices.Clone(p.Cards)
	var trades [][3]int
	for len(hand) >= 3 {
		set, ok := g.bestSet(p.ID, hand)
		if !ok {
			break
		}
		trades = append(trades, set)
		hand = slices.DeleteFunc(hand, func(c Card) bool { return slices.Contains(set[:], c.ID) })
	}
	return trades
}

// hostile: Gebiet eines Gegners, den der Bot angreifen darf und will.
func (g *Game) hostile(playerID, territory string) bool {
	owner := g.Territories[territory].Owner
	return !g.allied(playerID, owner) && g.PactBetween(playerID, owner) == nil
}

// enemyNeighbors: angrenzende Gebiete, die nicht dem eigenen Team gehören.
func (g *Game) enemyNeighbors(playerID, territory string) []string {
	var out []string
	for n := range g.adj[territory] {
		if !g.allied(playerID, g.Territories[n].Owner) {
			out = append(out, n)
		}
	}
	sort.Strings(out)
	return out
}

// threat: stärkste feindliche Armee an der Grenze eines Gebiets.
func (g *Game) threat(playerID, territory string) int {
	best := 0
	for _, n := range g.enemyNeighbors(playerID, territory) {
		best = max(best, g.Territories[n].Armies)
	}
	return best
}

func (g *Game) ownSorted(playerID string) []string {
	var own []string
	for id, t := range g.Territories {
		if t.Owner == playerID {
			own = append(own, id)
		}
	}
	sort.Strings(own)
	return own
}

func (g *Game) continentOf(territory string) string {
	for c, ids := range g.continent {
		if slices.Contains(ids, territory) {
			return c
		}
	}
	return ""
}

// targetValue: wie lohnend die Eroberung eines Gebiets ist, ohne die Kosten.
func (g *Game) targetValue(playerID, target string, pr botProfile) float64 {
	v := 1.0
	if !pr.strategic {
		return v
	}
	c := g.continentOf(target)
	ids := g.continent[c]
	bonus := 0
	for _, mc := range g.Map.Continents {
		if mc.ID == c {
			bonus = mc.Bonus
		}
	}
	mine := 0
	for _, id := range ids {
		if g.Territories[id].Owner == playerID {
			mine++
		}
	}
	if len(ids) > 0 {
		share := float64(mine+1) / float64(len(ids))
		v += 3 * share * share * float64(bonus) / 2
		if mine+1 == len(ids) {
			v += 2 * float64(bonus)
		}
	}
	owner := g.Territories[target].Owner
	if c != "" && g.holdsContinent(owner, c) {
		v += float64(bonus)
	}
	if n := g.territoryCount(owner); n <= 3 {
		// Wer den Letzten vertreibt, bekommt dessen Karten.
		v += float64(4 - n)
	}
	return v
}

type botTarget struct {
	from, to string
	value    float64
}

// frontTargets bewertet alle Angriffsziele aus eigenen Gebieten, bestes zuerst.
func (g *Game) frontTargets(p *Player, pr botProfile, armies func(string) int) []botTarget {
	var list []botTarget
	for _, from := range g.ownSorted(p.ID) {
		for _, to := range g.enemyNeighbors(p.ID, from) {
			if !g.hostile(p.ID, to) {
				continue
			}
			value := g.targetValue(p.ID, to, pr)
			power := float64(armies(from)) / float64(g.Territories[to].Armies+1)
			list = append(list, botTarget{from, to, value * math.Min(power, 4)})
		}
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].value > list[j].value })
	return list
}

// botPlace verteilt budget Armeen, je Gebiet höchstens limit (0 = frei).
func (g *Game) botPlace(p *Player, pr botProfile, budget, limit int, opening bool) map[string]int {
	place := map[string]int{}
	if budget <= 0 {
		return place
	}
	own := g.ownSorted(p.ID)
	var front []string
	for _, id := range own {
		if len(g.enemyNeighbors(p.ID, id)) > 0 {
			front = append(front, id)
		}
	}
	if len(front) == 0 {
		front = own
	}
	if len(front) == 0 {
		return place
	}
	add := func(id string) bool {
		if limit > 0 && place[id] >= limit {
			return false
		}
		place[id]++
		budget--
		return true
	}
	if pr.focus == 0 {
		for budget > 0 {
			placed := false
			for range len(front) {
				if add(front[g.rng.IntN(len(front))]) {
					placed = true
					break
				}
			}
			if !placed {
				break
			}
		}
		return place
	}

	// Rangliste der Frontgebiete: wo der beste Angriff startet, dazu
	// gefährdete Grenzen.
	score := map[string]float64{}
	for _, t := range g.frontTargets(p, pr, func(id string) int { return g.Territories[id].Armies }) {
		score[t.from] = math.Max(score[t.from], t.value)
	}
	for _, id := range front {
		gap := float64(g.threat(p.ID, id) - g.Territories[id].Armies)
		if gap > 0 {
			score[id] += pr.guard * gap / 2
		}
	}
	ranked := slices.Clone(front)
	sort.SliceStable(ranked, func(i, j int) bool { return score[ranked[i]] > score[ranked[j]] })
	focus := pr.focus
	if opening {
		focus *= 3
	}
	focus = min(focus, len(ranked))
	// Erst die gefährdeten Grenzen absichern, dann bündeln.
	if pr.guard > 0 {
		spare := budget / 2 // höchstens die Hälfte für die Abwehr
		for _, id := range ranked {
			need := int(math.Ceil(pr.guard*float64(g.threat(p.ID, id)))) - g.Territories[id].Armies - place[id]
			for range need {
				if spare == 0 || !add(id) {
					break
				}
				spare--
			}
		}
	}
	for budget > 0 {
		placed := false
		for i := range focus {
			if budget > 0 && add(ranked[i]) {
				placed = true
			}
		}
		if !placed {
			// Grenze erreicht: auf das nächste Gebiet ausweichen.
			if focus >= len(ranked) {
				break
			}
			focus++
		}
	}
	return place
}

// botPlan plant Angriffe und Vorstöße.
func (g *Game) botPlan(p *Player, pr botProfile) Orders {
	var o Orders
	if pr.idle > 0 && g.rng.Float64() < pr.idle {
		return o
	}
	avail := map[string]int{}
	for _, id := range g.ownSorted(p.ID) {
		avail[id] = g.Territories[id].Armies - 1
	}
	// Verteidiger, die an der Grenze bleiben sollen
	keep := func(id string) int {
		if pr.guard == 0 {
			return 0
		}
		return int(pr.guard * float64(g.threat(p.ID, id)) / 2)
	}
	need := func(to string) int {
		return int(math.Ceil(pr.ratio*float64(g.Territories[to].Armies))) + pr.extra
	}
	attacked := map[string]int{}
	for _, t := range g.frontTargets(p, pr, func(id string) int { return avail[id] }) {
		if len(o.Attacks) >= pr.maxAttacks {
			break
		}
		if _, done := attacked[t.to]; done {
			continue
		}
		free := avail[t.from] - keep(t.from)
		n := need(t.to)
		if free < n {
			continue
		}
		armies := n
		if pr.joint {
			armies = free // Amok: alles nach vorn
		} else if pr.strategic {
			armies = min(free, n+g.Territories[t.to].Armies)
		}
		o.Attacks = append(o.Attacks, Attack{From: t.from, To: t.to, Armies: armies})
		avail[t.from] -= armies
		attacked[t.to] = armies
	}

	// Amok: was einzeln nicht reicht, gemeinsam aus mehreren Gebieten.
	if pr.joint {
		var targets []string
		for _, id := range g.ownSorted(p.ID) {
			for _, to := range g.enemyNeighbors(p.ID, id) {
				if _, done := attacked[to]; !done && g.hostile(p.ID, to) && !slices.Contains(targets, to) {
					targets = append(targets, to)
				}
			}
		}
		sort.SliceStable(targets, func(i, j int) bool {
			return g.targetValue(p.ID, targets[i], pr) > g.targetValue(p.ID, targets[j], pr)
		})
		for _, to := range targets {
			if len(o.Attacks) >= pr.maxAttacks {
				break
			}
			var froms []string
			sum := 0
			for from := range g.adj[to] {
				if g.Territories[from].Owner == p.ID && avail[from]-keep(from) > 0 {
					froms = append(froms, from)
					sum += avail[from] - keep(from)
				}
			}
			if len(froms) < 2 || sum < need(to) {
				continue
			}
			sort.Strings(froms)
			for _, from := range froms {
				n := avail[from] - keep(from)
				o.Attacks = append(o.Attacks, Attack{From: from, To: to, Armies: n})
				avail[from] -= n
			}
			attacked[to] = sum
		}
	}

	// Vorstöße: aus einem Ziel mit großer Übermacht gleich weiter.
	if pr.surges {
		vis := g.Visible(p.ID)
		for _, a := range o.Attacks {
			if len(o.Surges) >= g.Rules.MaxSurges {
				break
			}
			left := attacked[a.To] - g.Territories[a.To].Armies - 1
			best, bestValue := "", 0.0
			for _, next := range g.enemyNeighbors(p.ID, a.To) {
				if _, done := attacked[next]; done || !g.hostile(p.ID, next) || g.Territories[next].Owner == p.ID {
					continue
				}
				if left < 2*g.botArmies(vis, next)+2 {
					continue
				}
				if v := g.targetValue(p.ID, next, pr); v > bestValue {
					best, bestValue = next, v
				}
			}
			if best != "" && !slices.ContainsFunc(o.Surges, func(s Surge) bool { return s.From == a.To }) {
				o.Surges = append(o.Surges, Surge{From: a.To, To: best, Armies: attacked[a.To]})
				attacked[best] = left
			}
		}
	}
	return o
}

// botMove zieht die größte Armee aus dem Hinterland an die gefährlichste
// erreichbare Grenze.
func (g *Game) botMove(p *Player, pr botProfile) *Move {
	if !pr.move {
		return nil
	}
	var from string
	for _, id := range g.ownSorted(p.ID) {
		if len(g.enemyNeighbors(p.ID, id)) == 0 && g.Territories[id].Armies > 1 &&
			(from == "" || g.Territories[id].Armies > g.Territories[from].Armies) {
			from = id
		}
	}
	if from == "" {
		return nil
	}
	var to string
	bestScore := -1.0
	for _, id := range g.ownSorted(p.ID) {
		if id == from || len(g.enemyNeighbors(p.ID, id)) == 0 || !g.connectedTeam(p.ID, from, id) {
			continue
		}
		score := float64(g.threat(p.ID, id))
		for _, t := range g.enemyNeighbors(p.ID, id) {
			if g.hostile(p.ID, t) {
				score = math.Max(score, g.targetValue(p.ID, t, pr)*3)
			}
		}
		if score > bestScore {
			to, bestScore = id, score
		}
	}
	if to == "" {
		return nil
	}
	return &Move{From: from, To: to, Armies: g.Territories[from].Armies - 1}
}
