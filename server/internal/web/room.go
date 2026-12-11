package web

import (
	"errors"
	"math/rand/v2"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

// Timing legt die Dauer der Phasen fest.
type Timing struct {
	Placement time.Duration
	Planning  time.Duration
	// Rückblick: Grundzeit plus Zeit je Kampf, höchstens ReviewMax.
	ReviewBase      time.Duration
	ReviewPerBattle time.Duration
	ReviewMax       time.Duration
}

func DefaultTiming() Timing {
	return Timing{
		Placement:       60 * time.Second,
		Planning:        60 * time.Second,
		ReviewBase:      5 * time.Second,
		ReviewPerBattle: 3 * time.Second,
		ReviewMax:       90 * time.Second,
	}
}

type gameMsg struct {
	T string     `json:"t"`
	V *game.View `json:"view"`
	// Ende der laufenden Phase in Unix-Millisekunden, 0 = kein Zeitlimit
	Deadline int64 `json:"deadline"`
}

// startGame beginnt eine Partie mit allen Spielern, die einen Platz haben.
func (s *Server) startGame(playerID string) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game != nil {
		return errors.New("Die Partie läuft schon.")
	}
	seats, mapID, err := s.lobby.StartCheck(playerID)
	if err != nil {
		return err
	}
	l, ok := s.maps[mapID]
	if !ok {
		return errors.New("Die gewählte Karte ist nicht geladen.")
	}
	gs := make([]game.Seat, len(seats))
	for i, seat := range seats {
		gs[i] = game.Seat{ID: seat.PlayerID, Name: seat.Name, Color: seat.Color}
	}
	g, err := game.New(l.Map, gs, game.DefaultRules(), rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64())))
	if err != nil {
		return err
	}
	s.game = g
	s.lobby.SetInGame(true)
	s.schedulePhaseLocked()
	s.log.Info("Partie gestartet", "karte", mapID, "spieler", len(seats))
	s.broadcastGameLocked()
	return nil
}

func (s *Server) submitOrders(playerID string, o *game.Orders) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return errors.New("Es läuft keine Partie.")
	}
	if o == nil {
		o = &game.Orders{}
	}
	if err := s.game.Submit(playerID, *o); err != nil {
		return err
	}
	s.checkAllSubmittedLocked()
	s.broadcastGameLocked()
	return nil
}

// backToLobby beendet eine entschiedene Partie (Gastgeber) oder bricht eine
// laufende ab (Admin, force=true).
func (s *Server) backToLobby(playerID string, force bool) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return errors.New("Es läuft keine Partie.")
	}
	if !force {
		if s.lobby.HostID() != playerID {
			return errors.New("Nur der Gastgeber führt zurück in die Lobby.")
		}
		if s.game.Phase != game.PhaseFinished {
			return errors.New("Die Partie ist noch nicht entschieden.")
		}
	}
	if s.timer != nil {
		s.timer.Stop()
	}
	s.game = nil
	s.phaseSeq++
	s.lobby.SetInGame(false)
	s.broadcastGameLocked()
	return nil
}

// checkAllSubmittedLocked beendet die Phase sofort, wenn alle verbundenen
// Spieler abgegeben haben.
func (s *Server) checkAllSubmittedLocked() {
	g := s.game
	if g == nil || (g.Phase != game.PhasePlacement && g.Phase != game.PhasePlanning) {
		return
	}
	anyConnected := false
	for _, p := range g.Active() {
		if s.lobby.Connected(p.ID) {
			anyConnected = true
		}
	}
	if anyConnected && g.AllSubmitted(s.lobby.Connected) {
		s.endPhaseLocked()
	}
}

func (s *Server) endPhaseLocked() {
	s.game.EndPhase()
	s.schedulePhaseLocked()
}

// schedulePhaseLocked stellt den Timer für die aktuelle Phase.
func (s *Server) schedulePhaseLocked() {
	if s.timer != nil {
		s.timer.Stop()
	}
	s.phaseSeq++
	g := s.game
	var d time.Duration
	switch g.Phase {
	case game.PhasePlacement:
		d = s.timing.Placement
	case game.PhasePlanning:
		d = s.timing.Planning
	case game.PhaseReview:
		battles := 0
		for _, e := range g.Events {
			if e.Kind == "battle" || e.Kind == "clash" {
				battles++
			}
		}
		d = min(s.timing.ReviewMax, s.timing.ReviewBase+time.Duration(battles)*s.timing.ReviewPerBattle)
	default:
		s.deadline = time.Time{}
		return
	}
	s.deadline = time.Now().Add(d)
	seq := s.phaseSeq
	s.timer = time.AfterFunc(d, func() {
		s.gameMu.Lock()
		defer s.gameMu.Unlock()
		if s.game == nil || seq != s.phaseSeq {
			return
		}
		s.endPhaseLocked()
		s.broadcastGameLocked()
	})
}

// broadcastGameLocked schickt jedem Client seine eigene Ansicht der Partie.
func (s *Server) broadcastGameLocked() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clients {
		s.sendLocked(c, s.gameMessageLocked(c.playerID))
	}
}

func (s *Server) gameMessageLocked(playerID string) []byte {
	if s.game == nil {
		return mustJSON(gameMsg{T: "game"})
	}
	v := s.game.ViewFor(playerID)
	var deadline int64
	if !s.deadline.IsZero() {
		deadline = s.deadline.UnixMilli()
	}
	return mustJSON(gameMsg{T: "game", V: &v, Deadline: deadline})
}

// sendGameTo schickt einem neu verbundenen Client den Spielstand.
func (s *Server) sendGameTo(c *client) {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return
	}
	s.sendTo(c, s.gameMessageLocked(c.playerID))
}

// playerConnectionChanged: Spielstand neu verschicken; wer geht, hält die Runde nicht auf.
func (s *Server) playerConnectionChanged() {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return
	}
	s.checkAllSubmittedLocked()
	s.broadcastGameLocked()
}
