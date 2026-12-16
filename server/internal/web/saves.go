package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"math/rand/v2"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

// Spielstände: Jede laufende Partie hält ihren Stand zu Beginn jeder
// Befehlsphase und nach jeder Änderung darin im Datenordner fest
// (data/spielstaende/<id>.json). So übersteht sie einen Neustart des Servers
// oder eine leer geräumte Session. Der Gastgeber kann eine Partie auch
// bewusst unterbrechen und in einer beliebigen Session später fortsetzen.
// Eine entschiedene Partie löscht ihren Stand.

const savesDir = "spielstaende"

// MaxSaves begrenzt die Zahl der Spielstände; der älteste fällt weg.
const MaxSaves = 30

// SavePlayer ist ein Feldherr in der Übersicht eines Spielstands.
type SavePlayer struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Color      string `json:"color"`
	Bot        string `json:"bot,omitempty"`
	Eliminated bool   `json:"eliminated,omitempty"`
	Team       int    `json:"team,omitempty"`
}

// SaveInfo ist die Übersicht eines Spielstands, wie die Lobby ihn zeigt.
type SaveInfo struct {
	ID      string       `json:"id"`
	Session string       `json:"session"`
	MapID   string       `json:"mapId"`
	MapName string       `json:"mapName"`
	Round   int          `json:"round"`
	Phase   string       `json:"phase"`
	Variant game.Variant `json:"variant"`
	Players []SavePlayer `json:"players"`
	Started int64        `json:"started"`
	Saved   int64        `json:"saved"`
	// Die Partie läuft gerade in einer Session.
	Running bool `json:"running,omitempty"`
}

// saveFile ist der Inhalt einer Datei.
type saveFile struct {
	Info SaveInfo   `json:"info"`
	Game game.Saved `json:"game"`
}

type saveStore struct {
	mu    sync.Mutex
	dir   string // leer = nur im Speicher
	files map[string]*saveFile
	// Spielstände, die gerade in einer Session laufen
	running map[string]bool
}

var saveIDPattern = regexp.MustCompile(`^[a-z0-9]{6,32}$`)

func newSaveID() string {
	const chars = "abcdefghijklmnopqrstuvwxyz0123456789"
	b := make([]byte, 12)
	for i := range b {
		b[i] = chars[rand.IntN(len(chars))]
	}
	return string(b)
}

// openSaves liest alle Spielstände aus dataDir/spielstaende. Unlesbare
// Dateien bleiben liegen und werden gemeldet.
func openSaves(dataDir string) (*saveStore, error) {
	st := &saveStore{files: map[string]*saveFile{}, running: map[string]bool{}}
	if dataDir == "" {
		return st, nil
	}
	st.dir = filepath.Join(dataDir, savesDir)
	if err := os.MkdirAll(st.dir, 0o755); err != nil {
		st.dir = ""
		return st, err
	}
	entries, err := os.ReadDir(st.dir)
	if err != nil {
		return st, err
	}
	var bad []string
	for _, e := range entries {
		id, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || !saveIDPattern.MatchString(id) {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(st.dir, e.Name()))
		var f saveFile
		if err == nil {
			err = json.Unmarshal(raw, &f)
		}
		if err != nil || f.Info.ID != id {
			bad = append(bad, e.Name())
			continue
		}
		st.files[id] = &f
	}
	if len(bad) > 0 {
		return st, fmt.Errorf("unlesbare Spielstände: %s", strings.Join(bad, ", "))
	}
	return st, nil
}

// list liefert alle Spielstände, der neueste zuerst.
func (st *saveStore) list() []SaveInfo {
	st.mu.Lock()
	defer st.mu.Unlock()
	list := make([]SaveInfo, 0, len(st.files))
	for id, f := range st.files {
		info := f.Info
		info.Players = slices.Clone(info.Players)
		info.Running = st.running[id]
		list = append(list, info)
	}
	slices.SortFunc(list, func(a, b SaveInfo) int {
		if a.Saved != b.Saved {
			return int(b.Saved - a.Saved)
		}
		return strings.Compare(a.ID, b.ID)
	})
	return list
}

