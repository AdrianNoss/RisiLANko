package web

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func musicServer(t *testing.T, dir string) *httptest.Server {
	t.Helper()
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(Config{ClientDir: t.TempDir(), AdminPassword: "geheim", MusicDir: dir}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	return hs
}

func upload(t *testing.T, url, name string, data []byte) (int, map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", name)
	_, _ = fw.Write(data)
	_ = mw.Close()
	req, _ := http.NewRequest("POST", url+"/api/admin/music", &buf)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("X-Admin-Password", "geheim")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	_ = json.NewDecoder(res.Body).Decode(&out)
	return res.StatusCode, out
}

type musicList struct {
	Builtin bool          `json:"builtin"`
	Tracks  []publicTrack `json:"tracks"`
	Victory *publicTrack  `json:"victory"`
}

func getMusic(t *testing.T, url string) musicList {
	t.Helper()
	res, err := http.Get(url + "/api/music")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var l musicList
	_ = json.NewDecoder(res.Body).Decode(&l)
	return l
}

func adminCall(t *testing.T, method, url, body string) int {
	t.Helper()
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	req.Header.Set("X-Admin-Password", "geheim")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

var fakeMP3 = append([]byte("ID3\x04\x00\x00\x00\x00\x00\x00"), bytes.Repeat([]byte{0xff, 0xfb, 0x90, 0x00}, 100)...)

func TestMusicUploadPlayRenameDelete(t *testing.T) {
	dir := t.TempDir()
	hs := musicServer(t, dir)

	if l := getMusic(t, hs.URL); !l.Builtin || len(l.Tracks) != 0 {
		t.Fatalf("ohne Stücke: %+v", l)
	}
	code, out := upload(t, hs.URL, "Mein_Marsch.mp3", fakeMP3)
	if code != http.StatusOK {
		t.Fatalf("Upload: %d %v", code, out)
	}
	l := getMusic(t, hs.URL)
	if len(l.Tracks) != 1 || l.Tracks[0].Title != "Mein Marsch" {
		t.Fatalf("Liste: %+v", l)
	}
	id := l.Tracks[0].ID

	// Abspielen mit Range-Anfrage
	req, _ := http.NewRequest("GET", hs.URL+"/music/"+id, nil)
	req.Header.Set("Range", "bytes=0-2")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != http.StatusPartialContent || string(body) != "ID3" || res.Header.Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("Datei: %d %q %s", res.StatusCode, body, res.Header.Get("Content-Type"))
	}

	if c := adminCall(t, "PATCH", hs.URL+"/api/admin/music/"+id, `{"title":"  Neuer\nTitel "}`); c != http.StatusOK {
		t.Fatalf("Umbenennen: %d", c)
	}
	if l := getMusic(t, hs.URL); l.Tracks[0].Title != "NeuerTitel" {
		t.Fatalf("Titel: %q", l.Tracks[0].Title)
	}

	// Liste bleibt nach Neustart erhalten, Marsch abschaltbar
	if c := adminCall(t, "POST", hs.URL+"/api/admin/music-settings", `{"builtin":false}`); c != http.StatusOK {
		t.Fatalf("Einstellung: %d", c)
	}
	hs2 := musicServer(t, dir)
	if l := getMusic(t, hs2.URL); l.Builtin || len(l.Tracks) != 1 || l.Tracks[0].ID != id {
		t.Fatalf("nach Neustart: %+v", l)
	}

	if c := adminCall(t, "DELETE", hs.URL+"/api/admin/music/"+id, ""); c != http.StatusOK {
		t.Fatalf("Löschen: %d", c)
	}
	if l := getMusic(t, hs.URL); len(l.Tracks) != 0 || !l.Builtin {
		t.Fatalf("nach Löschen: %+v", l)
	}
	files, _ := os.ReadDir(dir)
	for _, f := range files {
		if f.Name() != musicIndex {
			t.Errorf("Datei übrig: %s", f.Name())
		}
	}
}

func TestMusicRejectsNonAudioAndNeedsAdmin(t *testing.T) {
	hs := musicServer(t, t.TempDir())
	if code, _ := upload(t, hs.URL, "virus.mp3", []byte("MZ\x90\x00 kein Ton")); code != http.StatusBadRequest {
		t.Fatalf("Nicht-Audio angenommen: %d", code)
	}
	req, _ := http.NewRequest("POST", hs.URL+"/api/admin/music", strings.NewReader(""))
	res, _ := http.DefaultClient.Do(req)
	res.Body.Close()
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("ohne Admin: %d", res.StatusCode)
	}
	if res, _ := http.Get(hs.URL + "/music/../../etc/passwd"); res.StatusCode != http.StatusNotFound {
		t.Fatalf("Pfad: %d", res.StatusCode)
	}
}

