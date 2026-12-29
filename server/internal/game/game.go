package game

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"sort"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// Game ist eine laufende Partie.
type Game struct {
	Map   *gamemap.Map
	Rules Rules

	Phase       Phase
	Round       int
	Players     []*Player
	Territories map[string]*TerritoryState
	Winner      string
	// Alle Sieger (bei Gleichstand oder Teamsieg mehrere).
	Winners []string
	Variant Variant

	// Zustand vor der letzten Auflösung und ihre Ereignisse, für den Rückblick.
	Before map[string]TerritoryState
	Events []Event
	// Der Kampf, der gerade läuft (nur in PhaseResolving).
	Live *LiveBattle
	// Stand nach jeder Runde, für die Auswertung (Runde 0 = nach der Verteilphase).
	History []RoundStats
	// Bündnisse: geschlossene Pakte, offene Angebote und alle Paktbrüche.
	Pacts    []Pact
	Offers   []PactOffer
	Breaches []Breach
	// Einzelne Armeen, die mindestens fünf Gegner besiegt haben (rambo.go).
	Rambos []Rambo

	lone map[string]*loneArmy

	adj       map[string]map[string]bool
	continent map[string][]string
	deck      []Card
	discard   []Card
	rng       *rand.Rand
}

// New startet eine Partie: Gebiete werden zufällig verteilt, jedes Gebiet
// bekommt eine Armee, die übrigen Startarmeen setzen die Spieler in der
// Verteilphase.
func New(m *gamemap.Map, seats []Seat, rules Rules, variant Variant, rng *rand.Rand) (*Game, error) {
	variant = variant.Normalize()
	if err := variant.Validate(); err != nil {
		return nil, err
	}
	if variant.Teams {
		if err := checkTeams(seats); err != nil {
			return nil, err
		}
	}
	if len(seats) < 2 {
		return nil, errors.New("Für eine Partie braucht es mindestens 2 Spieler.")
	}
	if len(seats) > len(rules.StartArmies)-1 || len(seats) > m.MaxPlayers {
		return nil, fmt.Errorf("Zu viele Spieler für diese Karte (höchstens %d).", m.MaxPlayers)
	}
	if len(m.Territories) < len(seats) {
		return nil, errors.New("Die Karte hat weniger Gebiete als Spieler.")
	}
	g := &Game{
		Map:         m,
		Rules:       rules,
		Variant:     variant,
		Phase:       PhasePlacement,
		Territories: map[string]*TerritoryState{},
		adj:         map[string]map[string]bool{},
		continent:   map[string][]string{},
		rng:         rng,
	}
	for _, t := range m.Territories {
		g.adj[t.ID] = map[string]bool{}
		g.continent[t.Continent] = append(g.continent[t.Continent], t.ID)
	}
	for _, l := range m.Links {
		g.adj[l.A][l.B] = true
		g.adj[l.B][l.A] = true
	}
	for _, s := range seats {
		p := &Player{ID: s.ID, Name: s.Name, Color: s.Color, Bot: s.Bot}
		if variant.Teams {
			p.Team = s.Team
		}
		g.Players = append(g.Players, p)
	}

	order := make([]string, len(m.Territories))
	for i, t := range m.Territories {
		order[i] = t.ID
	}
	rng.Shuffle(len(order), func(i, j int) { order[i], order[j] = order[j], order[i] })
	for i, id := range order {
		g.Territories[id] = &TerritoryState{Owner: g.Players[i%len(g.Players)].ID, Armies: 1}
	}

	start := rules.StartArmies[len(seats)]
	for _, p := range g.Players {
		p.Budget = max(0, start-g.territoryCount(p.ID))
	}

	symbols := []Symbol{Soldier, Rider, Cannon}
	for i, t := range m.Territories {
		g.deck = append(g.deck, Card{ID: i + 1, Territory: t.ID, Symbol: symbols[i%3]})
	}
	for i := range JokersPerDeck {
		g.deck = append(g.deck, Card{ID: len(m.Territories) + i + 1, Symbol: Joker})
	}
	rng.Shuffle(len(g.deck), func(i, j int) { g.deck[i], g.deck[j] = g.deck[j], g.deck[i] })
	if variant.Mode == ModeMission {
		g.assignMissions()
	}
	return g, nil
}

// Player liefert einen Spieler oder nil.
func (g *Game) Player(id string) *Player {
	for _, p := range g.Players {
		if p.ID == id {
			return p
		}
	}
	return nil
}

func (g *Game) territoryCount(playerID string) int {
	n := 0
	for _, t := range g.Territories {
		if t.Owner == playerID {
			n++
		}
	}
	return n
}

func (g *Game) armyCount(playerID string) int {
	n := 0
	for _, t := range g.Territories {
		if t.Owner == playerID {
			n += t.Armies
		}
	}
	return n
}

