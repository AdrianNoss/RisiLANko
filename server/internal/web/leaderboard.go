package web

import (
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

// Rangliste des Abends: Siege, Eroberungen und Rambos über alle Partien aller
// Sessions hinweg. Spieler werden am Namen erkannt (ohne Groß/klein und
// Leerzeichen am Rand), weil jede Session eigene Spieler-IDs vergibt. Die
// Liste liegt als JSON im Datenordner und übersteht Neustarts, bis der Admin
// einen neuen Abend beginnt.

const leaderboardFile = "rangliste.json"

// LeaderEntry ist ein Feldherr in der Rangliste.
type LeaderEntry struct {
	Name      string `json:"name"`
	Games     int    `json:"games"`
	Wins      int    `json:"wins"`
	Conquered int    `json:"conquered"`
	Kills     int    `json:"kills"`
	Losses    int    `json:"losses"`
	// Ausgeschaltete Feldherren (letztes Gebiet genommen)
	Eliminated int `json:"eliminated"`
	// Zahl der Rambos und der beste davon
	Rambos         int    `json:"rambos"`
	BestRambo      int    `json:"bestRambo"`
	BestRamboWhere string `json:"bestRamboWhere,omitempty"`
	// Gebietsname auf Englisch, falls die Karte einen hat
	BestRamboWhereEn string `json:"bestRamboWhereEn,omitempty"`
	BestRamboFell    bool   `json:"bestRamboFell,omitempty"`
}

// Leaderboard ist der gespeicherte Stand.
type Leaderboard struct {
	// Beginn des Abends (erste Partie nach dem Zurücksetzen)
	Since   time.Time     `json:"since,omitzero"`
	Games   int           `json:"games"`
	Players []LeaderEntry `json:"players"`
}

type leaderboardStore struct {
	mu  sync.Mutex
	dir string // leer = nur im Speicher
	lb  Leaderboard
}

func nameKey(name string) string {
	return strings.ToLower(strings.TrimSpace(name))
}

// openLeaderboard lädt die Rangliste aus dir. Ein leerer Ordnername hält sie
// nur im Speicher.
func openLeaderboard(dir string) (*leaderboardStore, error) {
	st := &leaderboardStore{dir: dir, lb: Leaderboard{Players: []LeaderEntry{}}}
	if dir == "" {
		return st, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		st.dir = ""
		return st, err
	}
	raw, err := os.ReadFile(filepath.Join(dir, leaderboardFile))
	if errors.Is(err, fs.ErrNotExist) {
		return st, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, &st.lb)
	}
	if st.lb.Players == nil {
		st.lb.Players = []LeaderEntry{}
	}
	return st, err
}

func (st *leaderboardStore) saveLocked() error {
	if st.dir == "" {
		return nil
	}
	raw, err := json.MarshalIndent(st.lb, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(st.dir, "."+leaderboardFile+".tmp")
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(st.dir, leaderboardFile))
}

func (st *leaderboardStore) snapshot() Leaderboard {
	st.mu.Lock()
	defer st.mu.Unlock()
	lb := st.lb
	lb.Players = slices.Clone(st.lb.Players)
	return lb
}

func (st *leaderboardStore) reset() error {
	st.mu.Lock()
	defer st.mu.Unlock()
	st.lb = Leaderboard{Players: []LeaderEntry{}}
	return st.saveLocked()
}

// record trägt eine entschiedene Partie ein.
func (st *leaderboardStore) record(g *game.Game, now time.Time) error {
	if g == nil || g.Phase != game.PhaseFinished {
		return nil
	}
	names := map[string][2]string{}
	if g.Map != nil {
		for _, t := range g.Map.Territories {
			names[t.ID] = [2]string{t.Name, t.Names["en"]}
		}
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	if st.lb.Games == 0 {
		st.lb.Since = now
	}
	st.lb.Games++
	for i, p := range g.Players {
		key := nameKey(p.Name)
		if key == "" || p.Bot != "" {
			continue
		}
		k := slices.IndexFunc(st.lb.Players, func(e LeaderEntry) bool { return nameKey(e.Name) == key })
		if k < 0 {
			st.lb.Players = append(st.lb.Players, LeaderEntry{})
			k = len(st.lb.Players) - 1
		}
		e := &st.lb.Players[k]
		e.Name = strings.TrimSpace(p.Name)
		e.Games++
		if slices.Contains(g.Winners, p.ID) {
			e.Wins++
		}
		for _, h := range g.History {
			if i < len(h.Conquered) {
				e.Conquered += h.Conquered[i]
				e.Kills += h.Kills[i]
				e.Losses += h.Losses[i]
			}
		}
		for _, o := range g.Players {
			if o.Eliminated && o.EliminatedBy == p.ID {
				e.Eliminated++
			}
		}
		for _, r := range g.Rambos {
			if r.Player != p.ID {
				continue
			}
			e.Rambos++
			if r.Kills > e.BestRambo {
				e.BestRambo, e.BestRamboFell = r.Kills, r.Fell
				e.BestRamboWhere, e.BestRamboWhereEn = names[r.Territory][0], names[r.Territory][1]
				if e.BestRamboWhere == "" {
					e.BestRamboWhere = r.Territory
				}
			}
		}
	}
	return st.saveLocked()
}

func (s *Server) handleLeaderboard(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, s.leaderboard.snapshot())
}

func (s *Server) handleAdminLeaderboardReset(w http.ResponseWriter, _ *http.Request) {
	// Titel des Abends erst in die ewige Bestenliste, dann leeren.
	if err := s.hallOfFame.closeEvening(s.leaderboard.snapshot()); err != nil {
		s.log.Error("Ewige Bestenliste nicht gespeichert", "err", err)
	}
	if err := s.leaderboard.reset(); err != nil {
		s.log.Error("Rangliste nicht gespeichert", "err", err)
		writeError(w, http.StatusInternalServerError, "Die Rangliste ließ sich nicht speichern.")
		return
	}
	s.log.Info("Rangliste zurückgesetzt, neuer Abend")
	writeJSON(w, s.leaderboard.snapshot())
}

// gameFinished wird von einem Raum aufgerufen, sobald seine Partie entschieden ist.
func (s *Server) gameFinished(g *game.Game) {
	if err := s.leaderboard.record(g, time.Now()); err != nil {
		s.log.Error("Rangliste nicht gespeichert", "err", err)
	}
	if err := s.hallOfFame.record(g, time.Now()); err != nil {
		s.log.Error("Ewige Bestenliste nicht gespeichert", "err", err)
	}
}
