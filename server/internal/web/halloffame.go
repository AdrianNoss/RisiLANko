package web

import (
	"cmp"
	"encoding/json"
	"errors"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
)

// Ewige Bestenliste: Siege, Rambos, Titel des Abends und Lieblingskarten über
// alle Abende hinweg. Anders als die Rangliste des Abends übersteht sie
// „Neuer Abend“; beim Zurücksetzen der Abend-Rangliste werden deren Titel
// „Feldherr des Abends“ und „Rambo des Abends“ hier gutgeschrieben. Liegt als
// bestenliste.json im Datenordner.

const hallOfFameFile = "bestenliste.json"

// FameEntry ist ein Feldherr in der ewigen Bestenliste.
type FameEntry struct {
	Name       string `json:"name"`
	Evenings   int    `json:"evenings"`
	Games      int    `json:"games"`
	Wins       int    `json:"wins"`
	Conquered  int    `json:"conquered"`
	Kills      int    `json:"kills"`
	Eliminated int    `json:"eliminated"`
	Rambos     int    `json:"rambos"`
	BestRambo  int    `json:"bestRambo"`
	// Gebiet des besten Rambos, deutsch und englisch
	BestRamboWhere   string `json:"bestRamboWhere,omitempty"`
	BestRamboWhereEn string `json:"bestRamboWhereEn,omitempty"`
	// Gewonnene Titel des Abends
	GeneralTitles int `json:"generalTitles"`
	RamboTitles   int `json:"ramboTitles"`
	// Partien je Karte (Karten-ID)
	Maps map[string]int `json:"maps,omitempty"`
	// Abend, an dem er zuletzt gespielt hat (zählt Abende nur einmal)
	LastEvening int `json:"lastEvening,omitempty"`
}

// FameMap ist eine Karte mit der Zahl ihrer entschiedenen Partien.
type FameMap struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	NameEn string `json:"nameEn,omitempty"`
	Games  int    `json:"games"`
}

// HallOfFame ist der gespeicherte Stand.
type HallOfFame struct {
	// Erste Partie seit Beginn der Liste
	Since    time.Time   `json:"since,omitzero"`
	Games    int         `json:"games"`
	Evenings int         `json:"evenings"`
	Players  []FameEntry `json:"players"`
	Maps     []FameMap   `json:"maps"`
	// Läuft gerade ein Abend, der schon gezählt ist?
	Open bool `json:"open,omitempty"`
}

type hallOfFameStore struct {
	mu  sync.Mutex
	dir string // leer = nur im Speicher
	hf  HallOfFame
}

func emptyHallOfFame() HallOfFame {
	return HallOfFame{Players: []FameEntry{}, Maps: []FameMap{}}
}

// openHallOfFame lädt die ewige Bestenliste aus dir. Gibt es noch keine, wird
// der laufende Abend aus der Rangliste lb übernommen, damit beim Einspielen
// der neuen Version nichts verloren geht.
func openHallOfFame(dir string, lb Leaderboard) (*hallOfFameStore, error) {
	st := &hallOfFameStore{dir: dir, hf: emptyHallOfFame()}
	var raw []byte
	err := fs.ErrNotExist
	if dir != "" {
		raw, err = os.ReadFile(filepath.Join(dir, hallOfFameFile))
	}
	if errors.Is(err, fs.ErrNotExist) {
		st.seed(lb)
		return st, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, &st.hf)
	}
	if st.hf.Players == nil {
		st.hf.Players = []FameEntry{}
	}
	if st.hf.Maps == nil {
		st.hf.Maps = []FameMap{}
	}
	return st, err
}

// seed übernimmt einen schon begonnenen Abend (ohne Karten, die kennt die
// Rangliste nicht).
func (st *hallOfFameStore) seed(lb Leaderboard) {
	if lb.Games == 0 {
		return
	}
	st.hf.Since, st.hf.Games, st.hf.Evenings, st.hf.Open = lb.Since, lb.Games, 1, true
	for _, e := range lb.Players {
		st.hf.Players = append(st.hf.Players, FameEntry{
			Name: e.Name, Evenings: 1, LastEvening: 1, Games: e.Games, Wins: e.Wins, Conquered: e.Conquered, Kills: e.Kills,
			Eliminated: e.Eliminated, Rambos: e.Rambos, BestRambo: e.BestRambo, BestRamboWhere: e.BestRamboWhere, BestRamboWhereEn: e.BestRamboWhereEn,
		})
	}
}

func (st *hallOfFameStore) saveLocked() error {
	if st.dir == "" {
		return nil
	}
	raw, err := json.MarshalIndent(st.hf, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(st.dir, "."+hallOfFameFile+".tmp")
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(st.dir, hallOfFameFile))
}

func (st *hallOfFameStore) entryLocked(name string) *FameEntry {
	key := nameKey(name)
	k := slices.IndexFunc(st.hf.Players, func(e FameEntry) bool { return nameKey(e.Name) == key })
	if k < 0 {
		st.hf.Players = append(st.hf.Players, FameEntry{Name: strings.TrimSpace(name)})
		k = len(st.hf.Players) - 1
	}
	return &st.hf.Players[k]
}

