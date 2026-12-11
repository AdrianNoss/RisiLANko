// Package web stellt HTTP, WebSocket und statische Dateien bereit.
package web

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

type Config struct {
	ClientDir     string   // gebauter Browser-Client (client/dist)
	AdminPassword string   // Zugang zum Admin-Panel
	ExtraOrigins  []string // zusätzlich erlaubte Origins für WebSocket, z. B. Vite im Entwicklungsmodus
	Timing        Timing   // Phasendauer; Nullwert = DefaultTiming
}

type Server struct {
	cfg      Config
	maps     map[string]*gamemap.Loaded
	rejected []gamemap.Rejected
	lobby    *lobby.Lobby
	log      *slog.Logger

	mu      sync.Mutex
	clients map[*client]struct{}

	// Partie. Sperrreihenfolge: gameMu vor mu.
	gameMu sync.Mutex
	game   *game.Game
	timing Timing
	// Würfeltabelle für neue Partien (Admin-Panel)
	diceRules game.DiceRules
	timer     *time.Timer
	deadline  time.Time
	phaseSeq  int

	// Würfeln-Knopf: Signal an den wartenden Kampf, Rückzugswunsch.
	diceSignal       chan struct{}
	retreatRequested bool
}

type client struct {
	playerID string
	send     chan []byte
}

func New(cfg Config, maps map[string]*gamemap.Loaded, rejected []gamemap.Rejected, log *slog.Logger) *Server {
	s := &Server{cfg: cfg, maps: maps, rejected: rejected, log: log, clients: map[*client]struct{}{}, timing: cfg.Timing, diceSignal: make(chan struct{}, 1), diceRules: game.DefaultDice()}
	if s.timing == (Timing{}) {
		s.timing = DefaultTiming()
	}
	defaultMap := ""
	if _, ok := maps["erde"]; ok {
		defaultMap = "erde"
	} else if sums := s.mapSummaries(); len(sums) > 0 {
		defaultMap = sums[0].ID
	}
	s.lobby = lobby.New(s.mapSummaries, defaultMap)
	return s
}

func (s *Server) mapSummaries() []gamemap.Summary {
	list := make([]gamemap.Summary, 0, len(s.maps))
	for _, l := range s.maps {
		list = append(list, l.Map.Summary())
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Name < list[j].Name })
	return list
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("GET /ws", s.handleWS)
	mux.HandleFunc("GET /api/maps", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, s.mapSummaries()) })
	mux.HandleFunc("GET /maps/{id}/map.json", s.handleMapJSON)
	mux.HandleFunc("GET /maps/{id}/map.svg", s.handleMapSVG)
	mux.HandleFunc("GET /api/admin/overview", s.requireAdmin(s.handleAdminOverview))
	mux.HandleFunc("POST /api/admin/end-game", s.requireAdmin(s.handleAdminEndGame))
	mux.HandleFunc("POST /api/admin/settings", s.requireAdmin(s.handleAdminSettings))
	mux.HandleFunc("GET /", s.handleStatic)
	return mux
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) handleMapJSON(w http.ResponseWriter, r *http.Request) {
	l, ok := s.maps[r.PathValue("id")]
	if !ok {
		http.NotFound(w, r)
		return
	}
	writeJSON(w, l.Map)
}

func (s *Server) handleMapSVG(w http.ResponseWriter, r *http.Request) {
	l, ok := s.maps[r.PathValue("id")]
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml")
	_, _ = w.Write(l.SVG)
}

// handleStatic liefert den gebauten Client aus. Alles liegt lokal, damit das
// Spiel ohne Internet im LAN läuft.
func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	switch p {
	case "/":
		p = "/index.html"
	case "/admin", "/admin/":
		p = "/admin.html"
	}
	// filepath.Clean auf einem absoluten Pfad verhindert "../" aus dem Ordner heraus.
	full := filepath.Join(s.cfg.ClientDir, filepath.FromSlash(filepath.Clean("/"+p)))
	info, err := os.Stat(full)
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	if strings.HasPrefix(p, "/assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	http.ServeFile(w, r, full)
}

// --- Admin ---

func (s *Server) requireAdmin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get("X-Admin-Password")
		if s.cfg.AdminPassword == "" || subtle.ConstantTimeCompare([]byte(got), []byte(s.cfg.AdminPassword)) != 1 {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "Falsches Admin-Passwort."})
			return
		}
		next(w, r)
	}
}

