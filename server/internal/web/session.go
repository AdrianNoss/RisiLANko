package web

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

// Room ist eine Session: eigene Lobby, eigene Partie, eigene Feldpost.
type Room struct {
	id      string
	name    string
	pw      *passwordHash // nil = offen
	access  string        // Zugangsschlüssel nach richtigem Passwort
	created time.Time

	maps  *mapStore
	lobby *lobby.Lobby
	log   *slog.Logger

	mu         sync.Mutex
	clients    map[*client]struct{}
	idleSince  time.Time // Null, solange jemand verbunden ist
	everJoined bool      // hatte schon mindestens eine Verbindung
	closed     bool
	lastEgg    time.Time // letzter Chat-Sound (/aquaman, /autobahn)

	// Partie. Sperrreihenfolge: gameMu vor mu.
	gameMu sync.Mutex
	game   *game.Game
	timing Timing
	// Würfeltabelle für neue Partien (Admin-Panel)
	rules    game.Rules
	timer    *time.Timer
	deadline time.Time
	phaseSeq int

	// Würfeln-Knopf: Signal an den wartenden Kampf, Rückzugswunsch.
	diceSignal       chan struct{}
	retreatRequested bool

	// Übergang, der auf Bestätigungen wartet, und sein Signal
	gate       *Gate
	gateSignal chan struct{}

	// Wird mit der entschiedenen Partie aufgerufen (Rangliste), gameMu gehalten.
	onFinish func(*game.Game)

	// Spielstände (saves.go): Ablage, id des Stands der laufenden Partie,
	// Beginn der Partie und zuletzt gemeldete Runde/Phase.
	saves          *saveStore
	saveID         string
	gameStarted    time.Time
	lastSavePhase  string
	onSavesChanged func()
}

type client struct {
	playerID string
	// Beamer: nur zuschauen, nicht in der Lobby, playerID bleibt leer.
	watch bool
	send  chan []byte
	kick  context.CancelFunc
}

func newRoom(id, name string, pw *passwordHash, maps *mapStore, summaries lobby.MapSource, defaultMap string, timing Timing, rules game.Rules, allowed lobby.Allowed, log *slog.Logger) *Room {
	now := time.Now()
	r := &Room{
		id: id, name: name, pw: pw, access: randomHex(16), created: now,
		maps: maps, lobby: lobby.New(summaries, defaultMap), log: log.With("session", id),
		clients: map[*client]struct{}{}, idleSince: now,
		timing: timing, rules: rules, diceSignal: make(chan struct{}, 1), gateSignal: make(chan struct{}, 1),
	}
	r.lobby.SetAllowed(allowed)
	return r
}

// SessionInfo ist das, was die Startseite über eine Session zeigt.
type SessionInfo struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Locked     bool   `json:"locked"`
	MapName    string `json:"mapName"`
	Players    int    `json:"players"`
	Seats      int    `json:"seats"`
	Spectators int    `json:"spectators"`
	InGame     bool   `json:"inGame"`
	Round      int    `json:"round"`
	Created    int64  `json:"created"`
}

func (r *Room) info() SessionInfo {
	st := r.lobby.State()
	info := SessionInfo{ID: r.id, Name: r.name, Locked: r.pw != nil, Seats: len(st.Seats), InGame: st.InGame, Created: r.created.UnixMilli()}
	for _, seat := range st.Seats {
		if seat != nil {
			info.Players++
		}
	}
	for _, sp := range st.Spectators {
		if sp.Connected {
			info.Spectators++
		}
	}
	if l, ok := r.maps.get(st.MapID); ok {
		info.MapName = l.Map.Name
	}
	r.gameMu.Lock()
	if r.game != nil {
		info.Round = r.game.Round
	}
	r.gameMu.Unlock()
	return info
}

func (r *Room) gameSummary() map[string]any {
	r.gameMu.Lock()
	defer r.gameMu.Unlock()
	if r.game == nil {
		return nil
	}
	return map[string]any{"phase": r.game.Phase, "round": r.game.Round, "mapId": r.game.Map.ID}
}

// allows prüft den Zugangsschlüssel. Offene Sessions brauchen keinen.
func (r *Room) allows(access string) bool {
	return r.pw == nil || subtle.ConstantTimeCompare([]byte(access), []byte(r.access)) == 1
}

func (r *Room) checkPassword(password string) bool {
	return r.pw == nil || r.pw.matches(password)
}

func (r *Room) idleFor(now time.Time) time.Duration {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.clients) > 0 || r.idleSince.IsZero() {
		return 0
	}
	return now.Sub(r.idleSince)
}

// visited sagt, ob die Session schon Besuch hatte.
func (r *Room) visited() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.everJoined
}

// shutdown beendet eine laufende Partie und trennt alle Verbindungen.
func (r *Room) shutdown(message string) {
	_ = r.backToLobby("", true)
	data := mustJSON(deniedMsg{T: "denied", Reason: "closed", Message: message})
	r.mu.Lock()
	r.closed = true
	for c := range r.clients {
		r.sendLocked(c, data)
		// Kurz warten lassen, damit die Nachricht noch rausgeht.
		kick := c.kick
		time.AfterFunc(300*time.Millisecond, kick)
	}
	r.mu.Unlock()
}

// --- Passwörter ---

const pbkdf2Iterations = 100_000

type passwordHash struct {
	salt []byte
	key  []byte
}

func hashPassword(password string) (*passwordHash, error) {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	key, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iterations, 32)
	if err != nil {
		return nil, err
	}
	return &passwordHash{salt: salt, key: key}, nil
}

func (p *passwordHash) matches(password string) bool {
	key, err := pbkdf2.Key(sha256.New, password, p.salt, pbkdf2Iterations, 32)
	return err == nil && subtle.ConstantTimeCompare(key, p.key) == 1
}

const (
	maxSessionName = 40
	maxPassword    = 64
)

func sessionName(raw string) (string, error) {
	name := strings.Join(strings.Fields(raw), " ")
	if utf8.RuneCountInString(name) > maxSessionName {
		return "", errors.New("Der Name ist zu lang (höchstens 40 Zeichen).")
	}
	return name, nil
}

func checkPassword(pw string) error {
	if utf8.RuneCountInString(pw) > maxPassword {
		return errors.New("Das Passwort ist zu lang (höchstens 64 Zeichen).")
	}
	return nil
}

// Session-IDs: kurz genug zum Abtippen, ohne leicht verwechselbare Zeichen.
const idAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

func newSessionID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = idAlphabet[int(b[i])%len(idAlphabet)]
	}
	return string(b)
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func itoa(n int) string { return strconv.Itoa(n) }

// gameMapID liefert die Karte der laufenden Partie, leer ohne Partie.
func (r *Room) gameMapID() string {
	r.gameMu.Lock()
	defer r.gameMu.Unlock()
	if r.game == nil {
		return ""
	}
	return r.game.Map.ID
}
