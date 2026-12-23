package web

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

// Einstellungen aus dem Admin-Panel. Sie liegen im Datenordner
// (einstellungen.json) und überstehen Neustarts. Die Umgebungsvariablen
// gelten nur, solange es die Datei noch nicht gibt.

const (
	configFileName = "einstellungen.json"
	maxPresets     = 30
)

// GameSettings ist alles, was eine Voreinstellung (Preset) umfasst.
type GameSettings struct {
	PlanSeconds      int `json:"planSeconds"`
	PlaceSeconds     int `json:"placeSeconds"`
	ReinforceSeconds int `json:"reinforceSeconds"`
	MoveSeconds      int `json:"moveSeconds"`
	AutoDiceSeconds  int `json:"autoDiceSeconds"`
	SmallBattle      int `json:"smallBattle"`
	ConfirmSeconds   int `json:"confirmSeconds"`
	// Feinzeiten: Rückblick nach den Kämpfen, Mindest-Blinkzeit, Pause nach
	// der Ansage einer Kampfstufe
	ReviewSeconds int `json:"reviewSeconds"`
	HighlightMs   int `json:"highlightMs"`
	StagePauseMs  int `json:"stagePauseMs"`
	// Durchkämpfen erlaubt (Knopf in der Kampfansicht)
	AllowBlitz bool `json:"allowBlitz"`
	// Freigegebene Spielvarianten
	AllowRounds  bool `json:"allowRounds"`
	AllowMission bool `json:"allowMission"`
	AllowTeams   bool `json:"allowTeams"`
	AllowFog     bool `json:"allowFog"`
	// KI-Gegner in der Lobby erlaubt
	AllowBots bool `json:"allowBots"`
	// Rundenlimit in der Lobby
	RoundMin     int `json:"roundMin"`
	RoundMax     int `json:"roundMax"`
	RoundDefault int `json:"roundDefault"`
	// Spielregeln und Farbwürfel, gelten ab der nächsten Partie
	Rules *game.Rules     `json:"rules,omitempty"`
	Dice  *game.DiceRules `json:"dice,omitempty"`
}

// Settings sind alle Werte, die das Admin-Panel ändern kann.
type Settings struct {
	GameSettings
	MaxSessions        int `json:"maxSessions"`
	SessionIdleMinutes int `json:"sessionIdleMinutes"`
	LobbyGraceSeconds  int `json:"lobbyGraceSeconds"`
}

// Preset ist eine gespeicherte Kombination von Spieleinstellungen.
type Preset struct {
	ID       string       `json:"id"`
	Name     string       `json:"name"`
	Builtin  bool         `json:"builtin,omitempty"`
	Settings GameSettings `json:"settings"`
}

type configFile struct {
	Settings     *Settings `json:"settings,omitempty"`
	Presets      []Preset  `json:"presets,omitempty"`
	ActivePreset string    `json:"activePreset,omitempty"`
	DisabledMaps []string  `json:"disabledMaps,omitempty"`
	DefaultMap   string    `json:"defaultMap,omitempty"`
}

var saveMu sync.Mutex

func gameSettingsFrom(t Timing, rules game.Rules, a lobby.Allowed) GameSettings {
	dice := rules.Dice
	return GameSettings{
		PlanSeconds:      int(t.Planning / time.Second),
		PlaceSeconds:     int(t.Placement / time.Second),
		ReinforceSeconds: int(t.Reinforce / time.Second),
		MoveSeconds:      int(t.Move / time.Second),
		AutoDiceSeconds:  int(t.AutoDice / time.Second),
		SmallBattle:      t.SmallBattle,
		ConfirmSeconds:   int(t.Confirm / time.Second),
		ReviewSeconds:    int(t.Review / time.Second),
		HighlightMs:      int(t.Highlight / time.Millisecond),
		StagePauseMs:     int(t.StagePause / time.Millisecond),
		AllowBlitz:       !t.NoBlitz,
		AllowRounds:      a.Rounds,
		AllowMission:     a.Mission,
		AllowTeams:       a.Teams,
		AllowFog:         a.Fog,
		AllowBots:        a.Bots,
		RoundMin:         a.RoundMin,
		RoundMax:         a.RoundMax,
		RoundDefault:     a.RoundDefault,
		Rules:            &rules,
		Dice:             &dice,
	}
}

