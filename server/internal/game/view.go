package game

// PublicPlayer ist das, was alle über einen Spieler sehen.
type PublicPlayer struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Color       string `json:"color"`
	Cards       int    `json:"cards"`
	Territories int    `json:"territories"`
	Armies      int    `json:"armies"`
	// Nebel des Krieges: die Gesamtzahl der Armeen ist verborgen.
	ArmiesHidden bool `json:"armiesHidden,omitempty"`
	Income       int  `json:"income"`
	// Anteil am Kontinentbonus je Kontinent, in Income enthalten
	ContinentBonus map[string]int `json:"continentBonus,omitempty"`
	Eliminated     bool           `json:"eliminated"`
	Submitted      bool           `json:"submitted"`
	// Punktzahl fürs Rundenlimit
	Score int `json:"score"`
	Team  int `json:"team,omitempty"`
	// Stufe, wenn der Spieler ein KI-Gegner ist
	Bot BotLevel `json:"bot,omitempty"`
	// So oft hat der Spieler einen Pakt gebrochen.
	Breaches int `json:"breaches,omitempty"`
	// Missionen werden erst nach Spielende aufgedeckt.
	Mission *Mission `json:"mission,omitempty"`
}

// Private ist nur für den Spieler selbst sichtbar.
type Private struct {
	PlayerID string `json:"playerId"`
	Cards    []Card `json:"cards"`
	Budget   int    `json:"budget"`
	// Schon eingetauscht, kommt in der nächsten Verstärkung (inkl. Gebietsbonus)
	Banked  int      `json:"banked,omitempty"`
	Orders  *Orders  `json:"orders"`
	Mission *Mission `json:"mission,omitempty"`
	// Offene Pakt-Angebote von und an den Spieler
	Offers []PactOffer `json:"offers"`
}

// View ist die Ansicht einer Partie für einen Spieler oder Zuschauer.
type View struct {
	Phase       Phase                    `json:"phase"`
	Round       int                      `json:"round"`
	MapID       string                   `json:"mapId"`
	Players     []PublicPlayer           `json:"players"`
	Territories map[string]TerritoryView `json:"territories"`
	Winner      string                   `json:"winner,omitempty"`
	Winners     []string                 `json:"winners,omitempty"`
	Variant     Variant                  `json:"variant"`
	// Für den Rückblick: Stand vor der Auflösung und ihre Schritte.
	Before map[string]TerritoryView `json:"before,omitempty"`
	Events []Event                  `json:"events,omitempty"`
	You    *Private                 `json:"you,omitempty"`
	// Laufender Kampf während der Auflösung
	Live *LiveBattle `json:"live,omitempty"`
	// Spielregeln, die der Client zur Vorschau braucht.
	Rules ClientRules `json:"rules"`
	// Verlauf aller Runden, nur nach Partieende (Auswertung).
	History []RoundStats `json:"history,omitempty"`
	// Bündnisse: alle geschlossenen Pakte (laufend und kommend) und alle Brüche.
	Pacts    []Pact   `json:"pacts"`
	Breaches []Breach `json:"breaches"`
	// Rambos der Partie, nur nach Partieende
	Rambos []Rambo `json:"rambos,omitempty"`
}

type ClientRules struct {
	SetSoldiers    int `json:"setSoldiers"`
	SetRiders      int `json:"setRiders"`
	SetCannons     int `json:"setCannons"`
	SetMixed       int `json:"setMixed"`
	TerritoryBonus int `json:"territoryBonus"`
	MaxSurges      int `json:"maxSurges"`
	ReinforceCap   int `json:"reinforceCap"`
	// Mindestnachschub, für die Nachschub-Übersicht zu Rundenbeginn
	MinReinforcement int  `json:"minReinforcement"`
	ForcedTradeAt    int  `json:"forcedTradeAt"`
	NoPacts          bool `json:"noPacts,omitempty"`
	SecretPacts      bool `json:"secretPacts,omitempty"`
	// Seiten je Auge je Würfelfarbe, damit der Client die Würfel beschriften kann
	DiceFaces [DiceColors][6]int `json:"diceFaces"`
}

// ViewFor baut die Ansicht für playerID (leer = Zuschauer). Befehle anderer
// Spieler und fremde Karten bleiben verborgen.
func (g *Game) ViewFor(playerID string) View {
	v := View{
		Phase:   g.Phase,
		Round:   g.Round,
		MapID:   g.Map.ID,
		Winner:  g.Winner,
		Winners: g.Winners,
		Variant: g.Variant,
		Rules: ClientRules{
			SetSoldiers: g.Rules.SetSoldiers, SetRiders: g.Rules.SetRiders, SetCannons: g.Rules.SetCannons,
			SetMixed: g.Rules.SetMixed, TerritoryBonus: g.Rules.TerritoryBonus, MaxSurges: g.Rules.MaxSurges, ReinforceCap: g.Rules.ReinforceCap, MinReinforcement: g.Rules.MinReinforcement,
			ForcedTradeAt: g.Rules.ForcedTradeAt, NoPacts: g.Rules.NoPacts, SecretPacts: g.Rules.SecretPacts,
			DiceFaces: g.Rules.Dice.Faces,
		},
	}
	if g.Phase == PhaseFinished {
		v.History = g.History
		v.Rambos = g.Rambos
	}
	v.Pacts = g.visiblePacts(playerID)
	v.Breaches = append([]Breach{}, g.Breaches...)
	if g.Phase == PhaseResolving || g.Phase == PhaseReview || g.Phase == PhaseMove || g.Phase == PhaseFinished {
		v.Events, v.Live = g.Events, g.Live
	}
	vis := g.Visible(playerID)
	v.Territories = boardView(g.snapshot(), vis)
	if g.Phase == PhaseResolving || g.Phase == PhaseReview || g.Phase == PhaseMove || g.Phase == PhaseFinished {
		v.Before = boardView(g.Before, vis)
	}
	if vis != nil {
		v.Events = fogEvents(v.Events, vis)
	}
	for _, p := range g.Players {
		pp := PublicPlayer{
			ID: p.ID, Name: p.Name, Color: p.Color, Cards: len(p.Cards),
			Territories: g.territoryCount(p.ID), Armies: g.armyCount(p.ID),
			Eliminated: p.Eliminated, Submitted: p.Submitted,
			Score: g.Score(p.ID), Team: p.Team, Breaches: g.breachCount(p.ID), Bot: p.Bot,
		}
		if g.Phase == PhaseFinished {
			pp.Mission = p.Mission
		}
		if vis != nil && !g.allied(playerID, p.ID) {
			pp.Armies, pp.ArmiesHidden = 0, true
		}
		if !p.Eliminated {
			pp.Income = g.Reinforcement(p.ID)
			pp.ContinentBonus = map[string]int{}
			for _, c := range g.Map.Continents {
				if n := g.continentShare(p.ID, c); n > 0 {
					pp.ContinentBonus[c.ID] = n
				}
			}
		}
		v.Players = append(v.Players, pp)
		if p.ID == playerID {
			cards := p.Cards
			if cards == nil {
				cards = []Card{}
			}
			offers := []PactOffer{}
			for _, o := range g.Offers {
				if o.From == p.ID || o.To == p.ID {
					offers = append(offers, o)
				}
			}
			v.You = &Private{PlayerID: p.ID, Cards: cards, Budget: p.Budget, Banked: p.Banked, Orders: p.Orders, Mission: p.Mission, Offers: offers}
		}
	}
	return v
}
