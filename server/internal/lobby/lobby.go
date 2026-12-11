// Package lobby verwaltet Spieler, Plätze und Farben vor dem Spielstart.
// Es kennt keine Netzwerkdetails: der Server ruft die Methoden auf und
// verschickt danach State() an alle.
package lobby

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

type player struct {
	id        string
	token     string
	name      string
	seat      int // -1 = kein Platz
	color     string
	ready     bool
	connected bool
	joinedAt  int
}

// Seat ist ein besetzter Platz, wie ihn die Clients sehen.
type Seat struct {
	PlayerID  string `json:"playerId"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	Ready     bool   `json:"ready"`
	Connected bool   `json:"connected"`
}

type Spectator struct {
	PlayerID  string `json:"playerId"`
	Name      string `json:"name"`
	Connected bool   `json:"connected"`
}

// State ist der Lobby-Zustand für alle Clients.
type State struct {
	Seats      []*Seat           `json:"seats"` // nil = freier Platz
	Spectators []Spectator       `json:"spectators"`
	HostID     string            `json:"hostId"`
	MapID      string            `json:"mapId"`
	Maps       []gamemap.Summary `json:"maps"`
	InGame     bool              `json:"inGame"`
}

// MapSource liefert die aktuell verfügbaren Karten.
type MapSource func() []gamemap.Summary

// Lobby ist sicher für gleichzeitige Aufrufe.
type Lobby struct {
	mu          sync.Mutex
	players     map[string]*player
	byToken     map[string]*player
	joinCounter int
	mapID       string
	maps        MapSource
	inGame      bool
}

func New(maps MapSource, defaultMapID string) *Lobby {
	return &Lobby{players: map[string]*player{}, byToken: map[string]*player{}, maps: maps, mapID: defaultMapID}
}

func randomID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

// Session ist das Ergebnis von Connect.
type Session struct {
	PlayerID string
	Token    string
	Name     string
}

// Connect registriert eine neue Verbindung. Mit bekanntem Token bekommt der
// Spieler seinen Platz zurück (Wiedereinstieg nach Neuladen).
func (l *Lobby) Connect(token string) Session {
	l.mu.Lock()
	defer l.mu.Unlock()
	if p, ok := l.byToken[token]; ok && token != "" {
		p.connected = true
		return Session{p.id, p.token, p.name}
	}
	p := &player{id: randomID(), token: randomID(), seat: -1, connected: true}
	l.players[p.id] = p
	l.byToken[p.token] = p
	return Session{PlayerID: p.id, Token: p.token}
}

// Disconnect markiert den Spieler als getrennt. Wer einen Platz hat, behält
// ihn. Zuschauer ohne Platz werden entfernt.
func (l *Lobby) Disconnect(playerID string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	p, ok := l.players[playerID]
	if !ok {
		return
	}
	p.connected = false
	if p.seat < 0 {
		delete(l.players, p.id)
		delete(l.byToken, p.token)
	}
}

func (l *Lobby) Join(playerID, rawName string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	p, ok := l.players[playerID]
	if !ok {
		return errors.New("Unbekannter Spieler.")
	}
	name := strings.Join(strings.Fields(rawName), " ")
	if name == "" {
		return errors.New("Bitte einen Namen eingeben.")
	}
	if utf8.RuneCountInString(name) > MaxNameLength {
		return fmt.Errorf("Der Name darf höchstens %d Zeichen haben.", MaxNameLength)
	}
	for _, o := range l.players {
		if o != p && strings.EqualFold(o.name, name) {
			return errors.New("Dieser Name ist schon vergeben.")
		}
	}
	if p.name == "" {
		l.joinCounter++
		p.joinedAt = l.joinCounter
	}
	p.name = name
	return nil
}

func (l *Lobby) TakeSeat(playerID string, seat int) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	p, ok := l.players[playerID]
	if !ok || p.name == "" {
		return errors.New("Bitte zuerst einen Namen wählen.")
	}
	if seat < 0 || seat >= l.seatCount() {
		return errors.New("Diesen Platz gibt es nicht.")
	}
	if o := l.occupant(seat); o != nil && o != p {
		return errors.New("Der Platz ist schon besetzt.")
	}
	p.seat = seat
	p.ready = false
	if p.color == "" || l.colorTaken(p.color, p) {
		p.color = l.firstFreeColor(p)
	}
	return nil
}

func (l *Lobby) LeaveSeat(playerID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	p, ok := l.players[playerID]
	if !ok || p.seat < 0 {
		return errors.New("Du sitzt auf keinem Platz.")
	}
	p.seat, p.color, p.ready = -1, "", false
	return nil
}

func (l *Lobby) SetColor(playerID, color string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	p, ok := l.players[playerID]
	if !ok || p.seat < 0 {
		return errors.New("Nur Spieler mit Platz wählen eine Farbe.")
	}
	if !validColor(color) {
		return errors.New("Unbekannte Farbe.")
	}
	if l.colorTaken(color, p) {
		return errors.New("Diese Farbe ist schon vergeben.")
	}
	p.color = color
	return nil
}

func (l *Lobby) SetReady(playerID string, ready bool) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	p, ok := l.players[playerID]
	if !ok || p.seat < 0 {
		return errors.New("Nur Spieler mit Platz können bereit sein.")
	}
	p.ready = ready
	return nil
}

func (l *Lobby) SelectMap(playerID, mapID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	if l.hostID() != playerID {
		return errors.New("Nur der Gastgeber wählt die Karte.")
	}
	var chosen *gamemap.Summary
	for _, m := range l.maps() {
		if m.ID == mapID {
			chosen = &m
			break
		}
	}
	if chosen == nil {
		return errors.New("Diese Karte gibt es nicht.")
	}
	for _, p := range l.players {
		if p.seat >= chosen.MaxPlayers {
			return fmt.Errorf("Die Karte %q hat nur %d Plätze. Bitte zuerst die hinteren Plätze räumen.", chosen.Name, chosen.MaxPlayers)
		}
	}
	l.mapID = mapID
	for _, p := range l.players {
		p.ready = false
	}
	return nil
}

var errGameRunning = errors.New("Die Partie läuft schon.")

// SetInGame sperrt Plätze, Farben und Karte während einer Partie. Beim
// Zurückkehren in die Lobby ist niemand mehr bereit.
func (l *Lobby) SetInGame(inGame bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.inGame = inGame
	if !inGame {
		for _, p := range l.players {
			p.ready = false
		}
	}
}

// Connected meldet, ob ein Spieler gerade verbunden ist.
func (l *Lobby) Connected(playerID string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	p, ok := l.players[playerID]
	return ok && p.connected
}

// HostID liefert den aktuellen Gastgeber.
func (l *Lobby) HostID() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.hostID()
}

// StartCheck prüft, ob eine Partie beginnen kann, und liefert die Plätze in
// Sitzreihenfolge und die gewählte Karte.
func (l *Lobby) StartCheck(playerID string) ([]Seat, string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return nil, "", errGameRunning
	}
	if l.hostID() != playerID {
		return nil, "", errors.New("Nur der Gastgeber startet die Partie.")
	}
	var seats []Seat
	for i := 0; i < MaxSeats; i++ {
		p := l.occupant(i)
		if p == nil {
			continue
		}
		if !p.ready || !p.connected {
			return nil, "", fmt.Errorf("%s ist noch nicht bereit.", p.name)
		}
		seats = append(seats, Seat{p.id, p.name, p.color, p.ready, p.connected})
	}
	if len(seats) < 2 {
		return nil, "", errors.New("Für eine Partie braucht es mindestens 2 Spieler mit Platz.")
	}
	return seats, l.mapID, nil
}

// Name liefert den Namen eines Spielers, leer wenn unbekannt oder ohne Namen.
func (l *Lobby) Name(playerID string) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if p, ok := l.players[playerID]; ok {
		return p.name
	}
	return ""
}

func (l *Lobby) State() State {
	l.mu.Lock()
	defer l.mu.Unlock()
	s := State{
		Seats:      make([]*Seat, l.seatCount()),
		Spectators: []Spectator{},
		HostID:     l.hostID(),
		MapID:      l.mapID,
		Maps:       l.maps(),
		InGame:     l.inGame,
	}
	for _, p := range l.ordered() {
		if p.seat >= 0 && p.seat < len(s.Seats) {
			s.Seats[p.seat] = &Seat{p.id, p.name, p.color, p.ready, p.connected}
		} else {
			s.Spectators = append(s.Spectators, Spectator{p.id, p.name, p.connected})
		}
	}
	return s
}

// hostID: der verbundene Spieler, der als Erster beigetreten ist.
func (l *Lobby) hostID() string {
	for _, p := range l.ordered() {
		if p.connected {
			return p.id
		}
	}
	return ""
}

// ordered liefert alle Spieler mit Namen in Beitrittsreihenfolge.
func (l *Lobby) ordered() []*player {
	list := make([]*player, 0, len(l.players))
	for _, p := range l.players {
		if p.name != "" {
			list = append(list, p)
		}
	}
	for i := 1; i < len(list); i++ {
		for j := i; j > 0 && list[j].joinedAt < list[j-1].joinedAt; j-- {
			list[j], list[j-1] = list[j-1], list[j]
		}
	}
	return list
}

func (l *Lobby) seatCount() int {
	for _, m := range l.maps() {
		if m.ID == l.mapID && m.MaxPlayers < MaxSeats {
			return m.MaxPlayers
		}
	}
	return MaxSeats
}

func (l *Lobby) occupant(seat int) *player {
	for _, p := range l.players {
		if p.seat == seat {
			return p
		}
	}
	return nil
}

func (l *Lobby) colorTaken(color string, except *player) bool {
	for _, p := range l.players {
		if p != except && p.seat >= 0 && p.color == color {
			return true
		}
	}
	return false
}

func (l *Lobby) firstFreeColor(p *player) string {
	for _, c := range Colors {
		if !l.colorTaken(c.ID, p) {
			return c.ID
		}
	}
	// Es gibt so viele Farben wie Plätze, daher kommt man hier nie an.
	return Colors[0].ID
}