func (s *Server) settingsLocked() Settings {
	return Settings{
		GameSettings:       gameSettingsFrom(s.timing, s.rules, s.allowed),
		MaxSessions:        s.cfg.MaxSessions,
		SessionIdleMinutes: int(s.cfg.SessionIdle / time.Minute),
		LobbyGraceSeconds:  int(s.cfg.LobbyGrace / time.Second),
	}
}

// clone kopiert tief (Würfel und Regeln enthalten Slices).
func clone[T any](v T) T {
	var out T
	raw, _ := json.Marshal(v)
	_ = json.Unmarshal(raw, &out)
	return out
}

func (v GameSettings) validate() error {
	check := func(name string, n, lo, hi int) error {
		if n < lo || n > hi {
			return fmt.Errorf("%s muss zwischen %d und %d liegen.", name, lo, hi)
		}
		return nil
	}
	// Phasenzeiten: 0 = ohne Zeitlimit, die Phase endet, wenn alle fertig sind.
	phase := func(name string, n int) error {
		if n != 0 && (n < 10 || n > 600) {
			return fmt.Errorf("%s muss 0 (ohne Zeitlimit) oder zwischen 10 und 600 liegen.", name)
		}
		return nil
	}
	for _, err := range []error{
		phase("Die Planungszeit", v.PlanSeconds),
		phase("Die Aufstellungszeit", v.PlaceSeconds),
		phase("Die Verstärkungszeit", v.ReinforceSeconds),
		phase("Die Bewegungszeit", v.MoveSeconds),
		check("Die Wartezeit fürs automatische Würfeln", v.AutoDiceSeconds, 0, 120),
		check("Die Grenze für kleine Kämpfe", v.SmallBattle, 0, 100),
		check("Die Wartezeit auf Bestätigungen", v.ConfirmSeconds, 0, 600),
		check("Die Rückblickzeit", v.ReviewSeconds, 0, 60),
		check("Die Blinkzeit", v.HighlightMs, 0, 10000),
		check("Die Pause nach einer Ansage", v.StagePauseMs, 0, 10000),
	} {
		if err != nil {
			return err
		}
	}
	if err := (lobby.Allowed{RoundMin: v.RoundMin, RoundMax: v.RoundMax, RoundDefault: v.RoundDefault}).Validate(); err != nil {
		return err
	}
	if v.Rules != nil {
		if err := v.Rules.Validate(); err != nil {
			return err
		}
	}
	if v.Dice != nil {
		return v.Dice.Validate()
	}
	return nil
}

func (v Settings) validate() error {
	if err := v.GameSettings.validate(); err != nil {
		return err
	}
	switch {
	case v.MaxSessions < 1 || v.MaxSessions > 1000:
		return errors.New("Die Höchstzahl der Sessions muss zwischen 1 und 1000 liegen.")
	case v.SessionIdleMinutes < 1 || v.SessionIdleMinutes > 24*60:
		return errors.New("Die Wartezeit für leere Sessions muss zwischen 1 und 1440 Minuten liegen.")
	case v.LobbyGraceSeconds < 10 || v.LobbyGraceSeconds > 3600:
		return errors.New("Die Wartezeit für leere Lobbys muss zwischen 10 und 3600 Sekunden liegen.")
	}
	return nil
}

