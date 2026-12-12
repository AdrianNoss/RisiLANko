// Package game enthält die Spielregeln von RisiLANko: Aufbau, Planung im
// Gleichzug und die Auflösung einer Runde. Das Paket kennt weder Netzwerk
// noch Zeit; der Server ruft es auf und verschickt die Ansichten.
package game

// Phase einer Partie.
type Phase string

const (
	// PhasePlacement: Startarmeen werden gleichzeitig verteilt.
	PhasePlacement Phase = "placement"
	// PhaseReinforce: zu Beginn jeder Runde setzen alle gleichzeitig ihren
	// Nachschub und tauschen Karten ein.
	PhaseReinforce Phase = "reinforce"
	// PhasePlanning: alle planen gleichzeitig und verdeckt ihre Angriffe.
	PhasePlanning Phase = "planning"
	// PhaseResolving: die Runde wird Kampf für Kampf aufgelöst, alle schauen zu.
	PhaseResolving Phase = "resolving"
	// PhaseReview: die aufgelöste Runde wird allen gezeigt.
	PhaseReview Phase = "review"
	// PhaseMove: nach allen Kämpfen verschiebt jeder einmal Truppen, dann
	// endet die Runde.
	PhaseMove Phase = "move"
	// PhaseFinished: die Partie ist entschieden.
	PhaseFinished Phase = "finished"
)

// Symbol einer Nachschubkarte, wie bei Risiko: Soldat, Reiter, Kanone und Joker.
type Symbol string

const (
	Soldier Symbol = "soldat"
	Rider   Symbol = "reiter"
	Cannon  Symbol = "kanone"
	// Joker zeigt alle drei Einheiten, steht für jede und hat kein Gebiet.
	Joker Symbol = "joker"
)

// JokersPerDeck ist die Zahl der Joker im Stapel, wie bei Risiko.
const JokersPerDeck = 2

// Card ist eine Nachschubkarte. Territory ist beim Joker leer.
type Card struct {
	ID        int    `json:"id"`
	Territory string `json:"territory"`
	Symbol    Symbol `json:"symbol"`
}

// TerritoryState ist Besitzer und Armeezahl eines Gebiets.
type TerritoryState struct {
	Owner  string `json:"owner"`
	Armies int    `json:"armies"`
}

// Rules sind die einstellbaren Regelwerte. Später setzt sie das Admin-Panel.
type Rules struct {
	// Startarmeen je Spielerzahl (Index = Spielerzahl).
	StartArmies [11]int
	// Armeen für einen Satz aus drei Karten: drei Soldaten, drei Reiter,
	// drei Kanonen oder je eine von jeder Sorte. Ein Joker ersetzt jede Karte.
	SetSoldiers, SetRiders, SetCannons, SetMixed int
	// Zusatzarmeen auf einem gehaltenen Gebiet, das eine eingetauschte Karte zeigt.
	TerritoryBonus int
	// Ab so vielen Karten wird zu Beginn der Planung ein Satz eingetauscht.
	ForcedTradeAt int
	// Höchstzahl geplanter Vorstöße pro Spieler und Runde.
	MaxSurges int
	// Mindestnachschub pro Runde.
	MinReinforcement int
	// Höchstens so viele Armeen pro Gebiet in der Verstärkungsphase; reichen
	// die eigenen Gebiete dafür nicht, entsprechend mehr. 0 = ohne Grenze.
	ReinforceCap int
	// Farbwürfel für alle Kämpfe.
	Dice DiceRules
}

// DefaultRules sind die Startwerte aus dem Spielkonzept v0.1.
func DefaultRules() Rules {
	return Rules{
		StartArmies:      [11]int{0, 0, 40, 40, 30, 30, 25, 20, 20, 18, 18},
		SetSoldiers:      4,
		SetRiders:        6,
		SetCannons:       8,
		SetMixed:         10,
		TerritoryBonus:   2,
		ForcedTradeAt:    5,
		MaxSurges:        2,
		MinReinforcement: 3,
		ReinforceCap:     5,
		Dice:             DefaultDice(),
	}
}

// Seat ist ein Spieler beim Start der Partie, in Sitzreihenfolge.
type Seat struct {
	ID    string
	Name  string
	Color string
	// Team 1 bis 5 in Teampartien, sonst 0.
	Team int
	// Stufe des KI-Gegners, leer = Mensch.
	Bot BotLevel
}

// Player ist ein Spieler in der laufenden Partie.
type Player struct {
	ID         string
	Name       string
	Color      string
	Cards      []Card
	Eliminated bool
	// Wer das letzte Gebiet genommen hat.
	EliminatedBy string
	Team         int
	Mission      *Mission
	// Stufe des KI-Gegners, leer = Mensch.
	Bot BotLevel
	// Armeen, die der Spieler in dieser Phase noch setzen darf (ohne Kartentausch).
	Budget    int
	Orders    *Orders
	Submitted bool
}

// Attack ist ein Angriffsbefehl. Armeen darin verteidigen ihr Startgebiet nicht mehr.
type Attack struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Armies int    `json:"armies"`
}

// Surge ist ein Vorstoß: ein Folgeangriff aus einem Gebiet, das man in dieser
// Runde erst erobern will. Andere Spieler sehen ihn erst, wenn er läuft.
type Surge struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Armies int    `json:"armies"`
}

// Move ist der eine Verschiebebefehl pro Runde, abgegeben in der Bewegungsphase.
type Move struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Armies int    `json:"armies"`
}

// Orders sind alle Befehle eines Spielers für eine Phase.
type Orders struct {
	Trades    [][3]int       `json:"trades,omitempty"`
	Reinforce map[string]int `json:"reinforce,omitempty"`
	Attacks   []Attack       `json:"attacks,omitempty"`
	Surges    []Surge        `json:"surges,omitempty"`
	Move      *Move          `json:"move,omitempty"`
}
