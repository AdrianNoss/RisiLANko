package web

import (
	"errors"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

// liveRoller wartet vor jedem Wurf auf den Würfeln-Knopf von Angreifer und
// Verteidiger. Wer nicht verbunden ist, würfelt automatisch; nach der
// Wartezeit würfeln alle automatisch. Wird mit gehaltenem gameMu aufgerufen
// und gibt die Sperre nur während des Wartens frei.
type liveRoller struct {
	s *Room
	g *game.Game
}

func (r *liveRoller) Next(b *game.LiveBattle) game.Decision {
	s := r.s
	if s.game != r.g {
		return game.DecideRoll
	}
	t := s.timing
	small := t.SmallBattle > 0 && b.Armies < t.SmallBattle && b.Defenders < t.SmallBattle
	needA := !b.Blitz && !small && b.Attacker != "" && s.lobby.Connected(b.Attacker)
	needD := !b.Blitz && !small && b.Defender != "" && s.lobby.Connected(b.Defender)

	if !needA && !needD {
		// Automatischer Wurf: kurz zeigen, dann würfeln.
		b.Waiting, b.Deadline = false, 0
		s.broadcastGameLocked()
		s.sleepUnlocked(t.RollPace)
		return game.DecideRoll
	}

	b.AttackerReady, b.DefenderReady = !needA, !needD
	b.Waiting = true
	b.Deadline = 0
	var timeout <-chan time.Time
	if t.AutoDice > 0 {
		timer := time.NewTimer(t.AutoDice)
		defer timer.Stop()
		timeout = timer.C
		b.Deadline = time.Now().Add(t.AutoDice).UnixMilli()
	}
	s.retreatRequested = false
	select {
	case <-s.diceSignal:
	default:
	}
	s.broadcastGameLocked()

	for {
		timedOut := false
		s.gameMu.Unlock()
		select {
		case <-s.diceSignal:
		case <-timeout:
			timedOut = true
		}
		s.gameMu.Lock()
		if s.game != r.g {
			return game.DecideRoll
		}
		if s.retreatRequested {
			s.retreatRequested = false
			b.Waiting, b.Deadline = false, 0
			return game.DecideRetreat
		}
		// Wer inzwischen getrennt ist, hält den Kampf nicht auf.
		if !s.lobby.Connected(b.Attacker) {
			b.AttackerReady = true
		}
		if !s.lobby.Connected(b.Defender) {
			b.DefenderReady = true
		}
		if timedOut || b.Blitz || (b.AttackerReady && b.DefenderReady) {
			b.Waiting, b.Deadline = false, 0
			return game.DecideRoll
		}
		s.broadcastGameLocked()
	}
}

func (s *Room) sleepUnlocked(d time.Duration) {
	if d <= 0 {
		return
	}
	s.gameMu.Unlock()
	time.Sleep(d)
	s.gameMu.Lock()
}

func (s *Room) signalDice() {
	select {
	case s.diceSignal <- struct{}{}:
	default:
	}
}

// dice verarbeitet die Knöpfe der Kampfansicht: roll (Würfeln), retreat
// (Rückzug, nur Angreifer) und blitz (Durchkämpfen, nur Angreifer).
func (s *Room) dice(playerID, action string) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil || s.game.Live == nil || !s.game.Live.Waiting {
		return errors.New("Gerade ist kein Wurf offen.")
	}
	b := s.game.Live
	isA, isD := b.Attacker == playerID, b.Defender == playerID
	if !isA && !isD {
		return errors.New("Du kämpfst gerade nicht.")
	}
	switch action {
	case "roll":
		if isA {
			b.AttackerReady = true
		}
		if isD {
			b.DefenderReady = true
		}
	case "retreat":
		if !isA || !b.CanRetreat {
			return errors.New("Rückzug ist hier nicht möglich.")
		}
		s.retreatRequested = true
	case "blitz":
		if !isA {
			return errors.New("Nur der Angreifer kann durchkämpfen.")
		}
		if s.timing.NoBlitz {
			return errors.New("Durchkämpfen ist auf diesem Server abgeschaltet.")
		}
		b.Blitz = true
	default:
		return errors.New("Unbekannte Aktion.")
	}
	s.broadcastGameLocked()
	s.signalDice()
	return nil
}
