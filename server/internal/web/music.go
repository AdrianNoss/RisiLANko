package web

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Eigene Musik: Der Admin lädt Stücke hoch, die Browser spielen sie während
// der Partie in zufälliger Reihenfolge ab. Die Dateien liegen im Musikordner
// (RISILANKO_MUSIC_DIR), die Liste mit Titeln in music.json daneben. Dateien,
// die jemand von Hand in den Ordner legt, nimmt der Server beim Start auf.

const (
	maxTrackBytes = 100 << 20 // je Datei
	maxMusicBytes = 4 << 30   // alle Stücke zusammen
	maxTracks     = 500
	maxTitleRunes = 80
	musicIndex    = "music.json"
)

// Track ist ein hochgeladenes Musikstück.
type Track struct {
	ID    string    `json:"id"`
	Title string    `json:"title"`
	File  string    `json:"file"`
	Size  int64     `json:"size"`
	Added time.Time `json:"added"`
}

type musicState struct {
	// Builtin: der eingebaute Marsch läuft zwischen den eigenen Stücken mit.
	// Ohne eigene Stücke läuft er immer.
	Builtin bool `json:"builtin"`
	// Victory: ID des Stücks, das am Partieende läuft; leer = keins.
	// Es läuft nicht in der normalen Wiedergabeliste mit.
	Victory string  `json:"victory"`
	Tracks  []Track `json:"tracks"`
}

type musicStore struct {
	dir string // leer = keine eigene Musik möglich
	mu  sync.Mutex
	st  musicState
}

// audioFormats: Dateiendung zu Content-Type. Browser spielen alle davon ab
// (FLAC und Opus in allen aktuellen Browsern).
var audioFormats = map[string]string{
	".mp3":  "audio/mpeg",
	".ogg":  "audio/ogg",
	".opus": "audio/ogg",
	".flac": "audio/flac",
	".wav":  "audio/wav",
	".m4a":  "audio/mp4",
	".aac":  "audio/aac",
	".webm": "audio/webm",
}

// sniffAudio erkennt das Format am Dateianfang und liefert die Endung, unter
// der die Datei gespeichert wird; "" = keine bekannte Audiodatei.
func sniffAudio(head []byte, name string) string {
	ext := strings.ToLower(filepath.Ext(name))
	has := func(off int, magic string) bool {
		return len(head) >= off+len(magic) && string(head[off:off+len(magic)]) == magic
	}
	switch {
	case has(0, "ID3"):
		return ".mp3"
	case has(0, "OggS"):
		if ext == ".opus" {
			return ".opus"
		}
		return ".ogg"
	case has(0, "fLaC"):
		return ".flac"
	case has(0, "RIFF") && has(8, "WAVE"):
		return ".wav"
	case has(4, "ftyp"):
		return ".m4a"
	case has(0, "\x1a\x45\xdf\xa3"):
		return ".webm"
	case len(head) >= 2 && head[0] == 0xff && head[1]&0xe0 == 0xe0:
		// MPEG-Frame: MP3 oder AAC (ADTS)
		if ext == ".aac" || head[1]&0x06 == 0 {
			return ".aac"
		}
		return ".mp3"
	}
	return ""
}

// titleFromName macht aus "03_Mein-Marsch.mp3" den Titel "03 Mein Marsch".
func titleFromName(name string) string {
	base := filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	base = strings.TrimSuffix(base, filepath.Ext(base))
	base = strings.NewReplacer("_", " ").Replace(base)
	return cleanTitle(base)
}

func cleanTitle(s string) string {
	s = strings.ToValidUTF8(s, "")
	s = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(s), " ")
	if utf8.RuneCountInString(s) > maxTitleRunes {
		s = string([]rune(s)[:maxTitleRunes])
	}
	if s == "" {
		s = "Ohne Titel"
	}
	return s
}

// openMusic lädt die Liste und nimmt von Hand abgelegte Dateien auf.
func openMusic(dir string) (*musicStore, error) {
	m := &musicStore{dir: dir, st: musicState{Builtin: true}}
	if dir == "" {
		return m, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return m, err
	}
	raw, err := os.ReadFile(filepath.Join(dir, musicIndex))
	switch {
	case err == nil:
		if err := json.Unmarshal(raw, &m.st); err != nil {
			return m, fmt.Errorf("%s: %w", musicIndex, err)
		}
	case !errors.Is(err, os.ErrNotExist):
		return m, err
	}
	// Einträge ohne Datei verwerfen, Dateien ohne Eintrag aufnehmen.
	known := map[string]bool{}
	kept := m.st.Tracks[:0]
	for _, t := range m.st.Tracks {
		info, err := os.Stat(filepath.Join(dir, filepath.Base(t.File)))
		if err != nil || info.IsDir() || t.ID == "" {
			continue
		}
		t.File = filepath.Base(t.File)
		t.Size = info.Size()
		t.Title = cleanTitle(t.Title)
		known[t.File] = true
		kept = append(kept, t)
	}
	m.st.Tracks = kept
	if m.find(m.st.Victory) < 0 {
		m.st.Victory = ""
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return m, err
	}
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || known[name] || strings.HasPrefix(name, ".") || audioFormats[strings.ToLower(filepath.Ext(name))] == "" {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		m.st.Tracks = append(m.st.Tracks, Track{ID: m.newID(), Title: titleFromName(name), File: name, Size: info.Size(), Added: info.ModTime().UTC()})
	}
	return m, m.saveLocked()
}

