package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

// Settings sind die Regelwerte, die das Admin-Panel ändern kann. Sie gelten
// bis zum Neustart des Servers; danach gelten wieder die Umgebungsvariablen.
type Settings struct {
	PlanSeconds      int `json:"planSeconds"`
	PlaceSeconds     int `json:"placeSeconds"`
	ReinforceSeconds int `json:"reinforceSeconds"`
	MoveSeconds      int `json:"moveSeconds"`
	AutoDiceSeconds  int `json:"autoDiceSeconds"`
	SmallBattle      int `json:"smallBattle"`
	ConfirmSeconds   int `json:"confirmSeconds"`
	// Durchkämpfen erlaubt (Knopf in der Kampfansicht)
	AllowBlitz bool `json:"allowBlitz"`
	// Freigegebene Spielvarianten
	AllowRounds  bool `json:"allowRounds"`
	AllowMission bool `json:"allowMission"`
	AllowTeams   bool `json:"allowTeams"`
	// KI-Gegner in der Lobby erlaubt
	AllowBots bool `json:"allowBots"`
	// Farbwürfel, gelten ab der nächsten Partie
	Dice *game.DiceRules `json:"dice,omitempty"`
}

func (s *Server) settingsLocked() Settings {
	allowed := s.allowed
	dice := s.diceRules
	return Settings{
		PlanSeconds:      int(s.timing.Planning / time.Second),
		PlaceSeconds:     int(s.timing.Placement / time.Second),
		ReinforceSeconds: int(s.timing.Reinforce / time.Second),
		MoveSeconds:      int(s.timing.Move / time.Second),
		AutoDiceSeconds:  int(s.timing.AutoDice / time.Second),
		SmallBattle:      s.timing.SmallBattle,
		ConfirmSeconds:   int(s.timing.Confirm / time.Second),
		AllowBlitz:       !s.timing.NoBlitz,
		AllowRounds:      allowed.Rounds,
		AllowMission:     allowed.Mission,
		AllowTeams:       allowed.Teams,
		AllowBots:        allowed.Bots,
		Dice:             &dice,
	}
}

func (v Settings) validate() error {
	check := func(name string, n, lo, hi int) error {
		if n < lo || n > hi {
			return fmt.Errorf("%s muss zwischen %d und %d liegen.", name, lo, hi)
		}
		return nil
	}
	for _, err := range []error{
		check("Die Planungszeit", v.PlanSeconds, 10, 600),
		check("Die Aufstellungszeit", v.PlaceSeconds, 10, 600),
		check("Die Verstärkungszeit", v.ReinforceSeconds, 10, 600),
		check("Die Bewegungszeit", v.MoveSeconds, 10, 600),
		check("Die Wartezeit fürs automatische Würfeln", v.AutoDiceSeconds, 0, 120),
		check("Die Grenze für kleine Kämpfe", v.SmallBattle, 0, 100),
		check("Die Wartezeit auf Bestätigungen", v.ConfirmSeconds, 0, 600),
	} {
		if err != nil {
			return err
		}
	}
	if v.Dice != nil {
		return v.Dice.Validate()
	}
	return nil
}

func (s *Server) handleAdminSettings(w http.ResponseWriter, r *http.Request) {
	var v Settings
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	dec.DisallowUnknownFields()
	err := dec.Decode(&v)
	if err == nil {
		err = v.validate()
	}
	if err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	s.mu.Lock()
	s.timing.Planning = time.Duration(v.PlanSeconds) * time.Second
	s.timing.Placement = time.Duration(v.PlaceSeconds) * time.Second
	s.timing.Reinforce = time.Duration(v.ReinforceSeconds) * time.Second
	s.timing.Move = time.Duration(v.MoveSeconds) * time.Second
	s.timing.AutoDice = time.Duration(v.AutoDiceSeconds) * time.Second
	s.timing.SmallBattle = v.SmallBattle
	s.timing.Confirm = time.Duration(v.ConfirmSeconds) * time.Second
	s.timing.NoBlitz = !v.AllowBlitz
	if v.Dice != nil {
		s.diceRules = *v.Dice
	}
	s.allowed = lobby.Allowed{Rounds: v.AllowRounds, Mission: v.AllowMission, Teams: v.AllowTeams, Bots: v.AllowBots}
	saved := s.settingsLocked()
	timing, dice, allowed := s.timing, s.diceRules, s.allowed
	rooms := make([]*Room, 0, len(s.rooms))
	for _, r := range s.rooms {
		rooms = append(rooms, r)
	}
	s.mu.Unlock()
	// Gilt für alle Sessions, laufende eingeschlossen.
	for _, r := range rooms {
		r.applySettings(timing, dice, allowed)
	}
	s.log.Info("Regelwerte geändert", "planung", v.PlanSeconds, "aufstellung", v.PlaceSeconds, "verstaerkung", v.ReinforceSeconds, "bewegung", v.MoveSeconds, "autoWuerfeln", v.AutoDiceSeconds, "kleineKaempfe", v.SmallBattle, "bestaetigen", v.ConfirmSeconds, "durchkaempfen", v.AllowBlitz, "ki", v.AllowBots)
	writeJSON(w, saved)
}

func (r *Room) applySettings(timing Timing, dice game.DiceRules, allowed lobby.Allowed) {
	r.gameMu.Lock()
	r.timing = timing
	r.diceRules = dice
	r.lobby.SetAllowed(allowed)
	r.gameMu.Unlock()
	r.broadcastLobby()
}
