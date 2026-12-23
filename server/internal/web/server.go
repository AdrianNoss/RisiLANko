// Package web stellt HTTP, WebSocket und statische Dateien bereit.
//
// Ein Server führt beliebig viele Sessions (Räume). Jede Session hat ihre
// eigene Lobby, Partie und Feldpost und kann mit einem Passwort geschützt
// sein. Leere Sessions räumt der Server nach einer Weile ab.
package web

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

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
	// Höchstzahl gleichzeitiger Sessions; 0 = DefaultMaxSessions
	MaxSessions int
	// Leere Sessions verschwinden nach dieser Zeit; 0 = DefaultSessionIdle.
	// Gilt während einer Partie (Wiedereinstieg) und für neue Sessions, die
	// noch niemand betreten hat.
	SessionIdle time.Duration
	// Hat die Lobby schon Besuch gehabt und läuft keine Partie, wird die
	// Session nach dieser Zeit ohne Verbindung geschlossen; 0 = DefaultLobbyGrace.
	// Die kurze Frist überbrückt ein Neuladen der Seite.
	LobbyGrace time.Duration
	// Server-Passwort für den internen Modus; leer = offen
	ServerPassword string
	// Ordner für hochgeladene Musik; leer = keine eigene Musik
	MusicDir string
	// Ordner für die Rangliste des Abends; leer = nur im Speicher
	DataDir string
}

const (
	DefaultMaxSessions = 20
	DefaultSessionIdle = 30 * time.Minute
	DefaultLobbyGrace  = time.Minute
)

type Server struct {
	cfg  Config
	maps *mapStore
	log  *slog.Logger

	defaultMap string

	// Sperrreihenfolge: Server.mu vor allen Sperren eines Raums.
	mu      sync.Mutex
	rooms   map[string]*Room
	counter int
	// Regelwerte aus dem Admin-Panel, gelten für alle Sessions
	timing  Timing
	rules   game.Rules
	allowed lobby.Allowed
	presets []Preset
	// zuletzt geladene oder gespeicherte Voreinstellung, leer = Standard
	activePreset string

	// Interner Modus (internal.go)
	gateMu    sync.Mutex
	serverPW  *passwordHash // nil = offen
	serverKey string

	music       *musicStore
	leaderboard *leaderboardStore
	hallOfFame  *hallOfFameStore
	saves       *saveStore
}

// broadcastSaves zeigt allen Lobbys die geänderte Liste der Spielstände.
func (s *Server) broadcastSaves() {
	for _, r := range s.roomList() {
		if !r.lobby.InGame() {
			r.broadcastLobby()
		}
	}
}

func New(cfg Config, maps map[string]*gamemap.Loaded, rejected []gamemap.Rejected, log *slog.Logger) *Server {
	if cfg.Timing == (Timing{}) {
		cfg.Timing = DefaultTiming()
	}
	if cfg.MaxSessions <= 0 {
		cfg.MaxSessions = DefaultMaxSessions
	}
	if cfg.SessionIdle <= 0 {
		cfg.SessionIdle = DefaultSessionIdle
	}
	if cfg.LobbyGrace <= 0 {
		cfg.LobbyGrace = DefaultLobbyGrace
	}
	s := &Server{cfg: cfg, log: log, rooms: map[string]*Room{}, timing: cfg.Timing, rules: game.DefaultRules()}
	store, err := newMapStore(maps, rejected, cfg.DataDir)
	if err != nil {
		log.Error("Ordner für hochgeladene Karten nicht nutzbar", "dir", cfg.DataDir, "err", err)
	}
	s.maps = store
	s.allowed = lobby.New(s.mapSummaries, "").AllowedVariants()
	if err := s.loadConfig(); err != nil {
		log.Error("Einstellungsdatei nicht lesbar, nehme Startwerte", "dir", cfg.DataDir, "err", err)
	}
	s.defaultMap = s.maps.defaultID()
	music, err := openMusic(cfg.MusicDir)
	if err != nil {
		log.Error("Musikordner nicht nutzbar", "dir", cfg.MusicDir, "err", err)
	}
	s.music = music
	lb, err := openLeaderboard(cfg.DataDir)
	if err != nil {
		log.Error("Rangliste nicht lesbar, beginne leer", "dir", cfg.DataDir, "err", err)
	}
	s.leaderboard = lb
	hf, err := openHallOfFame(cfg.DataDir, lb.snapshot())
	if err != nil {
		log.Error("Ewige Bestenliste nicht lesbar, beginne leer", "dir", cfg.DataDir, "err", err)
	}
	s.hallOfFame = hf
	saves, err := openSaves(cfg.DataDir)
	if err != nil {
		log.Error("Spielstände nicht vollständig lesbar", "dir", cfg.DataDir, "err", err)
	}
	s.saves = saves
	if err := s.setServerPassword(cfg.ServerPassword); err != nil {
		log.Error("Server-Passwort nicht übernommen", "err", err)
	}
	return s
}