func (m *musicStore) newID() string {
	for {
		id := randomHex(8)
		if m.find(id) < 0 {
			return id
		}
	}
}

func (m *musicStore) find(id string) int {
	for i, t := range m.st.Tracks {
		if t.ID == id {
			return i
		}
	}
	return -1
}

// saveLocked schreibt music.json über eine Zwischendatei, damit ein Absturz
// keine halbe Liste hinterlässt.
func (m *musicStore) saveLocked() error {
	if m.dir == "" {
		return nil
	}
	raw, err := json.MarshalIndent(m.st, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(m.dir, "."+musicIndex+".tmp")
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(m.dir, musicIndex))
}

func (m *musicStore) snapshot() musicState {
	m.mu.Lock()
	defer m.mu.Unlock()
	st := musicState{Builtin: m.st.Builtin, Victory: m.st.Victory, Tracks: append([]Track{}, m.st.Tracks...)}
	sort.SliceStable(st.Tracks, func(i, j int) bool { return strings.ToLower(st.Tracks[i].Title) < strings.ToLower(st.Tracks[j].Title) })
	return st
}

// publicTrack ist, was die Spieler sehen: kein Dateiname, keine Größe.
type publicTrack struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

func (s *Server) handleMusicList(w http.ResponseWriter, _ *http.Request) {
	st := s.music.snapshot()
	tracks := []publicTrack{}
	var victory *publicTrack
	for _, t := range st.Tracks {
		if t.ID == st.Victory {
			victory = &publicTrack{ID: t.ID, Title: t.Title}
			continue
		}
		tracks = append(tracks, publicTrack{ID: t.ID, Title: t.Title})
	}
	writeJSON(w, map[string]any{"builtin": st.Builtin || len(tracks) == 0, "tracks": tracks, "victory": victory})
}

func (s *Server) handleMusicFile(w http.ResponseWriter, r *http.Request) {
	s.music.mu.Lock()
	i := s.music.find(r.PathValue("id"))
	var t Track
	if i >= 0 {
		t = s.music.st.Tracks[i]
	}
	s.music.mu.Unlock()
	if i < 0 {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(s.music.dir, filepath.Base(t.File)))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", audioFormats[strings.ToLower(filepath.Ext(t.File))])
	w.Header().Set("Cache-Control", "private, max-age=86400")
	// ServeContent beherrscht Range-Anfragen, damit der Browser spulen kann.
	http.ServeContent(w, r, "", info.ModTime(), f)
}

// handleAdminMusicUpload nimmt eine oder mehrere Dateien im Feld "file" an.
func (s *Server) handleAdminMusicUpload(w http.ResponseWriter, r *http.Request) {
	if s.music.dir == "" {
		writeError(w, http.StatusServiceUnavailable, "Kein Musikordner eingerichtet (RISILANKO_MUSIC_DIR).")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxTrackBytes+1<<20)
	mr, err := r.MultipartReader()
	if err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	var added []Track
	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			writeError(w, http.StatusBadRequest, uploadError(err))
			return
		}
		if part.FormName() != "file" {
			_ = part.Close()
			continue
		}
		t, err := s.music.store(part, part.FileName())
		_ = part.Close()
		if err != nil {
			writeError(w, http.StatusBadRequest, uploadError(err))
			return
		}
		added = append(added, t)
		s.log.Info("Musikstück hochgeladen", "titel", t.Title, "bytes", t.Size)
	}
	if len(added) == 0 {
		writeError(w, http.StatusBadRequest, "Keine Datei erhalten.")
		return
	}
	writeJSON(w, map[string]any{"added": added})
}

var errTooLarge = errors.New("too large")

func uploadError(err error) string {
	var mbe *http.MaxBytesError
	switch {
	case errors.As(err, &mbe), errors.Is(err, errTooLarge):
		return fmt.Sprintf("Die Datei ist zu groß (höchstens %d MB).", maxTrackBytes>>20)
	case errors.Is(err, errNoAudio):
		return "Das ist keine unterstützte Audiodatei (MP3, OGG, Opus, M4A, AAC, FLAC, WAV, WebM)."
	case errors.Is(err, errMusicFull):
		return "Der Musikordner ist voll. Lösche zuerst andere Stücke."
	}
	return "Hochladen fehlgeschlagen."
}

var (
	errNoAudio   = errors.New("no audio")
	errMusicFull = errors.New("music full")
)

