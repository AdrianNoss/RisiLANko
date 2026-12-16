package game

import (
	"errors"
	"fmt"
	"math"
	"sort"
)

// Mode ist die Siegbedingung einer Partie.
type Mode string

const (
	// ModeWorld: Sieg, wer alle Gebiete hält (Standard).
	ModeWorld Mode = "world"
	// ModeRounds: nach dem Rundenlimit gewinnt die höchste Punktzahl.
	ModeRounds Mode = "rounds"
	// ModeMission: jeder hat ein geheimes Ziel, wer es zuerst erfüllt, gewinnt.
	ModeMission Mode = "mission"
)

// Grenzen für Varianten.
const (
	MinRoundLimit = 3
	MaxRoundLimit = 50
	MaxTeams      = 5
)

// Variant beschreibt die gewählte Spielvariante.
type Variant struct {
	Mode       Mode `json:"mode"`
	RoundLimit int  `json:"roundLimit,omitempty"`
	// Teams: Spieler mit gleicher Teamnummer gewinnen gemeinsam.
	Teams bool `json:"teams,omitempty"`
	// Fog: Nebel des Krieges, Armeen nur in eigenen und benachbarten Gebieten sichtbar.
	Fog bool `json:"fog,omitempty"`
}

// Normalize setzt den Standardmodus, wenn keiner gewählt ist.
func (v Variant) Normalize() Variant {
	if v.Mode == "" {
		v.Mode = ModeWorld
	}
	if v.Mode != ModeRounds {
		v.RoundLimit = 0
	}
	return v
}

// Validate prüft eine Variante ohne Spielerbezug.
func (v Variant) Validate() error {
	switch v.Mode {
	case ModeWorld, ModeMission:
	case ModeRounds:
		if v.RoundLimit < MinRoundLimit || v.RoundLimit > MaxRoundLimit {
			return fmt.Errorf("Das Rundenlimit muss zwischen %d und %d liegen.", MinRoundLimit, MaxRoundLimit)
		}
	default:
		return errors.New("Unbekannte Spielvariante.")
	}
	if v.Teams && v.Mode == ModeMission {
		return errors.New("Geheime Missionen gibt es nur ohne Teams.")
	}
	return nil
}

// Mission ist ein geheimes Ziel.
type Mission struct {
	// territories, strong, continents, destroy, places (Kartenmission)
	Kind        string   `json:"kind"`
	Count       int      `json:"count,omitempty"`
	MinArmies   int      `json:"minArmies,omitempty"`
	Continents  []string `json:"continents,omitempty"`
	Target      string   `json:"target,omitempty"`
	Territories []string `json:"territories,omitempty"`
	Text        string   `json:"text"`
	// Texts: Übersetzungen des Auftrags je Sprachcode (nur Kartenmissionen)
	Texts map[string]string `json:"texts,omitempty"`
}

// allied: gleicher Spieler oder im selben Team.
func (g *Game) allied(a, b string) bool {
	if a == b {
		return true
	}
	if !g.Variant.Teams {
		return false
	}
	pa, pb := g.Player(a), g.Player(b)
	return pa != nil && pb != nil && pa.Team != 0 && pa.Team == pb.Team
}

// connectedTeam: wie connectedOwn, aber über Gebiete des eigenen Teams.
func (g *Game) connectedTeam(playerID, from, to string) bool {
	seen := map[string]bool{from: true}
	queue := []string{from}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		if cur == to {
			return true
		}
		for next := range g.adj[cur] {
			if !seen[next] && g.allied(playerID, g.Territories[next].Owner) {
				seen[next] = true
				queue = append(queue, next)
			}
		}
	}
	return false
}

// Score ist die Punktzahl für das Rundenlimit: ein Punkt je Gebiet, der
// Bonus gehaltener Kontinente zählt doppelt.
func (g *Game) Score(playerID string) int {
	score := g.territoryCount(playerID)
	for _, c := range g.Map.Continents {
		if g.holdsContinent(playerID, c.ID) {
			score += 2 * c.Bonus
		}
	}
	return score
}

func (g *Game) continentName(id string) string {
	for _, c := range g.Map.Continents {
		if c.ID == id {
			return c.Name
		}
	}
	return id
}

