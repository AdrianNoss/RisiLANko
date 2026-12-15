// Package game enthält die Spielregeln von RisiLANko: Aufbau, Planung im
// Gleichzug und die Auflösung einer Runde. Das Paket kennt weder Netzwerk
// noch Zeit; der Server ruft es auf und verschickt die Ansichten.
package game

import (
	"errors"
	"fmt"
)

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

// Rules sind die einstellbaren Regelwerte. Das Admin-Panel setzt sie, sie
// gelten ab der nächsten Partie.
type Rules struct {
	// Startarmeen je Spielerzahl (Index = Spielerzahl).
	StartArmies [11]int `json:"startArmies"`
	// Armeen für einen Satz aus drei Karten: drei Soldaten, drei Reiter,
	// drei Kanonen oder je eine von jeder Sorte. Ein Joker ersetzt jede Karte.
	SetSoldiers int `json:"setSoldiers"`
	SetRiders   int `json:"setRiders"`
	SetCannons  int `json:"setCannons"`
	SetMixed    int `json:"setMixed"`
	// Zusatzarmeen auf einem gehaltenen Gebiet, das eine eingetauschte Karte zeigt.
	TerritoryBonus int `json:"territoryBonus"`
	// Ab so vielen Karten wird zu Beginn der Planung ein Satz eingetauscht.
	ForcedTradeAt int `json:"forcedTradeAt"`
	// Höchstzahl geplanter Vorstöße pro Spieler und Runde.
	MaxSurges int `json:"maxSurges"`
	// Mindestnachschub pro Runde.
	MinReinforcement int `json:"minReinforcement"`
	// Höchstens so viele Armeen pro Gebiet in der Verstärkungsphase; reichen
	// die eigenen Gebiete dafür nicht, entsprechend mehr. 0 = ohne Grenze.
	ReinforceCap int `json:"reinforceCap"`
	// Bündnisse zwischen Feldherren abgeschaltet
	NoPacts bool `json:"noPacts"`
	// Geheime Bündnisse: Einen Pakt sehen nur die beiden Partner. Die anderen
	// erfahren erst davon, wenn er gebrochen wird (Verrat), spätestens zum
	// Partieende.
	SecretPacts bool `json:"secretPacts"`
	// Geheime Missionen: erlaubte Arten und Zielgrößen
	Missions MissionRules `json:"missions"`
	// Farbwürfel für alle Kämpfe (im Admin-Panel eigener Block).
	Dice DiceRules `json:"-"`
}

// MissionRules legen fest, welche geheimen Ziele verteilt werden und wie
// groß sie sind. Die Aufschläge sind Prozent der Gebiete zusätzlich zum
// fairen Anteil (1/Spielerzahl).
type MissionRules struct {
	Territories bool `json:"territories"`
	Strong      bool `json:"strong"`
	Continents  bool `json:"continents"`
	Destroy     bool `json:"destroy"`
	// NoMap schaltet die Missionen ab, die eine Karte selbst mitbringt
	// ("Halte Hamburg, Bremen, ... gleichzeitig"). Verneint, damit ältere
	// Einstellungsdateien sie eingeschaltet lassen.
	NoMap bool `json:"noMap"`
	// Aufschlag für "Halte mindestens n Gebiete"
	TerritoryExtra int `json:"territoryExtra"`
	// Aufschlag für "n Gebiete mit je mindestens StrongArmies Armeen"
	StrongExtra  int `json:"strongExtra"`
	StrongArmies int `json:"strongArmies"`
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
		Missions:         MissionRules{Territories: true, Strong: true, Continents: true, Destroy: true, TerritoryExtra: 20, StrongExtra: 10, StrongArmies: 3},
		Dice:             DefaultDice(),
	}
}

// Validate prüft die Regelwerte (ohne Würfel) auf sinnvolle Grenzen.
func (r Rules) Validate() error {
	check := func(name string, n, lo, hi int) error {
		if n < lo || n > hi {
			return fmt.Errorf("%s muss zwischen %d und %d liegen.", name, lo, hi)
		}
		return nil
	}
	checks := []error{
		check("Der Satz aus drei Soldaten", r.SetSoldiers, 1, 100),
		check("Der Satz aus drei Reitern", r.SetRiders, 1, 100),
		check("Der Satz aus drei Kanonen", r.SetCannons, 1, 100),
		check("Der gemischte Satz", r.SetMixed, 1, 100),
		check("Der Gebietsbonus", r.TerritoryBonus, 0, 20),
		check("Der Zwangstausch", r.ForcedTradeAt, 3, 10),
		check("Die Zahl der Vorstöße", r.MaxSurges, 0, 10),
		check("Der Mindestnachschub", r.MinReinforcement, 1, 50),
		check("Die Verstärkungsgrenze", r.ReinforceCap, 0, 100),
		check("Der Aufschlag für Gebietsmissionen", r.Missions.TerritoryExtra, 0, 80),
		check("Der Aufschlag für starke Gebiete", r.Missions.StrongExtra, 0, 80),
		check("Die Mindestarmeen für starke Gebiete", r.Missions.StrongArmies, 2, 20),
	}
	for n := 2; n < len(r.StartArmies); n++ {
		checks = append(checks, check(fmt.Sprintf("Die Startarmeen bei %d Spielern", n), r.StartArmies[n], 1, 200))
	}
	for _, err := range checks {
		if err != nil {
			return err
		}
	}
	m := r.Missions
	if !m.Territories && !m.Strong && !m.Continents && !m.Destroy && m.NoMap {
		return errors.New("Mindestens eine Missionsart muss erlaubt sein.")
	}
	return nil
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
	Budget int
	// Außerhalb der Verstärkung eingetauschte Armeen; sie kommen erst in der
	// nächsten Verstärkungsphase zum Nachschub.
	Banked int
	// Gebiete für den Gebietsbonus dieser Tauschs (je Satz eins).
	BankedBonus []string
	Orders      *Orders
	Submitted   bool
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
