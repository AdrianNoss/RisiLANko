package web

import (
	"errors"
	"math/rand/v2"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

// Timing legt Phasendauer und Würfelregeln fest. Das Admin-Panel kann die
// Werte zur Laufzeit ändern; sie gelten ab der nächsten Phase bzw. dem
// nächsten Wurf.
type Timing struct {
	Placement time.Duration
	Reinforce time.Duration
	Planning  time.Duration
	Move      time.Duration
	// Rückblick nach der Live-Auflösung
	Review time.Duration
	// Wartezeit auf den Würfeln-Knopf, danach wird automatisch gewürfelt.
	// 0 = kein automatisches Würfeln (wer getrennt ist, würfelt trotzdem automatisch).
	AutoDice time.Duration
	// Pause zwischen automatischen Würfen, damit alle mitsehen. Etwas länger
	// als das Drehen der Würfel im Client (bis 1,3 s).
	RollPace time.Duration
	// Kämpfe, in denen beide Seiten weniger Armeen haben, laufen ohne Knopf.
	// 0 = aus.
	SmallBattle int
	// Durchkämpfen (Blitz) abgeschaltet: jeder Wurf braucht den Würfeln-Knopf.
	NoBlitz bool
	// Höchstens so lange wird auf Bestätigungen gewartet (Verstärkung,
	// Kampfbeginn, Kampfende), danach geht es von selbst weiter. 0 = ohne Grenze.
	Confirm time.Duration
	// So lange blinken Gebiete mindestens, bevor es weitergeht.
	Highlight time.Duration
	// Pause nach der Ansage einer neuen Kampfstufe.
	StagePause time.Duration
}

func DefaultTiming() Timing {
	return Timing{
		Placement:  180 * time.Second,
		Reinforce:  180 * time.Second,
		Move:       180 * time.Second,
		Planning:   180 * time.Second,
		Review:     6 * time.Second,
		AutoDice:   8 * time.Second,
		RollPace:   1500 * time.Millisecond,
		Confirm:    60 * time.Second,
		Highlight:  2500 * time.Millisecond,
		StagePause: 3 * time.Second,
	}
}

type gameMsg struct {
	T string     `json:"t"`
	V *game.View `json:"view"`
	// Ende der laufenden Phase in Unix-Millisekunden, 0 = kein Zeitlimit
	Deadline int64 `json:"deadline"`
	// Übergang, an dem die Partie gerade auf Bestätigungen wartet
	Gate *Gate `json:"gate,omitempty"`
	// Durchkämpfen ist im Admin-Panel abgeschaltet
	NoBlitz bool `json:"noBlitz,omitempty"`
}

// startGame beginnt eine Partie mit allen Spielern, die einen Platz haben.
func (s *Room) startGame(playerID string) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game != nil {
		return errors.New("Die Partie läuft schon.")
	}
	seats, mapID, variant, err := s.lobby.StartCheck(playerID)
	if err != nil {
		return err
	}
	l, ok := s.maps.get(mapID)
	if !ok {
		return errors.New("Die gewählte Karte ist nicht geladen.")
	}
	gs := make([]game.Seat, len(seats))
	for i, seat := range seats {
		gs[i] = game.Seat{ID: seat.PlayerID, Name: seat.Name, Color: seat.Color, Team: seat.Team, Bot: game.BotLevel(seat.Bot)}
	}
	gv := game.Variant{Mode: game.Mode(variant.Mode), RoundLimit: variant.RoundLimit, Teams: variant.Teams, Fog: variant.Fog}
	rules := s.rules
	g, err := game.New(l.Map, gs, rules, gv, rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64())))
	if err != nil {
		return err
	}
	s.game = g
	s.saveID, s.gameStarted, s.lastSavePhase = newSaveID(), time.Now(), ""
	s.lobby.SetInGame(true)
	s.schedulePhaseLocked()
	s.log.Info("Partie gestartet", "karte", mapID, "spieler", len(seats), "variante", variant.Mode, "teams", variant.Teams, "nebel", variant.Fog)
	s.broadcastGameLocked()
	return nil
}