// store schreibt einen Upload erst in eine Zwischendatei und übernimmt ihn
// nur, wenn Format und Größe stimmen.
func (m *musicStore) store(src io.Reader, name string) (Track, error) {
	head := make([]byte, 12)
	n, err := io.ReadFull(src, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		if errors.Is(err, io.EOF) {
			return Track{}, errNoAudio
		}
		return Track{}, err
	}
	head = head[:n]
	ext := sniffAudio(head, name)
	if ext == "" {
		return Track{}, errNoAudio
	}

	m.mu.Lock()
	var used int64
	for _, t := range m.st.Tracks {
		used += t.Size
	}
	full := len(m.st.Tracks) >= maxTracks
	m.mu.Unlock()
	if full {
		return Track{}, errMusicFull
	}
	limit := min(int64(maxTrackBytes), maxMusicBytes-used)
	if limit <= 0 {
		return Track{}, errMusicFull
	}

	tmp, err := os.CreateTemp(m.dir, ".upload-*")
	if err != nil {
		return Track{}, err
	}
	defer os.Remove(tmp.Name())
	size, err := io.Copy(tmp, io.LimitReader(io.MultiReader(bytes.NewReader(head), src), limit+1))
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return Track{}, err
	}
	if size > limit {
		if limit < maxTrackBytes {
			return Track{}, errMusicFull
		}
		return Track{}, errTooLarge
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	t := Track{ID: m.newID(), Title: titleFromName(name), Size: size, Added: time.Now().UTC()}
	t.File = t.ID + ext
	if err := os.Rename(tmp.Name(), filepath.Join(m.dir, t.File)); err != nil {
		return Track{}, err
	}
	m.st.Tracks = append(m.st.Tracks, t)
	if err := m.saveLocked(); err != nil {
		m.st.Tracks = m.st.Tracks[:len(m.st.Tracks)-1]
		_ = os.Remove(filepath.Join(m.dir, t.File))
		return Track{}, err
	}
	return t, nil
}

func (s *Server) handleAdminMusicRename(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title string `json:"title"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	m := s.music
	m.mu.Lock()
	defer m.mu.Unlock()
	i := m.find(r.PathValue("id"))
	if i < 0 {
		writeError(w, http.StatusNotFound, "Dieses Stück gibt es nicht mehr.")
		return
	}
	old := m.st.Tracks[i].Title
	m.st.Tracks[i].Title = cleanTitle(req.Title)
	if err := m.saveLocked(); err != nil {
		m.st.Tracks[i].Title = old
		writeError(w, http.StatusInternalServerError, "Speichern fehlgeschlagen.")
		return
	}
	writeJSON(w, m.st.Tracks[i])
}

func (s *Server) handleAdminMusicDelete(w http.ResponseWriter, r *http.Request) {
	m := s.music
	m.mu.Lock()
	defer m.mu.Unlock()
	i := m.find(r.PathValue("id"))
	if i < 0 {
		writeError(w, http.StatusNotFound, "Dieses Stück gibt es nicht mehr.")
		return
	}
	t := m.st.Tracks[i]
	victory := m.st.Victory
	m.st.Tracks = append(m.st.Tracks[:i], m.st.Tracks[i+1:]...)
	if victory == t.ID {
		m.st.Victory = ""
	}
	if err := m.saveLocked(); err != nil {
		m.st.Tracks = append(m.st.Tracks[:i], append([]Track{t}, m.st.Tracks[i:]...)...)
		m.st.Victory = victory
		writeError(w, http.StatusInternalServerError, "Löschen fehlgeschlagen.")
		return
	}
	if err := os.Remove(filepath.Join(m.dir, filepath.Base(t.File))); err != nil && !errors.Is(err, os.ErrNotExist) {
		s.log.Warn("Musikdatei nicht gelöscht", "datei", t.File, "err", err)
	}
	s.log.Info("Musikstück gelöscht", "titel", t.Title)
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *Server) handleAdminMusicSettings(w http.ResponseWriter, r *http.Request) {
	// Felder ohne Angabe bleiben, wie sie sind.
	var req struct {
		Builtin *bool   `json:"builtin"`
		Victory *string `json:"victory"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Ungültige Anfrage.")
		return
	}
	m := s.music
	m.mu.Lock()
	defer m.mu.Unlock()
	if req.Victory != nil && *req.Victory != "" && m.find(*req.Victory) < 0 {
		writeError(w, http.StatusNotFound, "Dieses Stück gibt es nicht mehr.")
		return
	}
	old := m.st
	if req.Builtin != nil {
		m.st.Builtin = *req.Builtin
	}
	if req.Victory != nil {
		m.st.Victory = *req.Victory
	}
	if err := m.saveLocked(); err != nil {
		m.st.Builtin, m.st.Victory = old.Builtin, old.Victory
		writeError(w, http.StatusInternalServerError, "Speichern fehlgeschlagen.")
		return
	}
	writeJSON(w, map[string]any{"builtin": m.st.Builtin, "victory": m.st.Victory})
}

// adminMusic ist der Musikteil der Admin-Übersicht.
func (s *Server) adminMusic() map[string]any {
	st := s.music.snapshot()
	var used int64
	for _, t := range st.Tracks {
		used += t.Size
	}
	return map[string]any{
		"enabled":    s.music.dir != "",
		"builtin":    st.Builtin,
		"victory":    st.Victory,
		"tracks":     nonNil(st.Tracks),
		"maxTrackMB": maxTrackBytes >> 20,
		"usedBytes":  used,
		"limitBytes": int64(maxMusicBytes),
	}
}