// applyLocked übernimmt geprüfte Werte. Aufrufer hält s.mu und verteilt
// danach mit pushSettings an alle Sessions.
func (s *Server) applyLocked(v Settings) {
	s.timing.Planning = time.Duration(v.PlanSeconds) * time.Second
	s.timing.Placement = time.Duration(v.PlaceSeconds) * time.Second
	s.timing.Reinforce = time.Duration(v.ReinforceSeconds) * time.Second
	s.timing.Move = time.Duration(v.MoveSeconds) * time.Second
	s.timing.AutoDice = time.Duration(v.AutoDiceSeconds) * time.Second
	s.timing.SmallBattle = v.SmallBattle
	s.timing.Confirm = time.Duration(v.ConfirmSeconds) * time.Second
	s.timing.Review = time.Duration(v.ReviewSeconds) * time.Second
	s.timing.Highlight = time.Duration(v.HighlightMs) * time.Millisecond
	s.timing.StagePause = time.Duration(v.StagePauseMs) * time.Millisecond
	s.timing.NoBlitz = !v.AllowBlitz
	if v.Rules != nil {
		dice := s.rules.Dice
		s.rules = *v.Rules
		s.rules.Dice = dice
	}
	if v.Dice != nil {
		s.rules.Dice = *v.Dice
	}
	s.allowed = lobby.Allowed{Rounds: v.AllowRounds, Mission: v.AllowMission, Teams: v.AllowTeams, Fog: v.AllowFog, Bots: v.AllowBots, RoundMin: v.RoundMin, RoundMax: v.RoundMax, RoundDefault: v.RoundDefault}
	s.cfg.MaxSessions = v.MaxSessions
	s.cfg.SessionIdle = time.Duration(v.SessionIdleMinutes) * time.Minute
	s.cfg.LobbyGrace = time.Duration(v.LobbyGraceSeconds) * time.Second
}

// update prüft und übernimmt Einstellungen, verteilt sie und speichert.
// change verändert eine Kopie des aktuellen Stands.
func (s *Server) update(change func(*Settings) error) (Settings, error) {
	s.mu.Lock()
	v := clone(s.settingsLocked())
	if err := change(&v); err != nil {
		s.mu.Unlock()
		return Settings{}, err
	}
	if err := v.validate(); err != nil {
		s.mu.Unlock()
		return Settings{}, err
	}
	s.applyLocked(v)
	saved := s.settingsLocked()
	timing, rules, allowed := s.timing, clone(s.rules), s.allowed
	rules.Dice = clone(s.rules.Dice)
	rooms := make([]*Room, 0, len(s.rooms))
	for _, r := range s.rooms {
		rooms = append(rooms, r)
	}
	s.mu.Unlock()
	// Gilt für alle Sessions, laufende eingeschlossen; Regeln ab der
	// nächsten Partie.
	for _, r := range rooms {
		r.applySettings(timing, rules, allowed)
	}
	s.saveConfig()
	return saved, nil
}

func (s *Server) handleAdminSettings(w http.ResponseWriter, r *http.Request) {
	raw, err := readBody(w, r, 16<<10)
	var saved Settings
	if err == nil {
		saved, err = s.update(func(v *Settings) error {
			// Felder, die fehlen, behalten ihren Wert.
			dec := json.NewDecoder(bytes.NewReader(raw))
			dec.DisallowUnknownFields()
			if err := dec.Decode(v); err != nil {
				return errors.New("Ungültige Anfrage.")
			}
			return nil
		})
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.log.Info("Einstellungen geändert", "planung", saved.PlanSeconds, "aufstellung", saved.PlaceSeconds, "verstaerkung", saved.ReinforceSeconds, "bewegung", saved.MoveSeconds, "autoWuerfeln", saved.AutoDiceSeconds, "kleineKaempfe", saved.SmallBattle, "bestaetigen", saved.ConfirmSeconds, "durchkaempfen", saved.AllowBlitz, "ki", saved.AllowBots)
	writeJSON(w, saved)
}

func readBody(w http.ResponseWriter, r *http.Request, limit int64) ([]byte, error) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		return nil, errors.New("Ungültige Anfrage.")
	}
	return raw, nil
}

