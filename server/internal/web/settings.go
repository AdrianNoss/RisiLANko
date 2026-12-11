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
	PlanSeconds     int `json:"planSeconds"`
	PlaceSeconds    int `json:"placeSeconds"`
	AutoDiceSeconds int `json:"autoDiceSeconds"`
	SmallBattle     int `json:"smallBattle"`
	// Freigegebene Spielvarianten
	AllowRounds  bool `json:"allowRounds"`
	AllowMission bool `json:"allowMission"`
	AllowTeams   bool `json:"allowTeams"`
	// Farbwürfel, gelten ab der nächsten Partie
	Dice *game.DiceRules `json:"dice,omitempty"`
}

func (s *Server) settingsLocked() Settings {
	allowed := s.lobby.AllowedVariants()
	dice := s.diceRules
	return Settings{
		PlanSeconds:     int(s.timing.Planning / time.Second),
		PlaceSeconds:    int(s.timing.Placement / time.Second),
		AutoDiceSeconds: int(s.timing.AutoDice / time.Second),
		SmallBattle:     s.timing.SmallBattle,
		AllowRounds:     allowed.Rounds,
		AllowMission:    allowed.Mission,
		AllowTeams:      allowed.Teams,
		Dice:            &dice,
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
		check("Die Wartezeit fürs automatische Würfeln", v.AutoDiceSeconds, 0, 120),
		check("Die Grenze für kleine Kämpfe", v.SmallBattle, 0, 100),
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
	s.gameMu.Lock()
	s.timing.Planning = time.Duration(v.PlanSeconds) * time.Second
	s.timing.Placement = time.Duration(v.PlaceSeconds) * time.Second
	s.timing.AutoDice = time.Duration(v.AutoDiceSeconds) * time.Second
	s.timing.SmallBattle = v.SmallBattle
	if v.Dice != nil {
		s.diceRules = *v.Dice
	}
	s.lobby.SetAllowed(lobby.Allowed{Rounds: v.AllowRounds, Mission: v.AllowMission, Teams: v.AllowTeams})
	saved := s.settingsLocked()
	s.gameMu.Unlock()
	s.log.Info("Regelwerte geändert", "planung", v.PlanSeconds, "aufstellung", v.PlaceSeconds, "autoWuerfeln", v.AutoDiceSeconds, "kleineKaempfe", v.SmallBattle)
	s.broadcastLobby()
	writeJSON(w, saved)
}