// put schreibt einen Stand (neu oder überschrieben).
func (st *saveStore) put(info SaveInfo, g game.Saved) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	f := &saveFile{Info: info, Game: g}
	st.files[info.ID] = f
	st.running[info.ID] = true
	// Zu viele Stände: die ältesten, die gerade nicht laufen, fallen weg.
	for len(st.files) > MaxSaves {
		oldest := ""
		for id, o := range st.files {
			if !st.running[id] && (oldest == "" || o.Info.Saved < st.files[oldest].Info.Saved) {
				oldest = id
			}
		}
		if oldest == "" {
			break
		}
		st.deleteLocked(oldest)
	}
	if st.dir == "" {
		return nil
	}
	raw, err := json.Marshal(f)
	if err != nil {
		return err
	}
	tmp := filepath.Join(st.dir, "."+info.ID+".tmp")
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(st.dir, info.ID+".json"))
}

// claim holt einen Stand zum Fortsetzen und merkt ihn als laufend.
func (st *saveStore) claim(id string) (*saveFile, error) {
	st.mu.Lock()
	defer st.mu.Unlock()
	f, ok := st.files[id]
	if !ok {
		return nil, errors.New("Diesen Spielstand gibt es nicht mehr.")
	}
	if st.running[id] {
		return nil, errors.New("Diese Partie läuft gerade in einer anderen Session.")
	}
	st.running[id] = true
	return f, nil
}

// release: Die Partie läuft nicht mehr, der Stand bleibt liegen.
func (st *saveStore) release(id string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	delete(st.running, id)
}

// remove löscht einen Stand. Laufende Partien lassen sich nur mit force
// löschen (nach ihrem Ende).
func (st *saveStore) remove(id string, force bool) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	if _, ok := st.files[id]; !ok {
		return nil
	}
	if st.running[id] && !force {
		return errors.New("Diese Partie läuft gerade in einer Session.")
	}
	return st.deleteLocked(id)
}

