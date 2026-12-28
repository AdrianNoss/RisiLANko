package web

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"

	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

// --- WebSocket ---

const sendBuffer = 32

// serve führt eine WebSocket-Verbindung in diesem Raum, bis sie endet.
// hello ist die bereits gelesene erste Nachricht.
func (s *Room) serve(ctx context.Context, cancel context.CancelFunc, conn *websocket.Conn, hello clientMessage) {
	// Der Beamer meldet sich nie in der Lobby an: Er bekommt keine Spieler-ID
	// und damit nur die Zuschauersicht, auch wenn im Browser ein Token liegt.
	var session lobby.Session
	if !hello.Watch {
		session = s.lobby.Connect(hello.Token)
	}
	c := &client{playerID: session.PlayerID, watch: hello.Watch, send: make(chan []byte, sendBuffer), kick: cancel}
	c.send <- mustJSON(welcomeMsg{T: "welcome", PlayerID: session.PlayerID, Token: session.Token, Name: session.Name, Session: s.info()})

	s.mu.Lock()
	s.clients[c] = struct{}{}
	s.idleSince = time.Time{}
	s.everJoined = true
	s.mu.Unlock()
	s.broadcastLobby()
	s.sendGameTo(c)
	s.playerConnectionChanged()

	go writeLoop(ctx, cancel, conn, c)

	for {
		var msg clientMessage
		if err := readMsg(ctx, conn, &msg); err != nil {
			break
		}
		s.handleMessage(c, msg)
	}

	s.mu.Lock()
	delete(s.clients, c)
	if len(s.clients) == 0 {
		s.idleSince = time.Now()
	}
	s.mu.Unlock()
	if !c.watch {
		s.lobby.Disconnect(c.playerID)
	}
	s.broadcastLobby()
	s.playerConnectionChanged()
	conn.Close(websocket.StatusNormalClosure, "")
}

func readMsg(ctx context.Context, conn *websocket.Conn, v *clientMessage) error {
	typ, data, err := conn.Read(ctx)
	if err != nil {
		return err
	}
	if typ != websocket.MessageText {
		return errors.New("nur Textnachrichten")
	}
	return json.Unmarshal(data, v)
}

func writeLoop(ctx context.Context, cancel context.CancelFunc, conn *websocket.Conn, c *client) {
	defer cancel()
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case data := <-c.send:
			wctx, wcancel := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Write(wctx, websocket.MessageText, data)
			wcancel()
			if err != nil {
				return
			}
		case <-ping.C:
			pctx, pcancel := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Ping(pctx)
			pcancel()
			if err != nil {
				return
			}
		}
	}
}