// Reinforcement ist der Grundnachschub: Gebiete / 3 (mindestens
// MinReinforcement) plus der Bonus gehaltener Kontinente (continentShare).
func (g *Game) Reinforcement(playerID string) int {
	n := max(g.Rules.MinReinforcement, g.territoryCount(playerID)/3)
	for _, c := range g.Map.Continents {
		n += g.continentShare(playerID, c)
	}
	return n
}

// continentShare ist der Anteil eines Spielers am Bonus eines Kontinents. Wer
// ihn allein hält, bekommt alles; ein Team teilt nach gehaltenen Gebieten.
// Abgerundet wird zuerst, die übrigen Armeen gehen an die größten Reste, bei
// Gleichstand an den mit weniger Gebieten insgesamt, dann nach Platz. Die
// Summe ist so immer genau der Bonus.
func (g *Game) continentShare(playerID string, c gamemap.Continent) int {
	ids := g.continent[c.ID]
	held := map[string]int{}
	for _, id := range ids {
		owner := g.Territories[id].Owner
		if !g.allied(playerID, owner) {
			return 0
		}
		held[owner]++
	}
	if held[playerID] == 0 {
		return 0
	}
	var holders []string
	left := c.Bonus
	for _, p := range g.Players {
		if held[p.ID] > 0 {
			holders = append(holders, p.ID)
			left -= c.Bonus * held[p.ID] / len(ids)
		}
	}
	sort.SliceStable(holders, func(i, j int) bool {
		a, b := holders[i], holders[j]
		if ra, rb := c.Bonus*held[a]%len(ids), c.Bonus*held[b]%len(ids); ra != rb {
			return ra > rb
		}
		return g.territoryCount(a) < g.territoryCount(b)
	})
	share := c.Bonus * held[playerID] / len(ids)
	if slices.Index(holders, playerID) < left {
		share++
	}
	return share
}

func (g *Game) holdsContinent(playerID, continentID string) bool {
	ids := g.continent[continentID]
	for _, id := range ids {
		if g.Territories[id].Owner != playerID {
			return false
		}
	}
	return len(ids) > 0
}

// Active liefert die Spieler, die noch im Spiel sind.
func (g *Game) Active() []*Player {
	var list []*Player
	for _, p := range g.Players {
		if !p.Eliminated {
			list = append(list, p)
		}
	}
	return list
}

// AllSubmitted meldet, ob alle aktiven Spieler, für die connected true liefert,
// ihre Befehle abgegeben haben.
func (g *Game) AllSubmitted(connected func(playerID string) bool) bool {
	for _, p := range g.Active() {
		if connected(p.ID) && !p.Submitted {
			return false
		}
	}
	return true
}

// SetValue liefert die Armeen für einen Satz aus drei Karten, 0 wenn ungültig.
// Gültig sind drei gleiche Einheiten oder je eine von jeder Sorte; ein Joker
// steht für jede Einheit, und es zählt der beste mögliche Satz.
func (r Rules) SetValue(cards [3]Card) int {
	count := map[Symbol]int{}
	for _, c := range cards {
		count[c.Symbol]++
	}
	jokers := count[Joker]
	best := 0
	for _, u := range []struct {
		sym   Symbol
		value int
	}{{Soldier, r.SetSoldiers}, {Rider, r.SetRiders}, {Cannon, r.SetCannons}} {
		if count[u.sym]+jokers == 3 {
			best = max(best, u.value)
		}
	}
	distinct := 0
	for _, s := range []Symbol{Soldier, Rider, Cannon} {
		distinct += min(count[s], 1)
	}
	if distinct+jokers == 3 && count[Soldier] <= 1 && count[Rider] <= 1 && count[Cannon] <= 1 {
		best = max(best, r.SetMixed)
	}
	return best
}

// trade wertet einen Kartentausch aus und entfernt die Karten aus der Hand.
// Liefert die Armeen samt Gebietsbonus.
func (g *Game) trade(p *Player, ids [3]int) int {
	var set [3]Card
	for i, id := range ids {
		for j, c := range p.Cards {
			if c.ID == id {
				set[i] = c
				p.Cards = append(p.Cards[:j], p.Cards[j+1:]...)
				break
			}
		}
	}
	g.discard = append(g.discard, set[:]...)
	return g.setTotal(p.ID, set)
}

// setTotal: Armeen eines Satzes samt Gebietsbonus für jede Karte, die ein
// eigenes Gebiet zeigt (Joker zeigen keins); 0 wenn der Satz ungültig ist.
func (g *Game) setTotal(playerID string, set [3]Card) int {
	v := g.Rules.SetValue(set)
	if v == 0 {
		return 0
	}
	for _, c := range set {
		if g.owns(playerID, c.Territory) {
			v += g.Rules.TerritoryBonus
		}
	}
	return v
}