// mapSummaries liefert die freigegebenen Karten (Lobby und Startseite).
func (s *Server) mapSummaries() []gamemap.Summary { return s.maps.enabledSummaries() }

// Run räumt leere Sessions ab, bis ctx endet.
func (s *Server) Run(ctx context.Context) {
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-tick.C:
			s.sweep(now)
		}
	}
}

// sweep entfernt leere Sessions: Lobbys ohne Partie, sobald nach dem
// letzten Besucher LobbyGrace verstrichen ist, sonst nach SessionIdle. Eine
// laufende Partie wartet so lange auf den Wiedereinstieg.
func (s *Server) sweep(now time.Time) {
	s.mu.Lock()
	var stale []*Room
	for id, r := range s.rooms {
		idle := r.idleFor(now)
		if idle == 0 {
			continue
		}
		limit := s.cfg.SessionIdle
		if r.visited() && !r.lobby.InGame() {
			limit = min(limit, s.cfg.LobbyGrace)
		}
		if idle >= limit {
			delete(s.rooms, id)
			stale = append(stale, r)
		}
	}
	s.mu.Unlock()
	for _, r := range stale {
		r.shutdown("Die Session war zu lange leer.")
		s.log.Info("Leere Session entfernt", "session", r.id, "name", r.name)
	}
}

func (s *Server) room(id string) *Room {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.rooms[id]
}

func (s *Server) roomList() []*Room {
	s.mu.Lock()
	list := make([]*Room, 0, len(s.rooms))
	for _, r := range s.rooms {
		list = append(list, r)
	}
	s.mu.Unlock()
	sort.Slice(list, func(i, j int) bool { return list[i].created.Before(list[j].created) })
	return list
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("GET /ws", s.handleWS)
	mux.HandleFunc("GET /api/server", s.handleServerStatus)
	mux.HandleFunc("POST /api/server/login", s.handleServerLogin)
	mux.HandleFunc("POST /api/server/logout", s.handleServerLogout)
	mux.HandleFunc("GET /api/maps", s.requireServer(func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, s.mapSummaries()) }))
	mux.HandleFunc("GET /api/sessions", s.requireServer(s.handleListSessions))
	mux.HandleFunc("POST /api/sessions", s.requireServer(s.handleCreateSession))
	mux.HandleFunc("POST /api/sessions/{id}/access", s.requireServer(s.handleSessionAccess))
	mux.HandleFunc("GET /maps/{id}/map.json", s.requireServer(s.handleMapJSON))
	mux.HandleFunc("GET /maps/{id}/map.svg", s.requireServer(s.handleMapSVG))
	mux.HandleFunc("GET /api/leaderboard", s.requireServer(s.handleLeaderboard))
	mux.HandleFunc("DELETE /api/admin/leaderboard", s.requireAdmin(s.handleAdminLeaderboardReset))
	mux.HandleFunc("GET /api/halloffame", s.requireServer(s.handleHallOfFame))
	mux.HandleFunc("DELETE /api/admin/halloffame", s.requireAdmin(s.handleAdminHallOfFameReset))
	mux.HandleFunc("GET /api/music", s.requireServer(s.handleMusicList))
	mux.HandleFunc("GET /music/{id}", s.requireServer(s.handleMusicFile))
	mux.HandleFunc("POST /api/admin/music", s.requireAdmin(s.handleAdminMusicUpload))
	mux.HandleFunc("PATCH /api/admin/music/{id}", s.requireAdmin(s.handleAdminMusicRename))
	mux.HandleFunc("DELETE /api/admin/music/{id}", s.requireAdmin(s.handleAdminMusicDelete))
	mux.HandleFunc("POST /api/admin/music-settings", s.requireAdmin(s.handleAdminMusicSettings))
	mux.HandleFunc("POST /api/admin/server-password", s.requireAdmin(s.handleAdminServerPassword))
	mux.HandleFunc("GET /api/admin/overview", s.requireAdmin(s.handleAdminOverview))
	mux.HandleFunc("POST /api/admin/sessions/{id}/end-game", s.requireAdmin(s.handleAdminEndGame))
	mux.HandleFunc("DELETE /api/admin/sessions/{id}", s.requireAdmin(s.handleAdminDeleteSession))
	mux.HandleFunc("POST /api/admin/settings", s.requireAdmin(s.handleAdminSettings))
	mux.HandleFunc("POST /api/admin/presets", s.requireAdmin(s.handleAdminPresetSave))
	mux.HandleFunc("POST /api/admin/presets/{id}/apply", s.requireAdmin(s.handleAdminPresetApply))
	mux.HandleFunc("DELETE /api/admin/presets/{id}", s.requireAdmin(s.handleAdminPresetDelete))
	mux.HandleFunc("POST /api/admin/maps", s.requireAdmin(s.handleAdminMapUpload))
	mux.HandleFunc("PATCH /api/admin/maps/{id}", s.requireAdmin(s.handleAdminMapPatch))
	mux.HandleFunc("DELETE /api/admin/maps/{id}", s.requireAdmin(s.handleAdminMapDelete))
	mux.HandleFunc("GET /api/admin/maps/{id}/map.svg", s.requireAdmin(s.handleAdminMapSVG))
	mux.HandleFunc("GET /api/admin/maps/{id}/map.json", s.requireAdmin(s.handleAdminMapJSON))
	mux.HandleFunc("POST /api/admin/editor/check", s.requireAdmin(s.handleAdminEditorCheck))
	mux.HandleFunc("POST /api/admin/editor/save", s.requireAdmin(s.handleAdminEditorSave))
	mux.HandleFunc("GET /", s.handleStatic)
	return mux
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}