func (s *Room) submitOrders(playerID string, o *game.Orders) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return errors.New("Es läuft keine Partie.")
	}
	if o == nil {
		o = &game.Orders{}
	}
	if s.gate != nil {
		return errors.New("Erst bestätigen alle die neue Lage.")
	}
	if err := s.game.Submit(playerID, *o); err != nil {
		return err
	}
	s.checkAllSubmittedLocked()
	s.broadcastGameLocked()
	return nil
}

// tradeNow tauscht drei Karten außerhalb der Verstärkung ein; der Nachschub
// kommt in der nächsten Verstärkungsphase.
func (s *Room) tradeNow(playerID string, cards []int) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return errors.New("Es läuft keine Partie.")
	}
	if len(cards) != 3 {
		return errors.New("Ein Satz hat drei Karten.")
	}
	if err := s.game.TradeNow(playerID, [3]int{cards[0], cards[1], cards[2]}); err != nil {
		return err
	}
	s.broadcastGameLocked()
	return nil
}

// pact verarbeitet Bündnis-Aktionen: offer (an to für rounds Runden),
// accept, decline (Angebot von to), withdraw (eigenes Angebot an to), end (Pakt
// mit to beenden: vorschlagen oder zustimmen) und keep (Vorschlag verwerfen).
func (s *Room) pact(playerID, action, to string, rounds int) error {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	g := s.game
	if g == nil {
		return errors.New("Es läuft keine Partie.")
	}
	var err error
	switch action {
	case "offer":
		err = g.OfferPact(playerID, to, rounds)
	case "accept":
		err = g.AnswerPact(playerID, to, true)
	case "decline":
		err = g.AnswerPact(playerID, to, false)
	case "withdraw":
		err = g.WithdrawPact(playerID, to)
	case "end":
		err = g.DissolvePact(playerID, to)
	case "keep":
		err = g.KeepPact(playerID, to)
	default:
		err = errors.New("Unbekannte Aktion.")
	}
	if err != nil {
		return err
	}
	// Ein KI-Gegner antwortet sofort auf ein Angebot.
	if action == "offer" {
		if bot := g.Player(to); bot != nil && bot.Bot != "" {
			_ = g.AnswerPact(to, playerID, g.BotAnswersPact(to, playerID))
		}
	}
	s.broadcastGameLocked()
	return nil
}

// backToLobby beendet eine entschiedene Partie (Gastgeber) oder bricht eine
// laufende ab (Admin, force=true).
func (s *Room) backToLobby(playerID string, force bool) error {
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
	s.gate = nil
	if s.saveID != "" && s.saves != nil {
		// Der Stand bleibt liegen und lässt sich später fortsetzen.
		s.saves.release(s.saveID)
		s.saveID = ""
		s.savesChanged()
	}
	s.phaseSeq++
	s.signalDice() // ein wartender Kampf der alten Partie beendet sich
	s.signalGate()
	s.lobby.SetInGame(false)
	s.broadcastGameLocked()
	return nil
}