// assignMissions verteilt geheime Ziele. Kontinentpaare sind so gewählt,
// dass sie zusammen 20 bis 40 Prozent der Gebiete umfassen.
func (g *Game) assignMissions() {
	n := len(g.Map.Territories)
	var pairs [][2]string
	ids := make([]string, 0, len(g.Map.Continents))
	for _, c := range g.Map.Continents {
		ids = append(ids, c.ID)
	}
	for i := range ids {
		for j := i + 1; j < len(ids); j++ {
			size := len(g.continent[ids[i]]) + len(g.continent[ids[j]])
			if float64(size) >= 0.2*float64(n) && float64(size) <= 0.4*float64(n) {
				pairs = append(pairs, [2]string{ids[i], ids[j]})
			}
		}
	}
	g.rng.Shuffle(len(pairs), func(i, j int) { pairs[i], pairs[j] = pairs[j], pairs[i] })
	// Kartenmissionen gemischt; jeder bekommt eine andere, solange es reicht.
	places := make([]int, len(g.Map.Missions))
	for i := range places {
		places[i] = i
	}
	g.rng.Shuffle(len(places), func(i, j int) { places[i], places[j] = places[j], places[i] })
	nextPlace := 0
	for i, p := range g.Players {
		mr := g.Rules.Missions
		var kinds []string
		if mr.Territories {
			kinds = append(kinds, "territories")
		}
		if mr.Strong {
			kinds = append(kinds, "strong")
		}
		if mr.Destroy {
			kinds = append(kinds, "destroy")
		}
		if mr.Continents && len(pairs) > 0 {
			kinds = append(kinds, "continents", "continents")
		}
		if !mr.NoMap && len(places) > 0 {
			// Kartenmissionen sind das Besondere einer Karte: doppelt so oft
			kinds = append(kinds, "places", "places")
		}
		if len(kinds) == 0 {
			// nur Kontinentpaare erlaubt, aber die Karte hat keine passenden
			kinds = []string{"territories"}
		}
		var m Mission
		switch kinds[g.rng.IntN(len(kinds))] {
		case "strong":
			m = g.strongMission()
		case "continents":
			pair := pairs[i%len(pairs)]
			m = Mission{Kind: "continents", Continents: pair[:]}
			m.Text = fmt.Sprintf("Beherrsche %s und %s vollständig.", g.continentName(pair[0]), g.continentName(pair[1]))
		case "places":
			mm := g.Map.Missions[places[nextPlace%len(places)]]
			nextPlace++
			m = Mission{Kind: "places", Territories: append([]string(nil), mm.Territories...), Text: mm.Text, Texts: mm.Texts}
		case "destroy":
			others := make([]*Player, 0, len(g.Players)-1)
			for _, o := range g.Players {
				if o != p {
					others = append(others, o)
				}
			}
			t := others[g.rng.IntN(len(others))]
			m = Mission{Kind: "destroy", Target: t.ID, Text: fmt.Sprintf("Besiege %s: nimm %s das letzte Gebiet ab.", t.Name, t.Name)}
		default:
			m = g.territoryMission()
		}
		p.Mission = &m
	}
}

// Die Zielgrößen hängen von der Spielerzahl ab: zum fairen Anteil der
// Gebiete kommt ein fester Aufschlag, damit niemand sein Ziel schon beim
// Start erfüllt.
func (g *Game) missionShare(extra float64) int {
	share := 1/float64(len(g.Players)) + extra
	return min(len(g.Map.Territories), int(math.Ceil(share*float64(len(g.Map.Territories)))))
}

func (g *Game) territoryMission() Mission {
	count := g.missionShare(float64(g.Rules.Missions.TerritoryExtra) / 100)
	return Mission{Kind: "territories", Count: count, Text: fmt.Sprintf("Halte mindestens %d Gebiete.", count)}
}

func (g *Game) strongMission() Mission {
	count := g.missionShare(float64(g.Rules.Missions.StrongExtra) / 100)
	armies := max(2, g.Rules.Missions.StrongArmies)
	return Mission{Kind: "strong", Count: count, MinArmies: armies, Text: fmt.Sprintf("Halte mindestens %d Gebiete mit je mindestens %d Armeen.", count, armies)}
}

// missionDone prüft das geheime Ziel eines Spielers.
func (g *Game) missionDone(p *Player) bool {
	m := p.Mission
	if m == nil {
		return false
	}
	switch m.Kind {
	case "territories":
		return g.territoryCount(p.ID) >= m.Count
	case "strong":
		n := 0
		for _, t := range g.Territories {
			if t.Owner == p.ID && t.Armies >= m.MinArmies {
				n++
			}
		}
		return n >= m.Count
	case "continents":
		for _, c := range m.Continents {
			if !g.holdsContinent(p.ID, c) {
				return false
			}
		}
		return true
	case "destroy":
		t := g.Player(m.Target)
		return t != nil && t.Eliminated && t.EliminatedBy == p.ID
	case "places":
		for _, id := range m.Territories {
			if t := g.Territories[id]; t == nil || t.Owner != p.ID {
				return false
			}
		}
		return len(m.Territories) > 0
	}
	return false
}