func (s *Room) handleMessage(c *client, msg clientMessage) {
	if c.watch {
		s.sendTo(c, mustJSON(errorMsg{T: "error", Message: "Der Beamer schaut nur zu."}))
		return
	}
	var err error
	switch msg.T {
	case "join":
		// Gleicher Name wie ein getrennter Spieler mit Platz: das ist er.
		var sess lobby.Session
		var ok bool
		if sess, ok, err = s.lobby.Reclaim(c.playerID, "", msg.Name); err == nil {
			if ok {
				s.takeOver(c, sess)
				return
			}
			err = s.lobby.Join(c.playerID, msg.Name)
		}
	case "reclaim":
		var sess lobby.Session
		if sess, _, err = s.lobby.Reclaim(c.playerID, msg.PlayerID, ""); err == nil {
			s.takeOver(c, sess)
			return
		}
	case "takeSeat":
		if msg.Seat == nil {
			err = errors.New("Platz fehlt.")
		} else {
			err = s.lobby.TakeSeat(c.playerID, *msg.Seat)
		}
	case "leaveSeat":
		err = s.lobby.LeaveSeat(c.playerID)
	case "setColor":
		err = s.lobby.SetColor(c.playerID, msg.Color)
	case "setReady":
		err = s.lobby.SetReady(c.playerID, msg.Ready)
	case "selectMap":
		err = s.lobby.SelectMap(c.playerID, msg.MapID)
	case "setTeam":
		err = s.lobby.SetTeam(c.playerID, msg.Team)
	case "setVariant":
		if msg.Variant == nil {
			err = errors.New("Variante fehlt.")
		} else {
			err = s.lobby.SetVariant(c.playerID, *msg.Variant)
		}
	case "bot":
		seat := -1
		if msg.Seat != nil {
			seat = *msg.Seat
		}
		err = s.lobby.Bot(c.playerID, msg.Action, seat, msg.PlayerID, msg.Level, msg.Team)
	case "kick":
		if err = s.lobby.Kick(c.playerID, msg.PlayerID); err == nil {
			s.disconnectPlayer(msg.PlayerID)
		}
	case "chat":
		s.handleChat(c, msg.Text, msg.To)
		return
	case "startGame":
		err = s.startGame(c.playerID)
	case "orders":
		if err = s.submitOrders(c.playerID, msg.Orders); err == nil {
			return
		}
	case "pauseGame":
		if err = s.pauseGame(c.playerID); err == nil {
			return
		}
	case "resumeGame":
		if err = s.resumeGame(c.playerID, msg.SaveID); err == nil {
			return
		}
	case "deleteSave":
		err = s.deleteSave(c.playerID, msg.SaveID)
	case "backToLobby":
		err = s.backToLobby(c.playerID, false)
	case "dice":
		if err = s.dice(c.playerID, msg.Action); err == nil {
			return
		}
	case "trade":
		if err = s.tradeNow(c.playerID, msg.Cards); err == nil {
			return
		}
	case "pact":
		if err = s.pact(c.playerID, msg.Action, msg.To, msg.Rounds); err == nil {
			return
		}
	case "confirm":
		if err = s.confirm(c.playerID); err == nil {
			return
		}
	default:
		err = errors.New("Unbekannte Nachricht.")
	}
	if err != nil {
		s.sendTo(c, mustJSON(errorMsg{T: "error", Message: err.Error()}))
		return
	}
	s.broadcastLobby()
}

// disconnectPlayer trennt alle Verbindungen eines entfernten Spielers und sagt
// seinem Browser, warum.
func (s *Room) disconnectPlayer(playerID string) {
	data := mustJSON(deniedMsg{T: "denied", Reason: "kicked", Message: "Der Gastgeber hat dich aus der Lobby entfernt."})
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clients {
		if c.playerID == playerID {
			s.dismissLocked(c, data)
		}
	}
}

// dismissLocked schickt eine letzte Nachricht und trennt die Verbindung kurz
// danach, damit die Nachricht noch rausgeht.
func (s *Room) dismissLocked(c *client, data []byte) {
	s.sendLocked(c, data)
	time.AfterFunc(300*time.Millisecond, c.kick)
}

// takeOver: Diese Verbindung gehört ab jetzt zum zurückgeholten Spieler. Der
// Browser bekommt dessen Token, damit das nächste Neuladen von selbst klappt.
func (s *Room) takeOver(c *client, sess lobby.Session) {
	s.mu.Lock()
	c.playerID = sess.PlayerID
	s.mu.Unlock()
	s.log.Info("Spieler zurück auf seinem Platz", "player", sess.PlayerID, "name", sess.Name)
	s.sendTo(c, mustJSON(welcomeMsg{T: "welcome", PlayerID: sess.PlayerID, Token: sess.Token, Name: sess.Name, Session: s.info()}))
	s.broadcastLobby()
	s.sendGameTo(c)
	s.playerConnectionChanged()
}

