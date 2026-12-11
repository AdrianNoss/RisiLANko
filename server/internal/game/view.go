package game

// PublicPlayer ist das, was alle über einen Spieler sehen.
type PublicPlayer struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Color       string `json:"color"`
	Cards       int    `json:"cards"`
	Territories int    `json:"territories"`
	Armies      int    `json:"armies"`
	Income      int    `json:"income"`
	Eliminated  bool   `json:"eliminated"`
	Submitted   bool   `json:"submitted"`
	// Punktzahl fürs Rundenlimit
	Score int `json:"score"`
	Team  int `json:"team,omitempty"`
	// Missionen werden erst nach Spielende aufgedeckt.
	Mission *Mission `json:"mission,omitempty"`
}

// Private ist nur für den Spieler selbst sichtbar.
type Private struct {
	PlayerID string   `json:"playerId"`
	Cards    []Card   `json:"cards"`
	Budget   int      `json:"budget"`
	Orders   *Orders  `json:"orders"`
	Mission  *Mission `json:"mission,omitempty"`
}

// View ist die Ansicht einer Partie für einen Spieler oder Zuschauer.
type View struct {
	Phase       Phase                     `json:"phase"`
	Round       int                       `json:"round"`
	MapID       string                    `json:"mapId"`
	Players     []PublicPlayer            `json:"players"`
	Territories map[string]TerritoryState `json:"territories"`
	Winner      string                    `json:"winner,omitempty"`
	Winners     []string                  `json:"winners,omitempty"`
	Variant     Variant                   `json:"variant"`
	// Für den Rückblick: Stand vor der Auflösung und ihre Schritte.
	Before map[string]TerritoryState `json:"before,omitempty"`
	Events []Event                   `json:"events,omitempty"`
	You    *Private                  `json:"you,omitempty"`
	// Laufender Kampf während der Auflösung
	Live *LiveBattle `json:"live,omitempty"`
	// Spielregeln, die der Client zur Vorschau braucht.
	Rules ClientRules `json:"rules"`
	// Verlauf aller Runden, nur nach Partieende (Auswertung).
	History []RoundStats `json:"history,omitempty"`
}

type ClientRules struct {
	SetShields     int `json:"setShields"`
	SetSwords      int `json:"setSwords"`
	SetCrowns      int `json:"setCrowns"`
	SetMixed       int `json:"setMixed"`
	TerritoryBonus int `json:"territoryBonus"`
	MaxSurges      int `json:"maxSurges"`
}

// ViewFor baut die Ansicht für playerID (leer = Zuschauer). Befehle anderer
// Spieler und fremde Karten bleiben verborgen.
func (g *Game) ViewFor(playerID string) View {
	v := View{
		Phase:       g.Phase,
		Round:       g.Round,
		MapID:       g.Map.ID,
		Territories: g.snapshot(),
		Winner:      g.Winner,
		Winners:     g.Winners,
		Variant:     g.Variant,
		Rules: ClientRules{
			SetShields: g.Rules.SetShields, SetSwords: g.Rules.SetSwords, SetCrowns: g.Rules.SetCrowns,
			SetMixed: g.Rules.SetMixed, TerritoryBonus: g.Rules.TerritoryBonus, MaxSurges: g.Rules.MaxSurges,
		},
	}
	if g.Phase == PhaseFinished {
		v.History = g.History
	}
	if g.Phase == PhaseResolving || g.Phase == PhaseReview || g.Phase == PhaseFinished {
		v.Before, v.Events, v.Live = g.Before, g.Events, g.Live
	}
	for _, p := range g.Players {
		pp := PublicPlayer{
			ID: p.ID, Name: p.Name, Color: p.Color, Cards: len(p.Cards),
			Territories: g.territoryCount(p.ID), Armies: g.armyCount(p.ID),
			Eliminated: p.Eliminated, Submitted: p.Submitted,
			Score: g.Score(p.ID), Team: p.Team,
		}
		if g.Phase == PhaseFinished {
			pp.Mission = p.Mission
		}
		if !p.Eliminated {
			pp.Income = g.Reinforcement(p.ID)
		}
		v.Players = append(v.Players, pp)
		if p.ID == playerID {
			cards := p.Cards
			if cards == nil {
				cards = []Card{}
			}
			v.You = &Private{PlayerID: p.ID, Cards: cards, Budget: p.Budget, Orders: p.Orders, Mission: p.Mission}
		}
	}
	return v
}