func (s *Server) handleAdminOverview(w http.ResponseWriter, _ *http.Request) {
	s.gameMu.Lock()
	var running map[string]any
	if s.game != nil {
		running = map[string]any{"phase": s.game.Phase, "round": s.game.Round, "mapId": s.game.Map.ID}
	}
	settings := s.settingsLocked()
	s.gameMu.Unlock()
	writeJSON(w, map[string]any{
		"maps":         s.mapSummaries(),
		"rejectedMaps": nonNil(s.rejected),
		"lobby":        s.lobby.State(),
		"game":         running,
		"settings":     settings,
	})
}

func (s *Server) handleAdminEndGame(w http.ResponseWriter, _ *http.Request) {
	if err := s.backToLobby("", true); err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusConflict)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
		return
	}
	s.broadcastLobby()
	writeJSON(w, map[string]bool{"ok": true})
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// --- WebSocket ---

const sendBuffer = 32

func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: s.cfg.ExtraOrigins})
	if err != nil {
		s.log.Warn("WebSocket abgelehnt", "err", err)
		return
	}
	conn.SetReadLimit(4096)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	// Erste Nachricht muss "hello" sein, optional mit Token für den Wiedereinstieg.
	var hello clientMessage
	if err := readMsg(ctx, conn, &hello); err != nil || hello.T != "hello" {
		conn.Close(websocket.StatusPolicyViolation, "hello erwartet")
		return
	}
	session := s.lobby.Connect(hello.Token)
	c := &client{playerID: session.PlayerID, send: make(chan []byte, sendBuffer)}
	c.send <- mustJSON(welcomeMsg{T: "welcome", PlayerID: session.PlayerID, Token: session.Token, Name: session.Name})

	s.mu.Lock()
	s.clients[c] = struct{}{}
	s.mu.Unlock()
	s.broadcastLobby()
	s.sendGameTo(c)
	s.playerConnectionChanged()

	go s.writeLoop(ctx, cancel, conn, c)

	for {
		var msg clientMessage
		if err := readMsg(ctx, conn, &msg); err != nil {
			break
		}
		s.handleMessage(c, msg)
	}

	s.mu.Lock()
	delete(s.clients, c)
	s.mu.Unlock()
	s.lobby.Disconnect(c.playerID)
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

func (s *Server) writeLoop(ctx context.Context, cancel context.CancelFunc, conn *websocket.Conn, c *client) {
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

func (s *Server) handleMessage(c *client, msg clientMessage) {
	var err error
	switch msg.T {
	case "join":
		err = s.lobby.Join(c.playerID, msg.Name)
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
	case "chat":
		s.handleChat(c, msg.Text, msg.To)
		return
	case "startGame":
		err = s.startGame(c.playerID)
	case "orders":
		if err = s.submitOrders(c.playerID, msg.Orders); err == nil {
			return
		}
	case "backToLobby":
		err = s.backToLobby(c.playerID, false)
	case "dice":
		if err = s.dice(c.playerID, msg.Action); err == nil {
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

// handleChat verteilt eine Nachricht an alle, ans eigene Team oder an einen
// einzelnen Spieler. Der Absender bekommt seine Nachricht immer zurück.
func (s *Server) handleChat(c *client, raw, to string) {
	name := s.lobby.Name(c.playerID)
	if name == "" {
		s.sendTo(c, mustJSON(errorMsg{T: "error", Message: "Bitte zuerst einen Namen wählen."}))
		return
	}
	text := strings.TrimSpace(raw)
	if text == "" {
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

// teamOf: Team in der laufenden Partie, sonst das Team aus der Lobby.
func (s *Server) teamOf(playerID string) int {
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

func (s *Server) broadcastLobby() {
	s.broadcast(mustJSON(lobbyMsg{T: "lobby", State: s.lobby.State()}))
}

func (s *Server) broadcast(data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clients {
		s.sendLocked(c, data)
	}
}

func (s *Server) sendTo(c *client, data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sendLocked(c, data)
}

// sendLocked verwirft Nachrichten an Clients, die nicht hinterherkommen. Der
// nächste Lobby-Stand bringt sie wieder auf den aktuellen Zustand.
func (s *Server) sendLocked(c *client, data []byte) {
	select {
	case c.send <- data:
	default:
		s.log.Warn("Client zu langsam, Nachricht verworfen", "player", c.playerID)
	}
}