func (r *Room) applySettings(timing Timing, rules game.Rules, allowed lobby.Allowed) {
	r.gameMu.Lock()
	r.timing = timing
	r.rules = rules
	r.lobby.SetAllowed(allowed)
	r.gameMu.Unlock()
	r.broadcastLobby()
}

// --- Voreinstellungen ---

func defaultAllowed() lobby.Allowed {
	return lobby.Allowed{Rounds: true, Mission: true, Teams: true, Fog: true, RoundMin: lobby.MinRoundLimit, RoundMax: lobby.MaxRoundLimit, RoundDefault: lobby.DefaultRoundLimit}
}

// builtinPresets sind fest eingebaut und lassen sich nicht löschen.
func builtinPresets() []Preset {
	std := gameSettingsFrom(DefaultTiming(), game.DefaultRules(), defaultAllowed())
	fast := clone(std)
	fast.PlanSeconds, fast.PlaceSeconds, fast.ReinforceSeconds, fast.MoveSeconds = 90, 90, 90, 90
	fast.AutoDiceSeconds, fast.SmallBattle, fast.ConfirmSeconds = 5, 5, 30
	fast.RoundDefault = 8
	long := clone(std)
	long.PlanSeconds, long.PlaceSeconds, long.ReinforceSeconds, long.MoveSeconds = 300, 300, 300, 300
	long.ConfirmSeconds = 0
	long.RoundDefault = 20
	return []Preset{
		{ID: "standard", Name: "Standard", Builtin: true, Settings: std},
		{ID: "schnell", Name: "Schnelle Runde", Builtin: true, Settings: fast},
		{ID: "lang", Name: "Langer Abend", Builtin: true, Settings: long},
	}
}

func (s *Server) presetList() []Preset {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := append(builtinPresets(), clone(s.presets)...)
	for i := range list {
		list[i].Settings.fillRules()
	}
	return list
}

// fillRules ergänzt Regeln und Würfel, die einer alten Voreinstellung fehlen.
func (v *GameSettings) fillRules() {
	if v.Rules == nil {
		rules := game.DefaultRules()
		v.Rules = &rules
	}
	if v.Dice == nil {
		dice := game.DefaultDice()
		v.Dice = &dice
	}
}

// activePresetID nennt die zuletzt geladene oder gespeicherte Voreinstellung.
// Ohne Angabe (ältere Datei, gelöscht) gilt „Standard“ als Vergleich.
func (s *Server) activePresetID() string {
	s.mu.Lock()
	id := s.activePreset
	s.mu.Unlock()
	if _, ok := s.findPreset(id); ok {
		return id
	}
	return "standard"
}

func (s *Server) findPreset(id string) (Preset, bool) {
	for _, p := range s.presetList() {
		if p.ID == id {
			return p, true
		}
	}
	return Preset{}, false
}

type presetRequest struct {
	// leer = neues Preset aus dem aktuellen Stand
	ID   string `json:"id"`
	Name string `json:"name"`
	// bei vorhandenem Preset: Werte durch den aktuellen Stand ersetzen
	Update bool `json:"update"`
}