func TestMusicPicksUpFilesInFolder(t *testing.T) {
	dir := t.TempDir()
	_ = os.WriteFile(filepath.Join(dir, "Alte_Weise.ogg"), []byte("OggS..."), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "notiz.txt"), []byte("x"), 0o644)
	hs := musicServer(t, dir)
	l := getMusic(t, hs.URL)
	if len(l.Tracks) != 1 || l.Tracks[0].Title != "Alte Weise" {
		t.Fatalf("Ordner: %+v", l)
	}
}

func TestMusicDisabledWithoutDir(t *testing.T) {
	hs := musicServer(t, "")
	if code, _ := upload(t, hs.URL, "a.mp3", fakeMP3); code != http.StatusServiceUnavailable {
		t.Fatalf("ohne Ordner: %d", code)
	}
}

func TestSniffAudio(t *testing.T) {
	for _, c := range []struct {
		head, name, want string
	}{
		{"ID3\x03", "x.mp3", ".mp3"},
		{"\xff\xfb\x90", "x.mp3", ".mp3"},
		{"\xff\xf1\x50", "x.aac", ".aac"},
		{"OggS", "x.opus", ".opus"},
		{"OggS", "x.ogg", ".ogg"},
		{"fLaC", "x", ".flac"},
		{"RIFF\x00\x00\x00\x00WAVE", "x", ".wav"},
		{"\x00\x00\x00\x20ftypM4A ", "x", ".m4a"},
		{"\x1a\x45\xdf\xa3", "x", ".webm"},
		{"<html>", "x.mp3", ""},
	} {
		if got := sniffAudio([]byte(c.head), c.name); got != c.want {
			t.Errorf("%q %s: %q, erwartet %q", c.head, c.name, got, c.want)
		}
	}
}

func TestMusicVictorySong(t *testing.T) {
	dir := t.TempDir()
	hs := musicServer(t, dir)
	for _, name := range []string{"Sieg.mp3", "Lager.mp3"} {
		if code, out := upload(t, hs.URL, name, fakeMP3); code != http.StatusOK {
			t.Fatalf("Upload: %d %v", code, out)
		}
	}
	var sieg string
	for _, tr := range getMusic(t, hs.URL).Tracks {
		if tr.Title == "Sieg" {
			sieg = tr.ID
		}
	}
	if c := adminCall(t, "POST", hs.URL+"/api/admin/music-settings", `{"victory":"gibtsnicht"}`); c != http.StatusNotFound {
		t.Fatalf("unbekanntes Stück: %d", c)
	}
	if c := adminCall(t, "POST", hs.URL+"/api/admin/music-settings", `{"victory":"`+sieg+`"}`); c != http.StatusOK {
		t.Fatalf("Siegesmusik: %d", c)
	}
	l := getMusic(t, hs.URL)
	// Die Siegesmusik läuft nicht in der normalen Liste mit; der Marsch-Schalter bleibt unberührt.
	if l.Victory == nil || l.Victory.ID != sieg || len(l.Tracks) != 1 || l.Tracks[0].Title != "Lager" || !l.Builtin {
		t.Fatalf("Liste: %+v", l)
	}
	if l := getMusic(t, musicServer(t, dir).URL); l.Victory == nil || l.Victory.ID != sieg {
		t.Fatalf("nach Neustart: %+v", l)
	}
	if c := adminCall(t, "DELETE", hs.URL+"/api/admin/music/"+sieg, ""); c != http.StatusOK {
		t.Fatalf("Löschen: %d", c)
	}
	if l := getMusic(t, hs.URL); l.Victory != nil {
		t.Fatalf("Siegesmusik nach Löschen: %+v", l.Victory)
	}
}
