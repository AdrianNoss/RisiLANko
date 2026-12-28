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
	conns     int // offene Verbindungen, etwa zwei Tabs oder eine noch nicht erkannte tote Verbindung
	joinedAt  int
	team      int
	// Stufe eines KI-Gegners (spaziergang, herausfordernd, amok), leer = Mensch
	bot string
}

// Seat ist ein besetzter Platz, wie ihn die Clients sehen.
type Seat struct {
	PlayerID  string `json:"playerId"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	Ready     bool   `json:"ready"`
	Connected bool   `json:"connected"`
	Team      int    `json:"team"`
	// Stufe, wenn hier ein KI-Gegner sitzt
	Bot string `json:"bot,omitempty"`
}

// Variant ist die Spielvariante, die der Gastgeber wählt.
type Variant struct {
	Mode       string `json:"mode"` // world, rounds, mission
	RoundLimit int    `json:"roundLimit"`
	Teams      bool   `json:"teams"`
	// Nebel des Krieges: Armeen nur in eigenen und benachbarten Gebieten sichtbar
	Fog bool `json:"fog"`
}

// Allowed sagt, welche Varianten das Admin-Panel freigegeben hat.
type Allowed struct {
	Rounds  bool `json:"rounds"`
	Mission bool `json:"mission"`
	Teams   bool `json:"teams"`
	Fog     bool `json:"fog"`
	// KI-Gegner dürfen Plätze besetzen
	Bots bool `json:"bots"`
	// Rundenlimit: Spanne und Startwert in der Lobby; 0 = Standard
	RoundMin     int `json:"roundMin"`
	RoundMax     int `json:"roundMax"`
	RoundDefault int `json:"roundDefault"`
}

// rounds liefert die Spanne und den Startwert des Rundenlimits.
func (a Allowed) rounds() (lo, hi, def int) {
	lo, hi, def = MinRoundLimit, MaxRoundLimit, DefaultRoundLimit
	if a.RoundMin >= MinRoundLimit && a.RoundMax <= MaxRoundLimit && a.RoundMin <= a.RoundMax {
		lo, hi = a.RoundMin, a.RoundMax
	}
	if a.RoundDefault != 0 {
		def = a.RoundDefault
	}
	return lo, hi, min(hi, max(lo, def))
}

// Validate prüft die Spanne des Rundenlimits.
func (a Allowed) Validate() error {
	if a.RoundMin < MinRoundLimit || a.RoundMax > MaxRoundLimit || a.RoundMin > a.RoundMax {
		return fmt.Errorf("Das Rundenlimit muss zwischen %d und %d liegen, das Minimum höchstens so groß wie das Maximum.", MinRoundLimit, MaxRoundLimit)
	}
	if a.RoundDefault < a.RoundMin || a.RoundDefault > a.RoundMax {
		return errors.New("Der Startwert des Rundenlimits muss zwischen Minimum und Maximum liegen.")
	}
	return nil
}

// Grenzen für Varianten (gleich wie im Spielpaket).
const (
	MinRoundLimit     = 3
	MaxRoundLimit     = 50
	DefaultRoundLimit = 12
	MaxTeams          = 5
)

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
	Variant    Variant           `json:"variant"`
	Allowed    Allowed           `json:"allowed"`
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
	variant     Variant
	allowed     Allowed
}

func New(maps MapSource, defaultMapID string) *Lobby {
	return &Lobby{
		players: map[string]*player{}, byToken: map[string]*player{}, maps: maps, mapID: defaultMapID,
		variant: Variant{Mode: "world", RoundLimit: DefaultRoundLimit},
		allowed: Allowed{Rounds: true, Mission: true, Teams: true, Fog: true, RoundMin: MinRoundLimit, RoundMax: MaxRoundLimit, RoundDefault: DefaultRoundLimit},
	}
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
		p.conns++
		p.connected = true
		return Session{p.id, p.token, p.name}
	}
	p := &player{id: randomID(), token: randomID(), seat: -1, connected: true, conns: 1}
	l.players[p.id] = p
	l.byToken[p.token] = p
	return Session{PlayerID: p.id, Token: p.token}
}

// Disconnect beendet eine Verbindung des Spielers. Erst wenn keine mehr
// offen ist, gilt er als getrennt: Nach einem WLAN-Aussetzer meldet sich der
// Browser oft schon neu, bevor der Server die alte Verbindung aufgibt. Wer
// einen Platz hat, behält ihn. Zuschauer ohne Platz werden entfernt.
func (l *Lobby) Disconnect(playerID string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	p, ok := l.players[playerID]
	if !ok {
		return
	}
	if p.conns > 0 {
		p.conns--
	}
	if p.conns > 0 {
		return
	}
	p.connected = false
	if p.seat < 0 {
		delete(l.players, p.id)
		delete(l.byToken, p.token)
	}
}

// Reclaim holt einen getrennten Spieler mit Platz zurück, wenn der Browser
// sein Token verloren hat (anderes Gerät, gelöschter Speicher, privates
// Fenster). Gesucht wird per targetID oder, wenn leer, per Name. Die
// Verbindung von playerID wird zu diesem Spieler, der vorläufige Zuschauer
// verschwindet. ok ist false, wenn niemand passt; dann gilt der Name als neu.
func (l *Lobby) Reclaim(playerID, targetID, rawName string) (Session, bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	p, ok := l.players[playerID]
	if !ok {
		return Session{}, false, errors.New("Unbekannter Spieler.")
	}
	name := strings.Join(strings.Fields(rawName), " ")
	var o *player
	for _, q := range l.players {
		if q == p || q.seat < 0 || q.bot != "" {
			continue
		}
		if (targetID != "" && q.id == targetID) || (targetID == "" && name != "" && strings.EqualFold(q.name, name)) {
			o = q
		}
	}
	if o == nil {
		if targetID != "" {
			return Session{}, false, errors.New("Diesen Platz gibt es nicht.")
		}
		return Session{}, false, nil
	}
	if o.connected {
		return Session{}, false, fmt.Errorf("%s ist noch verbunden.", o.name)
	}
	if p.seat >= 0 {
		return Session{}, false, errors.New("Du sitzt schon auf einem Platz.")
	}
	o.conns += p.conns
	o.connected = o.conns > 0
	delete(l.players, p.id)
	delete(l.byToken, p.token)
	return Session{o.id, o.token, o.name}, true, nil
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
	if p.team == 0 {
		p.team = seat%2 + 1
	}
	return nil
}

// SetTeam wählt das Team (1 bis 5) für eine Teampartie.
func (l *Lobby) SetTeam(playerID string, team int) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	p, ok := l.players[playerID]
	if !ok || p.seat < 0 {
		return errors.New("Nur Spieler mit Platz wählen ein Team.")
	}
	if team < 1 || team > MaxTeams {
		return errors.New("Dieses Team gibt es nicht.")
	}
	p.team = team
	p.ready = false
	return nil
}

// SetVariant: der Gastgeber wählt Siegbedingung, Rundenlimit, Teams und Nebel.
func (l *Lobby) SetVariant(playerID string, v Variant) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	if l.hostID() != playerID {
		return errors.New("Nur der Gastgeber wählt die Spielvariante.")
	}
	if err := l.allowed.check(v); err != nil {
		return err
	}
	if v.RoundLimit == 0 {
		v.RoundLimit = l.variant.RoundLimit
	}
	if lo, hi, _ := l.allowed.rounds(); v.RoundLimit < lo || v.RoundLimit > hi {
		return fmt.Errorf("Das Rundenlimit muss zwischen %d und %d liegen.", lo, hi)
	}
	if v != l.variant {
		l.unreadyHumans()
	}
	l.variant = v
	return nil
}

func (a Allowed) check(v Variant) error {
	switch v.Mode {
	case "world":
	case "rounds":
		if !a.Rounds {
			return errors.New("Das Rundenlimit ist im Admin-Panel abgeschaltet.")
		}
	case "mission":
		if !a.Mission {
			return errors.New("Geheime Missionen sind im Admin-Panel abgeschaltet.")
		}
	default:
		return errors.New("Unbekannte Spielvariante.")
	}
	if v.Teams && !a.Teams {
		return errors.New("Teampartien sind im Admin-Panel abgeschaltet.")
	}
	if v.Teams && v.Mode == "mission" {
		return errors.New("Geheime Missionen gibt es nur ohne Teams.")
	}
	if v.Fog && !a.Fog {
		return errors.New("Nebel des Krieges ist im Admin-Panel abgeschaltet.")
	}
	return nil
}

// SetAllowed übernimmt die Freigaben aus dem Admin-Panel. Eine nicht mehr
// erlaubte Variante fällt auf Weltherrschaft ohne Teams zurück.
func (l *Lobby) SetAllowed(a Allowed) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.allowed = a
	lo, hi, def := a.rounds()
	if len(l.players) == 0 && !l.inGame {
		// frische Lobby: Startwert aus dem Admin-Panel
		l.variant.RoundLimit = def
	}
	if !l.inGame && (l.variant.RoundLimit < lo || l.variant.RoundLimit > hi) {
		l.variant.RoundLimit = min(hi, max(lo, l.variant.RoundLimit))
		l.unreadyHumans()
	}
	if !a.Bots && !l.inGame {
		for _, p := range l.players {
			if p.bot != "" {
				l.removeLocked(p)
			}
		}
	}
	if l.allowed.check(l.variant) != nil {
		l.variant.Mode, l.variant.Teams, l.variant.Fog = "world", false, false
		l.unreadyHumans()
	}
}

// Team liefert das Lobby-Team eines Spielers, 0 wenn ohne Teams oder ohne Platz.
func (l *Lobby) Team(playerID string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	p, ok := l.players[playerID]
	if !ok || p.seat < 0 || !l.variant.Teams {
		return 0
	}
	return p.team
}

// AllowedVariants liefert die Freigaben.
func (l *Lobby) AllowedVariants() Allowed {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.allowed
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
	p.seat, p.color, p.ready, p.team = -1, "", false, 0
	return nil
}

// Kick: Der Gastgeber entfernt einen Mitspieler ganz aus der Lobby. Sein Token
// verfällt; er darf danach neu beitreten, etwa nach einem Versehen.
func (l *Lobby) Kick(hostID, playerID string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	if l.hostID() != hostID {
		return errors.New("Nur der Gastgeber entfernt Spieler.")
	}
	if playerID == hostID {
		return errors.New("Du kannst dich nicht selbst entfernen.")
	}
	p, ok := l.players[playerID]
	if !ok || p.bot != "" {
		return errors.New("Diesen Spieler gibt es nicht.")
	}
	l.removeLocked(p)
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
	l.unreadyHumans()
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
			p.ready = p.bot != ""
		}
	}
}

// Connected meldet, ob ein Spieler gerade verbunden ist.
// InGame sagt, ob gerade eine Partie läuft.
func (l *Lobby) InGame() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.inGame
}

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
// Sitzreihenfolge, die gewählte Karte und die Variante.
func (l *Lobby) StartCheck(playerID string) ([]Seat, string, Variant, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return nil, "", Variant{}, errGameRunning
	}
	if l.hostID() != playerID {
		return nil, "", Variant{}, errors.New("Nur der Gastgeber startet die Partie.")
	}
	var seats []Seat
	humans := 0
	for i := 0; i < MaxSeats; i++ {
		p := l.occupant(i)
		if p == nil {
			continue
		}
		if p.bot == "" {
			// Der Gastgeber zeigt mit dem Start selbst, dass er bereit ist;
			// allein gegen KI-Gegner braucht es so keinen eigenen Klick.
			if (!p.ready && p.id != playerID) || !p.connected {
				return nil, "", Variant{}, fmt.Errorf("%s ist noch nicht bereit.", p.name)
			}
			humans++
		}
		seats = append(seats, p.seatInfo())
	}
	if len(seats) < 2 {
		return nil, "", Variant{}, errors.New("Für eine Partie braucht es mindestens 2 Spieler mit Platz.")
	}
	if humans == 0 {
		return nil, "", Variant{}, errors.New("Mindestens ein Mensch muss mitspielen.")
	}
	if l.variant.Teams {
		teams := map[int]bool{}
		for _, s := range seats {
			teams[s.Team] = true
		}
		if len(teams) < 2 {
			return nil, "", Variant{}, errors.New("Für eine Teampartie braucht es mindestens 2 Teams.")
		}
	}
	return seats, l.mapID, l.variant, nil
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
		Variant:    l.variant,
		Allowed:    l.allowed,
	}
	for _, p := range l.ordered() {
		if p.seat >= 0 && p.seat < len(s.Seats) {
			info := p.seatInfo()
			s.Seats[p.seat] = &info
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

func (p *player) seatInfo() Seat {
	// KI-Gegner gelten für die Anzeige als verbunden; für den Spielablauf
	// sind sie es nicht (Connected), damit niemand auf sie wartet.
	return Seat{PlayerID: p.id, Name: p.name, Color: p.color, Ready: p.ready, Connected: p.connected || p.bot != "", Team: p.team, Bot: p.bot}
}

func (l *Lobby) removeLocked(p *player) {
	delete(l.players, p.id)
	delete(l.byToken, p.token)
}

// MapsChanged prüft nach einer Änderung der Kartenliste, ob die gewählte
// Karte noch verfügbar ist, und fällt sonst auf fallback zurück. Liefert, ob
// sich etwas geändert hat.
func (l *Lobby) MapsChanged(fallback string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return false
	}
	for _, m := range l.maps() {
		if m.ID == l.mapID {
			return false
		}
	}
	l.mapID = fallback
	l.unreadyHumans()
	return true
}

// unreadyHumans: Nach einer Änderung an Karte oder Variante müssen alle
// Feldherren neu zustimmen. KI-Gegner bleiben bereit, sie können nicht klicken.
func (l *Lobby) unreadyHumans() {
	for _, p := range l.players {
		if p.bot == "" {
			p.ready = false
		}
	}
}