func (s *Server) handleAdminPresetSave(w http.ResponseWriter, r *http.Request) {
	var req presetRequest
	if err := decodeStrict(w, r, &req, 1024); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || utf8.RuneCountInString(name) > 40 {
		writeError(w, http.StatusBadRequest, "Der Name muss 1 bis 40 Zeichen haben.")
		return
	}
	s.mu.Lock()
	current := clone(s.settingsLocked().GameSettings)
	for _, b := range builtinPresets() {
		if b.ID == req.ID {
			s.mu.Unlock()
			writeError(w, http.StatusConflict, "Eingebaute Voreinstellungen lassen sich nicht ändern.")
			return
		}
	}
	var saved Preset
	found := false
	for i := range s.presets {
		if s.presets[i].ID == req.ID {
			s.presets[i].Name = name
			if req.Update {
				s.presets[i].Settings = current
				s.activePreset = req.ID
			}
			saved, found = s.presets[i], true
		}
	}
	if !found {
		if req.ID != "" {
			s.mu.Unlock()
			writeError(w, http.StatusNotFound, "Diese Voreinstellung gibt es nicht.")
			return
		}
		if len(s.presets) >= maxPresets {
			s.mu.Unlock()
			writeError(w, http.StatusConflict, fmt.Sprintf("Mehr als %d eigene Voreinstellungen gehen nicht.", maxPresets))
			return
		}
		saved = Preset{ID: randomHex(6), Name: name, Settings: current}
		s.presets = append(s.presets, saved)
		s.activePreset = saved.ID
	}
	s.mu.Unlock()
	s.saveConfig()
	s.log.Info("Voreinstellung gespeichert", "name", name)
	writeJSON(w, saved)
}

func (s *Server) handleAdminPresetApply(w http.ResponseWriter, r *http.Request) {
	p, ok := s.findPreset(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "Diese Voreinstellung gibt es nicht.")
		return
	}
	saved, err := s.update(func(v *Settings) error {
		v.GameSettings = clone(p.Settings)
		return nil
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.mu.Lock()
	s.activePreset = p.ID
	s.mu.Unlock()
	s.saveConfig()
	s.log.Info("Voreinstellung geladen", "name", p.Name)
	writeJSON(w, saved)
}

func (s *Server) handleAdminPresetDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	s.mu.Lock()
	idx := -1
	for i, p := range s.presets {
		if p.ID == id {
			idx = i
		}
	}
	if idx >= 0 {
		s.presets = append(s.presets[:idx], s.presets[idx+1:]...)
	}
	s.mu.Unlock()
	if idx < 0 {
		writeError(w, http.StatusNotFound, "Diese Voreinstellung gibt es nicht oder sie ist eingebaut.")
		return
	}
	s.saveConfig()
	writeJSON(w, map[string]bool{"ok": true})
}

// --- Datei ---

// loadConfig liest die Einstellungsdatei beim Start.
func (s *Server) loadConfig() error {
	if s.cfg.DataDir == "" {
		return nil
	}
	raw, err := os.ReadFile(filepath.Join(s.cfg.DataDir, configFileName))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var f configFile
	if err := json.Unmarshal(raw, &f); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if f.Settings != nil {
		// Fehlende Felder (ältere Datei) behalten die Startwerte.
		v := clone(s.settingsLocked())
		if err := json.Unmarshal(mustJSON(f.Settings), &v); err == nil {
			if err := v.validate(); err != nil {
				return err
			}
			s.applyLocked(v)
		}
	}
	s.presets = f.Presets
	s.activePreset = f.ActivePreset
	s.maps.restore(f.DisabledMaps, f.DefaultMap)
	return nil
}

// saveConfig schreibt den aktuellen Stand; Fehler landen im Log.
func (s *Server) saveConfig() {
	if s.cfg.DataDir == "" {
		return
	}
	saveMu.Lock()
	defer saveMu.Unlock()
	s.mu.Lock()
	settings := s.settingsLocked()
	f := configFile{Settings: &settings, Presets: clone(s.presets), ActivePreset: s.activePreset}
	s.mu.Unlock()
	f.DisabledMaps, f.DefaultMap = s.maps.saved()
	raw, err := json.MarshalIndent(f, "", "  ")
	if err == nil {
		if err = os.MkdirAll(s.cfg.DataDir, 0o755); err == nil {
			tmp := filepath.Join(s.cfg.DataDir, "."+configFileName+".tmp")
			if err = os.WriteFile(tmp, raw, 0o644); err == nil {
				err = os.Rename(tmp, filepath.Join(s.cfg.DataDir, configFileName))
			}
		}
	}
	if err != nil {
		s.log.Error("Einstellungen nicht gespeichert", "err", err)
	}
}