// handleChat verteilt eine Nachricht an alle, ans eigene Team oder an einen
// einzelnen Spieler. Der Absender bekommt seine Nachricht immer zurück.
func (s *Room) handleChat(c *client, raw, to string) {
	name := s.lobby.Name(c.playerID)
	if name == "" {
		s.sendTo(c, mustJSON(errorMsg{T: "error", Message: "Bitte zuerst einen Namen wählen."}))
		return
	}
	text := strings.TrimSpace(raw)
	if text == "" {
		return
	}
	if egg, ok := easterEggs[strings.ToLower(text)]; ok {
		s.easterEgg(egg)
		return
	}
	if utf8.RuneCountInString(text) > maxChatLength {
		text = string([]rune(text)[:maxChatLength])
	}
	msg := chatMsg{T: "chat", From: name, FromID: c.playerID, Text: text, At: time.Now().UnixMilli(), Scope: "all"}
	var deliver func(playerID string) bool
	switch to {
	case "", "all":
	case "team":
		team := s.teamOf(c.playerID)
		if team == 0 {
			s.sendTo(c, mustJSON(errorMsg{T: "error", Message: "Du spielst in keinem Team."}))
			return
		}
		msg.Scope = "team"
		deliver = func(id string) bool { return s.teamOf(id) == team }
	default:
		toName := s.lobby.Name(to)
		if toName == "" {
			s.sendTo(c, mustJSON(errorMsg{T: "error", Message: "Diesen Spieler gibt es nicht."}))
			return
		}
		msg.Scope, msg.To, msg.ToName = "private", to, toName
		deliver = func(id string) bool { return id == to || id == c.playerID }
	}
	data := mustJSON(msg)
	if deliver == nil {
		s.broadcast(data)
		return
	}
	// Empfänger vor dem Senden bestimmen: teamOf sperrt gameMu, das vor mu kommt.
	s.mu.Lock()
	ids := map[string]bool{}
	for cl := range s.clients {
		ids[cl.playerID] = false
	}
	s.mu.Unlock()
	for id := range ids {
		ids[id] = deliver(id)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for cl := range s.clients {
		if ids[cl.playerID] {
			s.sendLocked(cl, data)
		}
	}
}

// easterEggs: Chatbefehle, die bei allen einen Sound abspielen. Der Befehl
// selbst erscheint nirgends im Chat.
var easterEggs = map[string]string{"/aquaman": "aquaman", "/autobahn": "autobahn"}

// easterEggCooldown verhindert Dauerbeschallung durch wiederholtes Tippen.
const easterEggCooldown = 3 * time.Second

func (s *Room) easterEgg(name string) {
	data := mustJSON(easterEggMsg{T: "easterEgg", Name: name})
	s.mu.Lock()
	defer s.mu.Unlock()
	if now := time.Now(); now.Sub(s.lastEgg) >= easterEggCooldown {
		s.lastEgg = now
		for cl := range s.clients {
			s.sendLocked(cl, data)
		}
	}
}

// teamOf: Team in der laufenden Partie, sonst das Team aus der Lobby.
func (s *Room) teamOf(playerID string) int {
	s.gameMu.Lock()
	g := s.game
	if g == nil {
		s.gameMu.Unlock()
		return s.lobby.Team(playerID)
	}
	defer s.gameMu.Unlock()
	if p := g.Player(playerID); p != nil && g.Variant.Teams {
		return p.Team
	}
	return 0
}

func (s *Room) broadcastLobby() {
	msg := lobbyMsg{T: "lobby", State: s.lobby.State()}
	if s.saves != nil && !msg.State.InGame {
		msg.Saves = s.saves.list()
	}
	s.broadcast(mustJSON(msg))
}

func (s *Room) broadcast(data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clients {
		s.sendLocked(c, data)
	}
}

func (s *Room) sendTo(c *client, data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sendLocked(c, data)
}

// sendLocked verwirft Nachrichten an Clients, die nicht hinterherkommen. Der
// nächste Lobby-Stand bringt sie wieder auf den aktuellen Zustand.
func (s *Room) sendLocked(c *client, data []byte) {
	select {
	case c.send <- data:
	default:
		s.log.Warn("Client zu langsam, Nachricht verworfen", "player", c.playerID)
	}
}