// TradeNow tauscht einen Satz sofort ein, in jeder Phase außer der
// Verstärkung (dort läuft der Tausch über die Befehle). Die Armeen und der
// Gebietsbonus kommen erst in der nächsten Verstärkungsphase dazu.
func (g *Game) TradeNow(playerID string, ids [3]int) error {
	p := g.Player(playerID)
	if p == nil || p.Eliminated {
		return errors.New("Du spielst in dieser Partie nicht mit.")
	}
	switch g.Phase {
	case PhaseReinforce:
		return errors.New("In der Verstärkung wird über die Befehle eingetauscht.")
	case PhasePlanning, PhaseResolving, PhaseReview, PhaseMove:
	default:
		return errors.New("Gerade kann nicht eingetauscht werden.")
	}
	hand := map[int]Card{}
	for _, c := range p.Cards {
		hand[c.ID] = c
	}
	var set [3]Card
	for i, id := range ids {
		c, ok := hand[id]
		if !ok {
			return errors.New("Diese Karten kannst du nicht eintauschen.")
		}
		delete(hand, id)
		set[i] = c
	}
	if g.Rules.SetValue(set) == 0 {
		return errors.New("Ein Satz braucht drei gleiche Einheiten oder je einen Soldaten, Reiter und eine Kanone (Joker zählen für jede).")
	}
	p.Banked += g.trade(p, ids)
	return nil
}

// bestSet sucht den wertvollsten gültigen Satz in einer Hand, Gebietsbonus
// eingerechnet.
func (g *Game) bestSet(playerID string, cards []Card) ([3]int, bool) {
	best, found, bestValue := [3]int{}, false, 0
	for i := 0; i < len(cards); i++ {
		for j := i + 1; j < len(cards); j++ {
			for k := j + 1; k < len(cards); k++ {
				v := g.setTotal(playerID, [3]Card{cards[i], cards[j], cards[k]})
				if v > bestValue {
					best, found, bestValue = [3]int{cards[i].ID, cards[j].ID, cards[k].ID}, true, v
				}
			}
		}
	}
	return best, found
}

func (g *Game) drawCard(p *Player) {
	if len(g.deck) == 0 {
		g.deck, g.discard = g.discard, nil
		g.rng.Shuffle(len(g.deck), func(i, j int) { g.deck[i], g.deck[j] = g.deck[j], g.deck[i] })
	}
	if len(g.deck) == 0 {
		return
	}
	p.Cards = append(p.Cards, g.deck[0])
	g.deck = g.deck[1:]
}

// startRound beginnt eine neue Runde mit der Verstärkungsphase. Wer zu viele
// Karten hat, tauscht automatisch den besten Satz ein; die Armeen kommen zum
// Nachschub dazu.
func (g *Game) startRound() {
	g.Phase = PhaseReinforce
	g.Round++
	g.expirePacts()
	for _, p := range g.Active() {
		p.Orders, p.Submitted = nil, false
		p.Budget = g.Reinforcement(p.ID) + p.Banked
		p.Banked = 0
		for len(p.Cards) >= g.Rules.ForcedTradeAt {
			set, ok := g.bestSet(p.ID, p.Cards)
			if !ok {
				break
			}
			p.Budget += g.trade(p, set)
		}
	}
}

// connectedOwn prüft, ob zwei eigene Gebiete über eine Kette eigener Gebiete verbunden sind.
func (g *Game) connectedOwn(playerID, from, to string) bool {
	seen := map[string]bool{from: true}
	queue := []string{from}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		if cur == to {
			return true
		}
		for next := range g.adj[cur] {
			if !seen[next] && g.Territories[next].Owner == playerID {
				seen[next] = true
				queue = append(queue, next)
			}
		}
	}
	return false
}

// reinforceCap: höchstens so viele Armeen darf der Spieler in der
// Verstärkungsphase auf ein Gebiet setzen (0 = ohne Grenze). Reichen seine
// Gebiete für budget Armeen nicht, steigt die Grenze entsprechend.
func (g *Game) reinforceCap(playerID string, budget int) int {
	if g.Phase != PhaseReinforce || g.Rules.ReinforceCap <= 0 {
		return 0
	}
	own := g.territoryCount(playerID)
	if own == 0 {
		return 0
	}
	return max(g.Rules.ReinforceCap, (budget+own-1)/own)
}

// randomPlacement verteilt n Armeen zufällig auf eigene Gebiete, je Gebiet
// höchstens limit (0 = ohne Grenze, zählt mit, was in into schon steht).
func (g *Game) randomPlacement(playerID string, n int, into map[string]int, limit int) {
	var own []string
	for id, t := range g.Territories {
		if t.Owner == playerID {
			own = append(own, id)
		}
	}
	sort.Strings(own)
	for range n {
		free := own
		if limit > 0 {
			free = slices.DeleteFunc(slices.Clone(own), func(id string) bool { return into[id] >= limit })
		}
		if len(free) == 0 {
			free = own
		}
		if len(free) == 0 {
			return
		}
		into[free[g.rng.IntN(len(free))]]++
	}
}
