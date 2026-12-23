package game

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// Spielstand: Eine Partie lässt sich als JSON festhalten und später, auch
// nach einem Neustart des Servers, fortsetzen. Gespeichert wird alles, was
// die Regeln brauchen: Gebiete, Hände, Stapel, Missionen, Pakte, Verlauf und
// die einzelnen Armeen, die gerade auf dem Weg zum Rambo sind. Die Karte
// selbst steht nicht im Stand, nur ihre id; beim Laden muss sie noch passen.

// SaveVersion ist die Version des Formats. Ältere Stände bleiben lesbar,
// solange nur Felder dazukommen.
const SaveVersion = 1

// SavedPlayer ist ein Spieler im Spielstand.
type SavedPlayer struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Color        string   `json:"color"`
	Cards        []Card   `json:"cards"`
	Eliminated   bool     `json:"eliminated,omitempty"`
	EliminatedBy string   `json:"eliminatedBy,omitempty"`
	Team         int      `json:"team,omitempty"`
	Mission      *Mission `json:"mission,omitempty"`
	Bot          BotLevel `json:"bot,omitempty"`
	Budget       int      `json:"budget"`
	Banked       int      `json:"banked,omitempty"`
	// Nur in Ständen bis 0.4.0: Gebiete, deren Gebietsbonus noch aussteht.
	BankedBonus []string `json:"bankedBonus,omitempty"`
	Orders      *Orders  `json:"orders,omitempty"`
	Submitted   bool     `json:"submitted,omitempty"`
}

// SavedLone ist eine einzelne Armee, die gerade allein ein Gebiet hält.
type SavedLone struct {
	Territory string `json:"territory"`
	Player    string `json:"player"`
	Round     int    `json:"round"`
	Kills     int    `json:"kills"`
	Rambo     int    `json:"rambo"`
}

// Saved ist der vollständige Stand einer Partie.
type Saved struct {
	Version     int                       `json:"version"`
	MapID       string                    `json:"mapId"`
	Rules       Rules                     `json:"rules"`
	Dice        DiceRules                 `json:"dice"`
	Variant     Variant                   `json:"variant"`
	Phase       Phase                     `json:"phase"`
	Round       int                       `json:"round"`
	Players     []SavedPlayer             `json:"players"`
	Territories map[string]TerritoryState `json:"territories"`
	Winner      string                    `json:"winner,omitempty"`
	Winners     []string                  `json:"winners,omitempty"`
	Before      map[string]TerritoryState `json:"before,omitempty"`
	Events      []Event                   `json:"events,omitempty"`
	History     []RoundStats              `json:"history,omitempty"`
	Pacts       []Pact                    `json:"pacts,omitempty"`
	Offers      []PactOffer               `json:"offers,omitempty"`
	Breaches    []Breach                  `json:"breaches,omitempty"`
	Rambos      []Rambo                   `json:"rambos,omitempty"`
	Lone        []SavedLone               `json:"lone,omitempty"`
	Deck        []Card                    `json:"deck"`
	Discard     []Card                    `json:"discard,omitempty"`
}

// Resumable meldet, ob die Partie in einer Phase steht, an der sie
// fortgesetzt werden kann: in einer Befehlsphase. Während der Kämpfe und im
// Rückblick nicht, und eine entschiedene Partie braucht keinen Stand mehr.
func (g *Game) Resumable() bool {
	switch g.Phase {
	case PhasePlacement, PhaseReinforce, PhasePlanning, PhaseMove:
		return true
	}
	return false
}

// Save hält den Stand fest. Die Ergebnisse teilen keinen Speicher mit der
// Partie, sie dürfen also weiterlaufen.
func (g *Game) Save() Saved {
	s := Saved{
		Version: SaveVersion, MapID: g.Map.ID, Rules: g.Rules, Dice: g.Rules.Dice, Variant: g.Variant,
		Phase: g.Phase, Round: g.Round, Territories: map[string]TerritoryState{},
		Winner: g.Winner, Winners: slices.Clone(g.Winners),
		Events: slices.Clone(g.Events), History: slices.Clone(g.History),
		Pacts: slices.Clone(g.Pacts), Offers: slices.Clone(g.Offers), Breaches: slices.Clone(g.Breaches),
		Rambos: slices.Clone(g.Rambos), Deck: slices.Clone(g.deck), Discard: slices.Clone(g.discard),
	}
	for id, t := range g.Territories {
		s.Territories[id] = *t
	}
	if g.Before != nil {
		s.Before = map[string]TerritoryState{}
		for id, t := range g.Before {
			s.Before[id] = t
		}
	}
	for _, p := range g.Players {
		sp := SavedPlayer{
			ID: p.ID, Name: p.Name, Color: p.Color, Cards: slices.Clone(p.Cards), Eliminated: p.Eliminated,
			EliminatedBy: p.EliminatedBy, Team: p.Team, Bot: p.Bot, Budget: p.Budget, Banked: p.Banked,
			Submitted: p.Submitted,
		}
		if p.Mission != nil {
			m := *p.Mission
			sp.Mission = &m
		}
		if p.Orders != nil {
			o := *p.Orders
			sp.Orders = &o
		}
		s.Players = append(s.Players, sp)
	}
	for id, l := range g.lone {
		s.Lone = append(s.Lone, SavedLone{Territory: id, Player: l.player, Round: l.round, Kills: l.kills, Rambo: l.idx})
	}
	slices.SortFunc(s.Lone, func(a, b SavedLone) int {
		if a.Territory < b.Territory {
			return -1
		}
		if a.Territory > b.Territory {
			return 1
		}
		return 0
	})
	return s
}

