package web

import (
	"errors"
	"slices"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

// Gate hält die Partie an einem Übergang an, bis alle Genannten bestätigt
// haben oder die Zeit abläuft. Alle sehen, worauf gewartet wird.
type Gate struct {
	// reinforce: neue Armeen auf der Karte, alle bestätigen.
	// stage: Ansage einer neuen Kampfstufe, kurze Pause.
	// attacks: alle geplanten Angriffe sind eingezeichnet, alle bestätigen.
	// battle: der nächste Kampf ist angesagt, beide Seiten bestätigen.
	// result: der Kampf ist entschieden, der Sieger bestätigt.
	Kind  string `json:"kind"`
	Stage int    `json:"stage,omitempty"`
	// Gebiete, die auf der Karte aufblinken
	Territories []string `json:"territories,omitempty"`
	// Wer bestätigen muss und wer es schon getan hat
	Players []GatePlayer `json:"players,omitempty"`
	// Ende der Wartezeit in Unix-ms, 0 = ohne Zeitlimit
	Deadline int64 `json:"deadline"`
}

type GatePlayer struct {
	ID    string `json:"id"`
	Ready bool   `json:"ready"`
}

func (g *Gate) done() bool {
	for _, p := range g.Players {
		if !p.Ready {
			return false
		}
	}
	return true
}

// waitGate zeigt das Tor allen und wartet: mindestens minWait, dann bis alle
// bestätigt haben, höchstens maxWait (0 = ohne Grenze, nur wenn jemand
// bestätigen muss). Wird mit gehaltenem gameMu aufgerufen und gibt die Sperre
// nur während des Wartens frei. Liefert false, wenn die Partie inzwischen
// beendet wurde.
func (s *Room) waitGate(g *game.Game, gate *Gate, minWait, maxWait time.Duration) bool {
	if s.game != g {
		return false
	}
	start := time.Now()
	s.markGateOffline(gate)
	if gate.done() {
		maxWait = 0
	}
	var timeout <-chan time.Time
	if maxWait > 0 {
		maxWait = max(maxWait, minWait)
		t := time.NewTimer(maxWait)
		defer t.Stop()
		timeout = t.C
		gate.Deadline = start.Add(maxWait).UnixMilli()
	}
	minTimer := time.NewTimer(minWait)
	defer minTimer.Stop()
	minDone := minWait <= 0
	select {
	case <-s.gateSignal:
	default:
	}
	s.gate = gate
	s.broadcastGameLocked()
	defer func() {
		if s.gate == gate {
			s.gate = nil
		}
	}()
	for {
		if minDone && gate.done() {
			return true
		}
		timedOut := false
		s.gameMu.Unlock()
		select {
		case <-s.gateSignal:
		case <-minTimer.C:
			minDone = true
		case <-timeout:
			timedOut = true
		}
		s.gameMu.Lock()
		if s.game != g || s.gate != gate {
			return false
		}
		if timedOut {
			return true
		}
		s.markGateOffline(gate)
	}
}

// markGateOffline: wer getrennt ist, hält niemanden auf.
func (s *Room) markGateOffline(gate *Gate) {
	for i, p := range gate.Players {
		if !s.lobby.Connected(p.ID) {
			gate.Players[i].Ready = true
		}
	}
}

func (s *Room) signalGate() {
	select {
	case s.gateSignal <- struct{}{}:
	default:
	}
}

// confirm: ein Spieler bestätigt das offene Tor.
func (s *Room) confirm(playerID string) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	gate := s.gate
	if s.game == nil || gate == nil {
		return errors.New("Gerade gibt es nichts zu bestätigen.")
	}
	i := slices.IndexFunc(gate.Players, func(p GatePlayer) bool { return p.ID == playerID })
	if i < 0 {
		return errors.New("Du musst hier nichts bestätigen.")
	}
	gate.Players[i].Ready = true
	s.broadcastGameLocked()
	s.signalGate()
	return nil
}

func gatePlayers(ids ...string) []GatePlayer {
	out := []GatePlayer{}
	for _, id := range ids {
		if id != "" && !slices.ContainsFunc(out, func(p GatePlayer) bool { return p.ID == id }) {
			out = append(out, GatePlayer{ID: id})
		}
	}
	return out
}

func (s *Room) activeIDs(g *game.Game) []string {
	var ids []string
	for _, p := range g.Active() {
		ids = append(ids, p.ID)
	}
	return ids
}

// afterPlacement: die Startarmeen oder der Nachschub stehen. Alle sehen die
// Änderungen und bestätigen, danach beginnt die nächste Phase.
func (s *Room) afterPlacement(g *game.Game, gate *Gate) {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if !s.waitGate(g, gate, s.timing.Highlight, s.timing.Confirm) {
		return
	}
	s.schedulePhaseLocked()
	s.broadcastGameLocked()
}

// --- Übergänge in der Live-Auflösung (game.Pacer) ---

func (r *liveRoller) Reinforced(changed []string) {
	s := r.s
	gate := &Gate{Kind: "reinforce", Territories: changed, Players: gatePlayers(s.activeIDs(r.g)...)}
	s.waitGate(r.g, gate, s.timing.Highlight, s.timing.Confirm)
}

func (r *liveRoller) Marched(territories []string) {
	s := r.s
	gate := &Gate{Kind: "attacks", Territories: territories, Players: gatePlayers(s.activeIDs(r.g)...)}
	s.waitGate(r.g, gate, s.timing.Highlight, s.timing.Confirm)
}

func (r *liveRoller) Stage(stage int) {
	s := r.s
	s.waitGate(r.g, &Gate{Kind: "stage", Stage: stage}, s.timing.StagePause, 0)
}

func (r *liveRoller) small(b *game.LiveBattle) bool {
	t := r.s.timing
	return t.SmallBattle > 0 && b.StartArmies < t.SmallBattle && b.StartDefenders < t.SmallBattle
}

func (r *liveRoller) BattleStart(b *game.LiveBattle) {
	s := r.s
	gate := &Gate{Kind: "battle", Stage: b.Stage, Territories: append(slices.Clone(b.From), b.Target)}
	if !r.small(b) {
		// Beide Seiten bestätigen, erst dann öffnet sich die Kampfansicht.
		ids := []string{b.Attacker}
		for _, j := range b.Joint {
			ids = append(ids, j.Player)
		}
		gate.Players = gatePlayers(append(ids, b.Defender)...)
	}
	s.waitGate(r.g, gate, s.timing.Highlight, s.timing.Confirm)
}

func (r *liveRoller) BattleEnd(b *game.LiveBattle) {
	s := r.s
	gate := &Gate{Kind: "result", Stage: b.Stage, Territories: []string{b.Target}}
	who := b.Winner
	if who == "" {
		who = b.Attacker
	}
	if !r.small(b) && !b.Spoils {
		gate.Players = gatePlayers(who)
	}
	s.waitGate(r.g, gate, s.timing.Highlight, s.timing.Confirm)
}