func (st *saveStore) deleteLocked(id string) error {
	delete(st.files, id)
	delete(st.running, id)
	if st.dir == "" {
		return nil
	}
	err := os.Remove(filepath.Join(st.dir, id+".json"))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// --- Raum ---

// autosaveLocked hält den Stand der laufenden Partie fest, wenn sie in einer
// Befehlsphase steht. Eine entschiedene Partie löscht ihren Stand. gameMu
// muss gehalten sein.
func (s *Room) autosaveLocked() {
	g := s.game
	if g == nil || s.saves == nil || s.saveID == "" {
		return
	}
	if g.Phase == game.PhaseFinished {
		if err := s.saves.remove(s.saveID, true); err != nil {
			s.log.Error("Spielstand nicht gelöscht", "spielstand", s.saveID, "err", err)
		}
		s.saveID = ""
		s.savesChanged()
		return
	}
	if !g.Resumable() {
		return
	}
	info := SaveInfo{
		ID: s.saveID, Session: s.name, MapID: g.Map.ID, MapName: g.Map.Name, Round: g.Round, Phase: string(g.Phase),
		Variant: g.Variant, Started: s.gameStarted.UnixMilli(), Saved: time.Now().UnixMilli(),
	}
	for _, p := range g.Players {
		info.Players = append(info.Players, SavePlayer{ID: p.ID, Name: p.Name, Color: p.Color, Bot: string(p.Bot), Eliminated: p.Eliminated, Team: p.Team})
	}
	first := s.lastSavePhase == ""
	if err := s.saves.put(info, g.Save()); err != nil {
		s.log.Error("Spielstand nicht gespeichert", "spielstand", s.saveID, "err", err)
	}
	// Die Lobbys anderer Sessions zeigen die Liste; sie ändert sich sichtbar
	// nur bei neuer Runde oder Phase, nicht bei jedem Befehl.
	key := fmt.Sprintf("%d:%s", g.Round, g.Phase)
	if first || key != s.lastSavePhase {
		s.lastSavePhase = key
		s.savesChanged()
	}
}

func (s *Room) savesChanged() {
	if s.onSavesChanged != nil {
		go s.onSavesChanged()
	}
}

// pauseGame unterbricht die Partie: Der Stand wird gespeichert, alle kehren
// in die Lobby zurück. Während der Kämpfe gilt der Stand vom Beginn der
// Planung dieser Runde; die Angriffe werden dann neu geplant.
func (s *Room) pauseGame(playerID string) error {
	s.gameMu.Lock()
	g := s.game
	if g == nil {
		s.gameMu.Unlock()
		return errors.New("Es läuft keine Partie.")
	}
	if s.lobby.HostID() != playerID {
		s.gameMu.Unlock()
		return errors.New("Nur der Gastgeber unterbricht die Partie.")
	}
	if g.Phase == game.PhaseFinished {
		s.gameMu.Unlock()
		return errors.New("Die Partie ist schon entschieden.")
	}
	if s.saves == nil || s.saveID == "" {
		s.gameMu.Unlock()
		return errors.New("Diese Partie lässt sich nicht speichern.")
	}
	s.autosaveLocked()
	s.gameMu.Unlock()
	if err := s.backToLobby("", true); err != nil {
		return err
	}
	s.broadcast(mustJSON(noticeMsg{T: "notice", Kind: "paused"}))
	return nil
}

// resumeGame setzt einen gespeicherten Stand in dieser Session fort. Die
// Plätze der Lobby werden durch die Feldherren des Stands ersetzt; wer mit
// gleichem Namen in der Lobby ist, sitzt sofort wieder auf seinem Platz, die
// anderen holen ihn sich per Wiedereinstieg zurück.
func (s *Room) resumeGame(playerID, saveID string) error {
	if s.saves == nil {
		return errors.New("Spielstände sind abgeschaltet.")
	}
	s.gameMu.Lock()
	if s.game != nil {
		s.gameMu.Unlock()
		return errors.New("Die Partie läuft schon.")
	}
	if s.lobby.HostID() != playerID {
		s.gameMu.Unlock()
		return errors.New("Nur der Gastgeber setzt eine Partie fort.")
	}
	f, err := s.saves.claim(saveID)
	if err != nil {
		s.gameMu.Unlock()
		return err
	}
	fail := func(err error) error {
		s.saves.release(saveID)
		s.gameMu.Unlock()
		return err
	}
	l, ok := s.maps.get(f.Game.MapID)
	if !ok {
		return fail(errors.New("Die Karte dieses Spielstands ist nicht mehr geladen."))
	}
	g, err := game.Restore(l.Map, f.Game, rand.New(rand.NewPCG(rand.Uint64(), rand.Uint64())))
	if err != nil {
		return fail(err)
	}
	// Befehle der unterbrochenen Phase werden neu abgegeben, damit niemand auf
	// eine Abgabe wartet, die vor dem Neustart lag.
	for _, p := range g.Players {
		p.Orders, p.Submitted = nil, false
	}
	seats := make([]lobby.RestoreSeat, 0, len(g.Players))
	for _, p := range g.Players {
		seats = append(seats, lobby.RestoreSeat{PlayerID: p.ID, Name: p.Name, Color: p.Color, Team: p.Team, Bot: string(p.Bot)})
	}
	variant := lobby.Variant{Mode: string(g.Variant.Mode), RoundLimit: g.Variant.RoundLimit, Teams: g.Variant.Teams}
	if variant.RoundLimit == 0 {
		variant.RoundLimit = lobby.DefaultRoundLimit
	}
	matched, err := s.lobby.Restore(seats, f.Game.MapID, variant)
	if err != nil {
		return fail(err)
	}
	s.game = g
	s.saveID = saveID
	s.gameStarted = time.UnixMilli(f.Info.Started)
	s.lastSavePhase = ""
	s.schedulePhaseLocked()
	s.log.Info("Partie fortgesetzt", "spielstand", saveID, "karte", f.Game.MapID, "runde", g.Round, "phase", g.Phase)
	s.gameMu.Unlock()

	// Wer schon in der Lobby war, übernimmt seinen alten Platz.
	s.mu.Lock()
	var moved []*client
	for c := range s.clients {
		if id, ok := matched[c.playerID]; ok {
			c.playerID = id
			moved = append(moved, c)
		}
	}
	s.mu.Unlock()
	for _, c := range moved {
		sess := s.lobby.Session(c.playerID)
		s.sendTo(c, mustJSON(welcomeMsg{T: "welcome", PlayerID: sess.PlayerID, Token: sess.Token, Name: sess.Name, Session: s.info()}))
	}
	s.broadcastLobby()
	s.gameMu.Lock()
	s.broadcastGameLocked()
	s.gameMu.Unlock()
	s.playerConnectionChanged()
	return nil
}

// deleteSave löscht einen Spielstand (Gastgeber in der Lobby).
func (s *Room) deleteSave(playerID, saveID string) error {
	if s.saves == nil {
		return errors.New("Spielstände sind abgeschaltet.")
	}
	if s.lobby.HostID() != playerID {
		return errors.New("Nur der Gastgeber löscht Spielstände.")
	}
	if s.lobby.InGame() {
		return errGameRunningWeb
	}
	if err := s.saves.remove(saveID, false); err != nil {
		return err
	}
	s.savesChanged()
	return nil
}

var errGameRunningWeb = errors.New("Die Partie läuft schon.")