// Restore baut eine Partie aus einem Stand wieder auf. Die Karte muss noch
// dieselben Gebiete haben wie beim Speichern.
func Restore(m *gamemap.Map, s Saved, rng *rand.Rand) (*Game, error) {
	if s.Version < 1 || s.Version > SaveVersion {
		return nil, fmt.Errorf("Der Spielstand hat ein unbekanntes Format (Version %d).", s.Version)
	}
	if m.ID != s.MapID {
		return nil, errors.New("Der Spielstand gehört zu einer anderen Karte.")
	}
	switch s.Phase {
	case PhasePlacement, PhaseReinforce, PhasePlanning, PhaseMove:
	default:
		return nil, errors.New("Dieser Spielstand lässt sich nicht fortsetzen.")
	}
	if len(s.Players) < 2 {
		return nil, errors.New("Im Spielstand fehlen die Spieler.")
	}
	if len(s.Territories) != len(m.Territories) {
		return nil, errors.New("Die Karte hat sich seit dem Speichern geändert.")
	}
	g := &Game{
		Map: m, Rules: s.Rules, Variant: s.Variant.Normalize(), Phase: s.Phase, Round: s.Round,
		Territories: map[string]*TerritoryState{}, Winner: s.Winner, Winners: s.Winners,
		Before: s.Before, Events: s.Events, History: s.History,
		Pacts: s.Pacts, Offers: s.Offers, Breaches: s.Breaches, Rambos: s.Rambos,
		adj: map[string]map[string]bool{}, continent: map[string][]string{},
		deck: s.Deck, discard: s.Discard, rng: rng,
	}
	g.Rules.Dice = s.Dice
	if g.Rules.Dice == (DiceRules{}) {
		g.Rules.Dice = DefaultDice()
	}
	ids := map[string]bool{}
	for _, p := range s.Players {
		if p.ID == "" || ids[p.ID] {
			return nil, errors.New("Der Spielstand ist beschädigt.")
		}
		ids[p.ID] = true
		g.Players = append(g.Players, &Player{
			ID: p.ID, Name: p.Name, Color: p.Color, Cards: p.Cards, Eliminated: p.Eliminated,
			EliminatedBy: p.EliminatedBy, Team: p.Team, Mission: p.Mission, Bot: p.Bot, Budget: p.Budget,
			Banked: p.Banked + len(p.BankedBonus)*g.Rules.TerritoryBonus, Orders: p.Orders, Submitted: p.Submitted,
		})
	}
	for _, t := range m.Territories {
		st, ok := s.Territories[t.ID]
		if !ok {
			return nil, errors.New("Die Karte hat sich seit dem Speichern geändert.")
		}
		if !ids[st.Owner] {
			return nil, errors.New("Der Spielstand ist beschädigt.")
		}
		g.Territories[t.ID] = &TerritoryState{Owner: st.Owner, Armies: st.Armies}
		g.adj[t.ID] = map[string]bool{}
		g.continent[t.Continent] = append(g.continent[t.Continent], t.ID)
	}
	for _, l := range m.Links {
		g.adj[l.A][l.B] = true
		g.adj[l.B][l.A] = true
	}
	if len(s.Lone) > 0 {
		g.lone = map[string]*loneArmy{}
		for _, l := range s.Lone {
			if l.Rambo >= len(g.Rambos) {
				l.Rambo = -1
			}
			g.lone[l.Territory] = &loneArmy{player: l.Player, territory: l.Territory, round: l.Round, kills: l.Kills, idx: l.Rambo}
		}
	}
	return g, nil
}