// updateMissions: wer sein Ziel verloren hat (der Gegner fiel durch andere),
// bekommt ein Ersatzziel.
func (g *Game) updateMissions() {
	for _, p := range g.Active() {
		m := p.Mission
		if m == nil || m.Kind != "destroy" {
			continue
		}
		t := g.Player(m.Target)
		if t != nil && t.Eliminated && t.EliminatedBy != p.ID {
			repl := g.territoryMission()
			repl.Text = fmt.Sprintf("%s ist durch andere gefallen. Neues Ziel: %s", t.Name, repl.Text)
			p.Mission = &repl
		}
	}
}

// checkVictory liefert die Sieger oder nil, wenn die Partie weitergeht.
func (g *Game) checkVictory() []string {
	active := g.Active()
	if len(active) == 0 {
		return nil
	}
	// Weltherrschaft: ein Spieler oder ein Team ist übrig. Gilt in jeder Variante.
	if g.Variant.Teams {
		team := active[0].Team
		alone := true
		for _, p := range active {
			if p.Team != team {
				alone = false
			}
		}
		if alone {
			return g.teamMembers(team)
		}
	} else if len(active) == 1 {
		return []string{active[0].ID}
	}

	switch g.Variant.Mode {
	case ModeMission:
		g.updateMissions()
		var done []*Player
		for _, p := range active {
			if g.missionDone(p) {
				done = append(done, p)
			}
		}
		if len(done) == 0 {
			return nil
		}
		return g.best(done, func(p *Player) [2]int { return [2]int{g.territoryCount(p.ID), g.armyCount(p.ID)} })
	case ModeRounds:
		if g.Round < g.Variant.RoundLimit {
			return nil
		}
		if g.Variant.Teams {
			return g.bestTeam()
		}
		return g.best(active, func(p *Player) [2]int { return [2]int{g.Score(p.ID), g.armyCount(p.ID)} })
	}
	return nil
}

// best liefert alle Spieler mit dem höchsten Wert (erst Punktzahl, dann Armeen).
func (g *Game) best(list []*Player, value func(*Player) [2]int) []string {
	var top [2]int
	var ids []string
	for i, p := range list {
		v := value(p)
		switch {
		case i == 0 || v[0] > top[0] || (v[0] == top[0] && v[1] > top[1]):
			top, ids = v, []string{p.ID}
		case v == top:
			ids = append(ids, p.ID)
		}
	}
	return ids
}

func (g *Game) teamMembers(team int) []string {
	var ids []string
	for _, p := range g.Players {
		if p.Team == team {
			ids = append(ids, p.ID)
		}
	}
	return ids
}

// TeamScores summiert die Punktzahlen je Team.
func (g *Game) TeamScores() map[int]int {
	scores := map[int]int{}
	for _, p := range g.Players {
		if p.Team != 0 {
			scores[p.Team] += g.Score(p.ID)
		}
	}
	return scores
}

func (g *Game) bestTeam() []string {
	scores := g.TeamScores()
	armies := map[int]int{}
	for _, p := range g.Players {
		armies[p.Team] += g.armyCount(p.ID)
	}
	teams := make([]int, 0, len(scores))
	for t := range scores {
		teams = append(teams, t)
	}
	sort.Ints(teams)
	var top [2]int
	var winners []string
	for i, t := range teams {
		v := [2]int{scores[t], armies[t]}
		switch {
		case i == 0 || v[0] > top[0] || (v[0] == top[0] && v[1] > top[1]):
			top, winners = v, g.teamMembers(t)
		case v == top:
			winners = append(winners, g.teamMembers(t)...)
		}
	}
	return winners
}

// checkTeams prüft die Teamaufteilung beim Start.
func checkTeams(seats []Seat) error {
	used := map[int]bool{}
	for _, s := range seats {
		if s.Team < 1 || s.Team > MaxTeams {
			return fmt.Errorf("%s hat kein Team gewählt.", s.Name)
		}
		used[s.Team] = true
	}
	if len(used) < 2 {
		return errors.New("Für eine Teampartie braucht es mindestens 2 Teams.")
	}
	return nil
}