// checkAllSubmittedLocked beendet die Phase sofort, wenn alle verbundenen
// Spieler abgegeben haben.
func (s *Room) checkAllSubmittedLocked() {
	g := s.game
	if g == nil || (g.Phase != game.PhasePlacement && g.Phase != game.PhaseReinforce && g.Phase != game.PhasePlanning && g.Phase != game.PhaseMove) {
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

func (s *Room) endPhaseLocked() {
	g := s.game
	if g.Phase == game.PhasePlanning {
		// Die Auflösung läuft in einer eigenen Goroutine, weil sie auf die
		// Würfeln-Knöpfe wartet.
		if s.timer != nil {
			s.timer.Stop()
		}
		s.phaseSeq++
		s.deadline = time.Time{}
		g.StartResolution()
		go s.runResolution(g)
		return
	}
	placing := g.Phase == game.PhasePlacement || g.Phase == game.PhaseReinforce || g.Phase == game.PhaseMove
	g.EndPhase()
	if changed := g.ChangedTerritories(); placing && len(changed) > 0 {
		// Erst blinken bei allen die gesetzten Armeen, alle bestätigen, dann
		// beginnt die nächste Phase.
		if s.timer != nil {
			s.timer.Stop()
		}
		s.phaseSeq++
		s.deadline = time.Time{}
		s.gate = &Gate{Kind: "reinforce", Territories: changed, Players: gatePlayers(s.activeIDs(g)...)}
		go s.afterPlacement(g, s.gate)
		return
	}
	s.schedulePhaseLocked()
}

func (s *Room) runResolution(g *game.Game) {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game != g {
		return
	}
	g.Resolve(&liveRoller{s: s, g: g}, func(game.Event) {
		if s.game == g {
			s.broadcastGameLocked()
		}
	})
	if s.game != g {
		return
	}
	if g.Phase == game.PhaseFinished && s.onFinish != nil {
		s.onFinish(g)
	}
	s.schedulePhaseLocked()
	s.broadcastGameLocked()
}

// schedulePhaseLocked stellt den Timer für die aktuelle Phase.
func (s *Room) schedulePhaseLocked() {
	if s.timer != nil {
		s.timer.Stop()
	}
	s.phaseSeq++
	g := s.game
	var d time.Duration
	switch g.Phase {
	case game.PhasePlacement:
		d = s.timing.Placement
	case game.PhaseReinforce:
		d = s.timing.Reinforce
	case game.PhaseMove:
		d = s.timing.Move
	case game.PhasePlanning:
		d = s.timing.Planning
	case game.PhaseReview:
		d = s.timing.Review
	default:
		s.deadline = time.Time{}
		return
	}
	if d <= 0 && g.Phase != game.PhaseReview {
		// Phasenzeit 0 = ohne Zeitlimit: Die Phase endet erst, wenn alle
		// verbundenen Spieler abgegeben haben (checkAllSubmittedLocked).
		s.deadline = time.Time{}
		s.timer = nil
		s.botsSubmitLocked()
		return
	}
	s.deadline = time.Now().Add(d)
	s.botsSubmitLocked()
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

// botsSubmitLocked: Zu Beginn jeder Befehlsphase geben alle KI-Gegner ihre
// Befehle ab. Da sie nie als verbunden gelten, wartet niemand auf sie.
func (s *Room) botsSubmitLocked() {
	g := s.game
	if g.Phase != game.PhasePlacement && g.Phase != game.PhaseReinforce && g.Phase != game.PhasePlanning && g.Phase != game.PhaseMove {
		return
	}
	for _, p := range g.Active() {
		if p.Bot == "" {
			continue
		}
		if err := g.BotSubmit(p.ID); err != nil {
			s.log.Warn("KI-Befehle abgelehnt", "spieler", p.Name, "stufe", p.Bot, "phase", g.Phase, "err", err)
		}
	}
}

// broadcastGameLocked schickt jedem Client seine eigene Ansicht der Partie.
func (s *Room) broadcastGameLocked() {
	s.autosaveLocked()
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clients {
		s.sendLocked(c, s.gameMessageLocked(c.playerID))
	}
}

func (s *Room) gameMessageLocked(playerID string) []byte {
	if s.game == nil {
		return mustJSON(gameMsg{T: "game"})
	}
	v := s.game.ViewFor(playerID)
	var deadline int64
	if !s.deadline.IsZero() {
		deadline = s.deadline.UnixMilli()
	}
	gate := s.gate
	if gate != nil && gate.Kind == "reinforce" && s.game.Variant.Fog {
		// Im Nebel blinken nur neue Armeen, die der Spieler auch sieht.
		g := *gate
		g.Territories = s.game.FogTerritories(playerID, g.Territories)
		gate = &g
	}
	return mustJSON(gameMsg{T: "game", V: &v, Deadline: deadline, Gate: gate, NoBlitz: s.timing.NoBlitz})
}

// sendGameTo schickt einem neu verbundenen Client den Spielstand.
func (s *Room) sendGameTo(c *client) {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return
	}
	s.sendTo(c, s.gameMessageLocked(c.playerID))
}

// playerConnectionChanged: Spielstand neu verschicken; wer geht, hält die Runde nicht auf.
func (s *Room) playerConnectionChanged() {
	s.gameMu.Lock()
	defer s.gameMu.Unlock()
	if s.game == nil {
		return
	}
	s.checkAllSubmittedLocked()
	s.signalDice()
	s.signalGate()
	s.broadcastGameLocked()
}