// snapshot liefert den Stand einschließlich der Titel, die der laufende Abend
// (Rangliste lb) bisher vergeben würde.
func (st *hallOfFameStore) snapshot(lb Leaderboard) HallOfFame {
	st.mu.Lock()
	defer st.mu.Unlock()
	hf := st.hf
	hf.Maps = slices.Clone(st.hf.Maps)
	hf.Players = make([]FameEntry, len(st.hf.Players))
	for i, e := range st.hf.Players {
		e.Maps = maps.Clone(e.Maps)
		hf.Players[i] = e
	}
	if st.hf.Open {
		general, rambo := eveningTitles(lb)
		for i := range hf.Players {
			k := nameKey(hf.Players[i].Name)
			if slices.Contains(general, k) {
				hf.Players[i].GeneralTitles++
			}
			if slices.Contains(rambo, k) {
				hf.Players[i].RamboTitles++
			}
		}
	}
	return hf
}

// eveningTitles nennt (als nameKey) die Feldherren und Rambos des Abends,
// bei Gleichstand alle; wie die Titel im Client.
func eveningTitles(lb Leaderboard) (general, rambo []string) {
	top := func(v func(LeaderEntry) int) []string {
		best := 0
		for _, e := range lb.Players {
			best = max(best, v(e))
		}
		var out []string
		for _, e := range lb.Players {
			if best > 0 && v(e) == best {
				out = append(out, nameKey(e.Name))
			}
		}
		return out
	}
	return top(func(e LeaderEntry) int { return e.Wins }), top(func(e LeaderEntry) int { return e.BestRambo })
}

// closeEvening schreibt die Titel des Abends gut, bevor die Rangliste des
// Abends geleert wird.
func (st *hallOfFameStore) closeEvening(lb Leaderboard) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	if !st.hf.Open {
		return nil
	}
	st.hf.Open = false
	general, rambo := eveningTitles(lb)
	for _, k := range general {
		st.entryLocked(k).GeneralTitles++
	}
	for _, k := range rambo {
		st.entryLocked(k).RamboTitles++
	}
	return st.saveLocked()
}

func (st *hallOfFameStore) reset() error {
	st.mu.Lock()
	defer st.mu.Unlock()
	st.hf = emptyHallOfFame()
	return st.saveLocked()
}

// record trägt eine entschiedene Partie ein.
func (st *hallOfFameStore) record(g *game.Game, now time.Time) error {
	if g == nil || g.Phase != game.PhaseFinished {
		return nil
	}
	terr := map[string][2]string{}
	mapID := ""
	if g.Map != nil {
		mapID = g.Map.ID
		for _, t := range g.Map.Territories {
			terr[t.ID] = [2]string{t.Name, t.Names["en"]}
		}
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	if st.hf.Games == 0 {
		st.hf.Since = now
	}
	if !st.hf.Open {
		st.hf.Evenings++
		st.hf.Open = true
	}
	st.hf.Games++
	if mapID != "" {
		k := slices.IndexFunc(st.hf.Maps, func(m FameMap) bool { return m.ID == mapID })
		if k < 0 {
			st.hf.Maps = append(st.hf.Maps, FameMap{ID: mapID})
			k = len(st.hf.Maps) - 1
		}
		m := &st.hf.Maps[k]
		m.Name, m.NameEn = g.Map.Name, g.Map.Names["en"]
		m.Games++
		slices.SortStableFunc(st.hf.Maps, func(a, b FameMap) int { return cmp.Compare(b.Games, a.Games) })
	}
	for i, p := range g.Players {
		if nameKey(p.Name) == "" || p.Bot != "" {
			continue
		}
		e := st.entryLocked(p.Name)
		e.Name = strings.TrimSpace(p.Name)
		if e.LastEvening != st.hf.Evenings {
			e.LastEvening = st.hf.Evenings
			e.Evenings++
		}
		e.Games++
		if slices.Contains(g.Winners, p.ID) {
			e.Wins++
		}
		if mapID != "" {
			if e.Maps == nil {
				e.Maps = map[string]int{}
			}
			e.Maps[mapID]++
		}
		for _, h := range g.History {
			if i < len(h.Conquered) {
				e.Conquered += h.Conquered[i]
				e.Kills += h.Kills[i]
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
				e.BestRambo = r.Kills
				e.BestRamboWhere, e.BestRamboWhereEn = terr[r.Territory][0], terr[r.Territory][1]
				if e.BestRamboWhere == "" {
					e.BestRamboWhere = r.Territory
				}
			}
		}
	}
	return st.saveLocked()
}

func (s *Server) handleHallOfFame(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, s.hallOfFame.snapshot(s.leaderboard.snapshot()))
}

func (s *Server) handleAdminHallOfFameReset(w http.ResponseWriter, _ *http.Request) {
	if err := s.hallOfFame.reset(); err != nil {
		s.log.Error("Ewige Bestenliste nicht gespeichert", "err", err)
		writeError(w, http.StatusInternalServerError, "Die ewige Bestenliste ließ sich nicht speichern.")
		return
	}
	s.log.Info("Ewige Bestenliste gelöscht")
	writeJSON(w, s.hallOfFame.snapshot(s.leaderboard.snapshot()))
}
