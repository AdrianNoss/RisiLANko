package web

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"sync"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// Karten: eingebaute aus dem Kartenordner (RISILANKO_MAPS_DIR) und im
// Admin-Panel hochgeladene im Datenordner (data/maps). Gesperrte Karten
// fehlen in der Lobby, bleiben aber abrufbar, damit laufende Partien weiter
// ihre Grafik bekommen.

const (
	maxMapUpload = 10 << 20
	// Obergrenze je entpackter Datei, gegen gepackte Riesendateien
	maxMapFile = 20 << 20
)

var (
	mapIDPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,39}$`)
	// Skripte haben in einer Kartengrafik nichts verloren.
	svgActive = regexp.MustCompile(`(?i)<script|<foreignobject|\son[a-z]+\s*=|javascript:`)
)

type mapStore struct {
	mu       sync.RWMutex
	maps     map[string]*gamemap.Loaded
	uploaded map[string]bool
	disabled map[string]bool
	def      string
	rejected []gamemap.Rejected
	dir      string // Ordner für hochgeladene Karten, leer = nur im Speicher
}

// MapInfo ist eine Karte im Admin-Panel.
type MapInfo struct {
	gamemap.Summary
	Enabled  bool `json:"enabled"`
	Uploaded bool `json:"uploaded"`
	Default  bool `json:"default"`
	InUse    bool `json:"inUse"`
}

func newMapStore(builtin map[string]*gamemap.Loaded, rejected []gamemap.Rejected, dataDir string) (*mapStore, error) {
	st := &mapStore{maps: map[string]*gamemap.Loaded{}, uploaded: map[string]bool{}, disabled: map[string]bool{}, rejected: rejected}
	for id, l := range builtin {
		st.maps[id] = l
	}
	var err error
	if dataDir != "" {
		st.dir = filepath.Join(dataDir, "maps")
		if err = os.MkdirAll(st.dir, 0o755); err != nil {
			st.dir = ""
		} else {
			var up map[string]*gamemap.Loaded
			var rej []gamemap.Rejected
			up, rej, err = gamemap.LoadAll(st.dir)
			for _, r := range rej {
				r.Folder = "data/maps/" + r.Folder
				st.rejected = append(st.rejected, r)
			}
			for id, l := range up {
				if _, dup := st.maps[id]; dup {
					st.rejected = append(st.rejected, gamemap.Rejected{Folder: "data/maps/" + id, Problems: []string{fmt.Sprintf(`Karten-id "%s" ist schon vergeben.`, id)}})
					continue
				}
				st.maps[id] = l
				st.uploaded[id] = true
			}
		}
	}
	if _, ok := st.maps["erde"]; ok {
		st.def = "erde"
	} else if all := st.summaries(false); len(all) > 0 {
		st.def = all[0].ID
	}
	return st, err
}

func (st *mapStore) get(id string) (*gamemap.Loaded, bool) {
	st.mu.RLock()
	defer st.mu.RUnlock()
	l, ok := st.maps[id]
	return l, ok
}

func (st *mapStore) defaultID() string {
	st.mu.RLock()
	defer st.mu.RUnlock()
	return st.def
}

// summaries liefert die Karten nach Namen sortiert; enabledOnly lässt
// gesperrte weg (Lobby).
func (st *mapStore) summaries(enabledOnly bool) []gamemap.Summary {
	st.mu.RLock()
	defer st.mu.RUnlock()
	list := make([]gamemap.Summary, 0, len(st.maps))
	for id, l := range st.maps {
		if enabledOnly && st.disabled[id] {
			continue
		}
		list = append(list, l.Map.Summary())
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Name < list[j].Name })
	return list
}

func (st *mapStore) enabledSummaries() []gamemap.Summary { return st.summaries(true) }

func (st *mapStore) adminList(inUse map[string]bool) ([]MapInfo, []gamemap.Rejected) {
	sums := st.summaries(false)
	st.mu.RLock()
	defer st.mu.RUnlock()
	list := make([]MapInfo, len(sums))
	for i, m := range sums {
		list[i] = MapInfo{Summary: m, Enabled: !st.disabled[m.ID], Uploaded: st.uploaded[m.ID], Default: st.def == m.ID, InUse: inUse[m.ID]}
	}
	return list, nonNil(append([]gamemap.Rejected{}, st.rejected...))
}

// restore übernimmt gespeicherte Freigaben und Standardkarte; Unbekanntes
// wird übergangen.
func (st *mapStore) restore(disabled []string, def string) {
	st.mu.Lock()
	defer st.mu.Unlock()
	for _, id := range disabled {
		if _, ok := st.maps[id]; ok && id != def {
			st.disabled[id] = true
		}
	}
	if _, ok := st.maps[def]; ok && !st.disabled[def] {
		st.def = def
	}
	if st.disabled[st.def] {
		delete(st.disabled, st.def)
	}
}

// saved liefert die Freigaben und die Standardkarte für die Einstellungsdatei.
func (st *mapStore) saved() ([]string, string) {
	st.mu.RLock()
	defer st.mu.RUnlock()
	off := make([]string, 0, len(st.disabled))
	for id := range st.disabled {
		off = append(off, id)
	}
	sort.Strings(off)
	return off, st.def
}

func (st *mapStore) setEnabled(id string, on bool) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	if _, ok := st.maps[id]; !ok {
		return errors.New("Diese Karte gibt es nicht.")
	}
	if !on && st.def == id {
		return errors.New("Die Standardkarte kann nicht gesperrt werden. Bitte zuerst eine andere Standardkarte wählen.")
	}
	if on {
		delete(st.disabled, id)
	} else {
		st.disabled[id] = true
	}
	return nil
}

func (st *mapStore) setDefault(id string) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	if _, ok := st.maps[id]; !ok {
		return errors.New("Diese Karte gibt es nicht.")
	}
	if st.disabled[id] {
		return errors.New("Eine gesperrte Karte kann nicht Standardkarte sein.")
	}
	st.def = id
	return nil
}

// add prüft eine hochgeladene Karte und legt sie ab.
func (st *mapStore) add(jsonData, svg []byte) (*gamemap.Loaded, error) {
	return st.put(jsonData, svg, nil)
}

// put legt eine Karte ab. Mit replace darf eine hochgeladene Karte gleicher
// id ersetzt werden, sofern replace(id) zustimmt (keine laufende Partie).
func (st *mapStore) put(jsonData, svg []byte, replace func(id string) error) (*gamemap.Loaded, error) {
	if svgActive.Match(svg) {
		return nil, errors.New("Die Kartengrafik enthält Skripte oder Ereignis-Attribute. Bitte eine reine SVG-Grafik hochladen.")
	}
	m, err := gamemap.Parse(jsonData, gamemap.SVGIDs(svg))
	if err != nil {
		return nil, err
	}
	if !mapIDPattern.MatchString(m.ID) {
		return nil, errors.New("Die Karten-id darf nur Kleinbuchstaben, Ziffern, - und _ enthalten (höchstens 40 Zeichen).")
	}
	// Vor der Sperre prüfen: replace fragt die Räume ab, und die sperren
	// ihrerseits beim Partiestart den Kartenspeicher.
	if _, exists := st.get(m.ID); exists && replace != nil {
		if err := replace(m.ID); err != nil {
			return nil, err
		}
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	if _, dup := st.maps[m.ID]; dup {
		switch {
		case replace == nil:
			return nil, fmt.Errorf(`Karten-id "%s" ist schon vergeben.`, m.ID)
		case !st.uploaded[m.ID]:
			return nil, fmt.Errorf(`"%s" ist eine eingebaute Karte. Bitte unter einer neuen id speichern.`, m.ID)
		}
	}
	if st.dir != "" {
		dir := filepath.Join(st.dir, m.ID)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, errors.New("Die Karte konnte nicht gespeichert werden.")
		}
		if os.WriteFile(filepath.Join(dir, "map.json"), jsonData, 0o644) != nil || os.WriteFile(filepath.Join(dir, "map.svg"), svg, 0o644) != nil {
			_ = os.RemoveAll(dir)
			return nil, errors.New("Die Karte konnte nicht gespeichert werden.")
		}
	}
	l := &gamemap.Loaded{Map: m, SVG: svg}
	st.maps[m.ID] = l
	st.uploaded[m.ID] = true
	return l, nil
}

func (st *mapStore) remove(id string) error {
	st.mu.Lock()
	defer st.mu.Unlock()
	if _, ok := st.maps[id]; !ok {
		return errors.New("Diese Karte gibt es nicht.")
	}
	if !st.uploaded[id] {
		return errors.New("Eingebaute Karten lassen sich nicht löschen, nur sperren.")
	}
	if st.def == id {
		return errors.New("Die Standardkarte kann nicht gelöscht werden. Bitte zuerst eine andere Standardkarte wählen.")
	}
	if st.dir != "" {
		if err := os.RemoveAll(filepath.Join(st.dir, id)); err != nil {
			return errors.New("Die Karte konnte nicht gelöscht werden.")
		}
	}
	delete(st.maps, id)
	delete(st.uploaded, id)
	delete(st.disabled, id)
	return nil
}

// readMapZip holt map.json und map.svg aus einem ZIP. Die Dateien dürfen in
// einem Unterordner liegen, aber nur je einmal vorkommen.
func readMapZip(data []byte) (jsonData, svg []byte, err error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, nil, errors.New("Die Datei ist kein gültiges ZIP-Archiv.")
	}
	for _, f := range zr.File {
		if f.FileInfo().IsDir() {
			continue
		}
		var target *[]byte
		switch path.Base(f.Name) {
		case "map.json":
			target = &jsonData
		case "map.svg":
			target = &svg
		default:
			continue
		}
		if *target != nil {
			return nil, nil, fmt.Errorf("%s kommt im Archiv mehrfach vor.", path.Base(f.Name))
		}
		rc, err := f.Open()
		if err != nil {
			return nil, nil, errors.New("Das ZIP-Archiv ist beschädigt.")
		}
		b, err := io.ReadAll(io.LimitReader(rc, maxMapFile+1))
		rc.Close()
		if err != nil {
			return nil, nil, errors.New("Das ZIP-Archiv ist beschädigt.")
		}
		if len(b) > maxMapFile {
			return nil, nil, fmt.Errorf("%s ist entpackt größer als %d MB.", path.Base(f.Name), maxMapFile>>20)
		}
		*target = b
	}
	if jsonData == nil || svg == nil {
		return nil, nil, errors.New("Im Archiv fehlen map.json oder map.svg.")
	}
	return jsonData, svg, nil
}

// --- HTTP ---

// mapsInUse liefert die Karten, auf denen gerade gespielt wird.
func (s *Server) mapsInUse() map[string]bool {
	used := map[string]bool{}
	for _, r := range s.roomList() {
		if id := r.gameMapID(); id != "" {
			used[id] = true
		}
	}
	return used
}

// mapsChanged sagt allen Lobbys Bescheid und speichert die Freigaben.
func (s *Server) mapsChanged() {
	def := s.maps.defaultID()
	s.mu.Lock()
	s.defaultMap = def
	s.mu.Unlock()
	for _, r := range s.roomList() {
		r.lobby.MapsChanged(def)
		r.broadcastLobby()
	}
	s.saveConfig()
}

func (s *Server) handleAdminMapUpload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxMapUpload+64<<10)
	file, _, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("Bitte ein ZIP-Archiv mit map.json und map.svg wählen (höchstens %d MB).", maxMapUpload>>20))
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxMapUpload+1))
	if err != nil || len(data) > maxMapUpload {
		writeError(w, http.StatusBadRequest, fmt.Sprintf("Das Archiv ist größer als %d MB.", maxMapUpload>>20))
		return
	}
	jsonData, svg, err := readMapZip(data)
	if err == nil {
		var l *gamemap.Loaded
		if l, err = s.maps.add(jsonData, svg); err == nil {
			s.log.Info("Karte hochgeladen", "id", l.Map.ID, "name", l.Map.Name, "gebiete", len(l.Map.Territories))
			s.mapsChanged()
			writeJSON(w, l.Map.Summary())
			return
		}
	}
	var ve *gamemap.ValidationError
	if errors.As(err, &ve) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadRequest)
		_ = jsonEncode(w, map[string]any{"error": "Die Karte ist fehlerhaft.", "problems": ve.Problems})
		return
	}
	writeError(w, http.StatusBadRequest, err.Error())
}

type mapPatch struct {
	Enabled *bool `json:"enabled"`
	Default bool  `json:"default"`
}

func (s *Server) handleAdminMapPatch(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var p mapPatch
	if err := decodeStrict(w, r, &p, 1024); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	var err error
	if p.Enabled != nil && *p.Enabled {
		err = s.maps.setEnabled(id, true)
	}
	if err == nil && p.Default {
		err = s.maps.setDefault(id)
	}
	if err == nil && p.Enabled != nil && !*p.Enabled {
		if !*p.Enabled && s.mapsInUse()[id] {
			err = errors.New("Auf dieser Karte wird gerade gespielt. Sie kann erst danach gesperrt werden.")
		} else {
			err = s.maps.setEnabled(id, false)
		}
	}
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	s.log.Info("Karte geändert", "id", id, "standard", p.Default, "freigabe", p.Enabled)
	s.mapsChanged()
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) handleAdminMapDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var err error
	if s.mapsInUse()[id] {
		err = errors.New("Auf dieser Karte wird gerade gespielt. Sie kann erst danach gelöscht werden.")
	} else {
		err = s.maps.remove(id)
	}
	if err != nil {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	s.log.Info("Karte gelöscht", "id", id)
	s.mapsChanged()
	writeJSON(w, map[string]bool{"ok": true})
}

// handleAdminMapSVG liefert die Grafik fürs Vorschaubild, auch im internen
// Modus ohne Server-Cookie.
func (s *Server) handleAdminMapSVG(w http.ResponseWriter, r *http.Request) {
	l, ok := s.maps.get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	writeSVG(w, l.SVG)
}

// writeSVG liefert eine Kartengrafik; die Richtlinie verhindert Skripte,
// falls jemand die Datei direkt öffnet.
func writeSVG(w http.ResponseWriter, svg []byte) {
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:")
	_, _ = w.Write(svg)
}

func jsonEncode(w io.Writer, v any) error { return json.NewEncoder(w).Encode(v) }

// decodeStrict liest höchstens limit Bytes JSON ohne unbekannte Felder.
func decodeStrict(w http.ResponseWriter, r *http.Request, v any, limit int64) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
	dec.DisallowUnknownFields()
	return dec.Decode(v)
}

// --- Karteneditor ---

type editorRequest struct {
	Map json.RawMessage `json:"map"`
	SVG string          `json:"svg"`
	// vorhandene hochgeladene Karte gleicher id ersetzen
	Replace bool `json:"replace"`
}

func (s *Server) readEditorRequest(w http.ResponseWriter, r *http.Request) (editorRequest, error) {
	var req editorRequest
	if err := decodeStrict(w, r, &req, maxMapFile+maxMapFile/2); err != nil {
		return req, errors.New("Ungültige Anfrage.")
	}
	if len(req.SVG) > maxMapFile {
		return req, fmt.Errorf("Die Kartengrafik ist größer als %d MB.", maxMapFile>>20)
	}
	return req, nil
}

// handleAdminEditorCheck prüft eine Karte aus dem Editor, ohne sie zu speichern.
func (s *Server) handleAdminEditorCheck(w http.ResponseWriter, r *http.Request) {
	req, err := s.readEditorRequest(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	problems := []string{}
	if svgActive.MatchString(req.SVG) {
		problems = append(problems, "Die Kartengrafik enthält Skripte oder Ereignis-Attribute. Bitte eine reine SVG-Grafik hochladen.")
	}
	if _, err := gamemap.Parse(req.Map, gamemap.SVGIDs([]byte(req.SVG))); err != nil {
		var ve *gamemap.ValidationError
		if errors.As(err, &ve) {
			problems = append(problems, ve.Problems...)
		} else {
			problems = append(problems, err.Error())
		}
	}
	writeJSON(w, map[string]any{"problems": problems})
}

// handleAdminEditorSave speichert eine Karte aus dem Editor.
func (s *Server) handleAdminEditorSave(w http.ResponseWriter, r *http.Request) {
	req, err := s.readEditorRequest(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var replace func(string) error
	if req.Replace {
		replace = func(id string) error {
			if s.mapsInUse()[id] {
				return errors.New("Auf dieser Karte wird gerade gespielt. Sie kann erst danach ersetzt werden.")
			}
			return nil
		}
	}
	l, err := s.maps.put(req.Map, []byte(req.SVG), replace)
	if err != nil {
		var ve *gamemap.ValidationError
		if errors.As(err, &ve) {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusBadRequest)
			_ = jsonEncode(w, map[string]any{"error": "Die Karte ist fehlerhaft.", "problems": ve.Problems})
			return
		}
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.log.Info("Karte im Editor gespeichert", "id", l.Map.ID, "name", l.Map.Name, "gebiete", len(l.Map.Territories), "ersetzt", req.Replace)
	s.mapsChanged()
	writeJSON(w, l.Map.Summary())
}

// handleAdminMapJSON liefert die Kartendaten für den Editor, auch im
// internen Modus ohne Server-Cookie.
func (s *Server) handleAdminMapJSON(w http.ResponseWriter, r *http.Request) {
	l, ok := s.maps.get(r.PathValue("id"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	writeJSON(w, l.Map)
}