func (s *Server) handleMapJSON(w http.ResponseWriter, r *http.Request) {
	l, ok := s.maps.get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	writeJSON(w, l.Map)
}

func (s *Server) handleMapSVG(w http.ResponseWriter, r *http.Request) {
	l, ok := s.maps.get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	writeSVG(w, l.SVG)
}

// handleStatic liefert den gebauten Client aus. Alles liegt lokal, damit das
// Spiel ohne Internet im LAN läuft.
func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	switch {
	case p == "/":
		p = "/index.html"
	case p == "/admin" || p == "/admin/":
		p = "/admin.html"
	case p == "/admin/editor" || p == "/admin/editor/":
		p = "/editor.html"
	case strings.HasPrefix(p, "/s/"):
		// Direktlink in eine Session, der Client liest die ID aus der Adresse.
		p = "/index.html"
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

// --- Sessions ---

func (s *Server) handleListSessions(w http.ResponseWriter, _ *http.Request) {
	rooms := s.roomList()
	list := make([]SessionInfo, len(rooms))
	for i, r := range rooms {
		list[i] = r.info()
	}
	writeJSON(w, list)
}

type createRequest struct {
	Name     string `json:"name"`
	Password string `json:"password"`
}

func (s *Server) handleCreateSession(w http.ResponseWriter, r *http.Request) {
	var req createRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	name, err := sessionName(req.Name)
	if err == nil {
		err = checkPassword(req.Password)
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var pw *passwordHash
	if req.Password != "" {
		if pw, err = hashPassword(req.Password); err != nil {
			writeError(w, http.StatusInternalServerError, "Passwort konnte nicht gespeichert werden.")
			return
		}
	}

	s.mu.Lock()
	if len(s.rooms) >= s.cfg.MaxSessions {
		s.mu.Unlock()
		writeError(w, http.StatusConflict, "Es laufen schon zu viele Sessions. Tritt einer bei oder warte, bis eine frei wird.")
		return
	}
	id := newSessionID()
	for s.rooms[id] != nil {
		id = newSessionID()
	}
	s.counter++
	if name == "" {
		name = "Partie " + itoa(s.counter)
	}
	room := newRoom(id, name, pw, s.maps, s.mapSummaries, s.defaultMap, s.timing, s.rules, s.allowed, s.log)
	room.onFinish = s.gameFinished
	room.saves = s.saves
	room.onSavesChanged = s.broadcastSaves
	s.rooms[id] = room
	s.mu.Unlock()

	s.log.Info("Session angelegt", "session", id, "name", name, "passwort", pw != nil)
	writeJSON(w, map[string]string{"id": id, "access": room.access})
}

type accessRequest struct {
	Password string `json:"password"`
}

// handleSessionAccess prüft das Passwort und gibt den Zugangsschlüssel für
// die WebSocket-Verbindung heraus.
func (s *Server) handleSessionAccess(w http.ResponseWriter, r *http.Request) {
	room := s.room(r.PathValue("id"))
	if room == nil {
		writeError(w, http.StatusNotFound, "Diese Session gibt es nicht mehr.")
		return
	}
	var req accessRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	if !room.checkPassword(req.Password) {
		// Bremst das Durchprobieren von Passwörtern.
		time.Sleep(wrongPasswordDelay)
		writeError(w, http.StatusForbidden, "Falsches Passwort.")
		return
	}
	writeJSON(w, map[string]string{"access": room.access})
}

// --- Admin ---

func (s *Server) requireAdmin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get("X-Admin-Password")
		if s.cfg.AdminPassword == "" || subtle.ConstantTimeCompare([]byte(got), []byte(s.cfg.AdminPassword)) != 1 {
			time.Sleep(wrongPasswordDelay)
			writeError(w, http.StatusUnauthorized, "Falsches Admin-Passwort.")
			return
		}
		next(w, r)
	}
}

type adminSession struct {
	SessionInfo
	Lobby lobby.State    `json:"lobby"`
	Game  map[string]any `json:"game"`
}

func (s *Server) handleAdminOverview(w http.ResponseWriter, _ *http.Request) {
	rooms := s.roomList()
	sessions := make([]adminSession, len(rooms))
	for i, r := range rooms {
		sessions[i] = adminSession{SessionInfo: r.info(), Lobby: r.lobby.State(), Game: r.gameSummary()}
	}
	s.mu.Lock()
	settings := s.settingsLocked()
	maxSessions := s.cfg.MaxSessions
	s.mu.Unlock()
	maps, rejected := s.maps.adminList(s.mapsInUse())
	writeJSON(w, map[string]any{
		"maps":         maps,
		"rejectedMaps": rejected,
		"mapUploads":   s.maps.dir != "",
		"presets":      s.presetList(),
		"activePreset": s.activePresetID(),
		"sessions":     sessions,
		"maxSessions":  maxSessions,
		"internal":     s.internalMode(),
		"settings":     settings,
		"music":        s.adminMusic(),
		"leaderboard":  s.leaderboard.snapshot(),
		"hallOfFame":   s.hallOfFame.snapshot(s.leaderboard.snapshot()),
	})
}

func (s *Server) handleAdminEndGame(w http.ResponseWriter, r *http.Request) {
	room := s.room(r.PathValue("id"))
	if room == nil {
		writeError(w, http.StatusNotFound, "Diese Session gibt es nicht mehr.")
		return
	}
	if err := room.backToLobby("", true); err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	room.broadcastLobby()
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) handleAdminDeleteSession(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	s.mu.Lock()
	room := s.rooms[id]
	delete(s.rooms, id)
	s.mu.Unlock()
	if room == nil {
		writeError(w, http.StatusNotFound, "Diese Session gibt es nicht mehr.")
		return
	}
	room.shutdown("Der Admin hat die Session geschlossen.")
	s.log.Info("Session gelöscht", "session", id, "name", room.name)
	writeJSON(w, map[string]bool{"ok": true})
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

// --- WebSocket ---

func (s *Server) handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: s.cfg.ExtraOrigins})
	if err != nil {
		s.log.Warn("WebSocket abgelehnt", "err", err)
		return
	}
	conn.SetReadLimit(4096)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	// Erste Nachricht muss "hello" sein, mit Session, Zugangsschlüssel und
	// optional dem Token für den Wiedereinstieg.
	var hello clientMessage
	if err := readMsg(ctx, conn, &hello); err != nil || hello.T != "hello" {
		conn.Close(websocket.StatusPolicyViolation, "hello erwartet")
		return
	}
	room := s.room(r.URL.Query().Get("session"))
	reason := ""
	switch {
	case !s.serverAuthorized(r):
		reason = "server"
	case room == nil:
		reason = "missing"
	case !room.allows(hello.Access):
		reason = "password"
	}
	if reason != "" {
		wctx, wcancel := context.WithTimeout(ctx, 5*time.Second)
		_ = conn.Write(wctx, websocket.MessageText, mustJSON(deniedMsg{T: "denied", Reason: reason}))
		wcancel()
		conn.Close(websocket.StatusNormalClosure, reason)
		return
	}
	room.serve(ctx, cancel, conn, hello)
}
