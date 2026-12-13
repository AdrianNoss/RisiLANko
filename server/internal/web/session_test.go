package web

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func listSessions(t *testing.T, ts *testSrv) []map[string]any {
	t.Helper()
	res, err := http.Get(ts.URL + "/api/sessions")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out []map[string]any
	_ = json.NewDecoder(res.Body).Decode(&out)
	return out
}

func TestPasswordProtectedSession(t *testing.T) {
	ts := testServer(t)
	s := createSession(t, ts, "  Geheime   Runde ", "pferd")

	// Liste zeigt die Session mit Schloss, ohne Schlüssel.
	var found map[string]any
	for _, info := range listSessions(t, ts) {
		if info["id"] == s["id"] {
			found = info
		}
		if _, leak := info["access"]; leak {
			t.Fatal("Liste verrät den Zugangsschlüssel")
		}
	}
	if found == nil || found["locked"] != true || found["name"] != "Geheime Runde" {
		t.Fatalf("Session in der Liste: %v", found)
	}

	// Ohne Schlüssel abgewiesen.
	c := dialSession(t, ts, s["id"], "", "")
	if m := c.next("denied"); m["reason"] != "password" {
		t.Fatalf("ohne Passwort: %v", m)
	}

	// Falsches Passwort.
	access := func(pw string) (int, map[string]string) {
		res, err := http.Post(ts.URL+"/api/sessions/"+s["id"]+"/access", "application/json", strings.NewReader(`{"password":"`+pw+`"}`))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var out map[string]string
		_ = json.NewDecoder(res.Body).Decode(&out)
		return res.StatusCode, out
	}
	if code, _ := access("esel"); code != http.StatusForbidden {
		t.Fatalf("falsches Passwort: %d", code)
	}
	code, out := access("pferd")
	if code != http.StatusOK || out["access"] != s["access"] {
		t.Fatalf("richtiges Passwort: %d %v", code, out)
	}

	ok := dialSession(t, ts, s["id"], out["access"], "")
	if w := ok.next("welcome"); w["session"].(map[string]any)["name"] != "Geheime Runde" {
		t.Fatalf("welcome: %v", w)
	}
}

func TestUnknownSessionDenied(t *testing.T) {
	ts := testServer(t)
	c := dialSession(t, ts, "gibtsnicht", "", "")
	if m := c.next("denied"); m["reason"] != "missing" {
		t.Fatalf("unbekannte Session: %v", m)
	}
}

func TestSessionsAreSeparate(t *testing.T) {
	ts := testServer(t)
	other := createSession(t, ts, "Zweite", "")
	a := dial(t, ts, "")
	a.next("welcome")
	a.send(map[string]any{"t": "join", "name": "Anna"})
	b := dialSession(t, ts, other["id"], "", "")
	b.next("welcome")
	b.send(map[string]any{"t": "join", "name": "Ben"})
	b.send(map[string]any{"t": "chat", "text": "nur hier"})
	if m := b.next("chat"); m["text"] != "nur hier" {
		t.Fatalf("eigene Nachricht: %v", m)
	}
	// Anna sieht in ihrer Lobby nur sich selbst und keine fremde Feldpost.
	a.send(map[string]any{"t": "chat", "text": "hallo"})
	if m := a.next("chat"); m["text"] != "hallo" {
		t.Fatalf("Anna bekam fremde Feldpost: %v", m)
	}
	// Zwei Sessions in der Liste.
	if n := len(listSessions(t, ts)); n != 2 {
		t.Fatalf("%d Sessions statt 2", n)
	}
}

func TestSessionLimitAndValidation(t *testing.T) {
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(Config{ClientDir: t.TempDir(), AdminPassword: "geheim", MaxSessions: 2}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	post := func(body string) int {
		res, err := http.Post(hs.URL+"/api/sessions", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if code := post(`{"name":"` + strings.Repeat("x", 41) + `"}`); code != http.StatusBadRequest {
		t.Fatalf("zu langer Name: %d", code)
	}
	if code := post(`{"name":"a","password":"` + strings.Repeat("x", 65) + `"}`); code != http.StatusBadRequest {
		t.Fatalf("zu langes Passwort: %d", code)
	}
	if post(`{"name":""}`) != http.StatusOK || post(`{"name":"b"}`) != http.StatusOK {
		t.Fatal("zwei Sessions sollten gehen")
	}
	if code := post(`{"name":"c"}`); code != http.StatusConflict {
		t.Fatalf("dritte Session über dem Limit: %d", code)
	}
	// Leerer Name bekommt einen Standardnamen.
	for _, r := range s.roomList() {
		if r.name == "" {
			t.Fatal("Session ohne Namen")
		}
	}
}

func TestIdleSessionsAreSwept(t *testing.T) {
	maps, rejected, _ := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	s := New(Config{ClientDir: t.TempDir(), SessionIdle: time.Minute}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	srv := &testSrv{Server: hs}
	keep := createSession(t, srv, "Belegt", "")
	createSession(t, srv, "Leer", "")
	c := dialSession(t, srv, keep["id"], "", "")
	c.next("welcome")

	s.sweep(time.Now()) // noch nicht lange genug leer
	if n := len(s.roomList()); n != 2 {
		t.Fatalf("%d Sessions nach frühem Aufräumen", n)
	}
	s.sweep(time.Now().Add(2 * time.Minute))
	list := s.roomList()
	if len(list) != 1 || list[0].id != keep["id"] {
		t.Fatalf("nach dem Aufräumen: %d Sessions", len(list))
	}
}

func TestEmptyLobbyClosesQuickly(t *testing.T) {
	maps, rejected, _ := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	s := New(Config{ClientDir: t.TempDir(), SessionIdle: 30 * time.Minute, LobbyGrace: time.Minute}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	srv := &testSrv{Server: hs}
	lobbyID := createSession(t, srv, "Lobby", "")["id"]
	gameID := createSession(t, srv, "Partie", "")["id"]
	freshID := createSession(t, srv, "Neu", "")["id"]

	// Alle haben Lobby und Partie verlassen, in "Neu" war noch niemand.
	left := time.Now()
	for _, id := range []string{lobbyID, gameID} {
		r := s.room(id)
		r.mu.Lock()
		r.everJoined = true
		r.idleSince = left
		r.mu.Unlock()
	}
	s.room(gameID).lobby.SetInGame(true)

	s.sweep(left.Add(30 * time.Second)) // Neuladen der Seite überbrücken
	if n := len(s.roomList()); n != 3 {
		t.Fatalf("%d Sessions nach 30 s", n)
	}
	s.sweep(left.Add(90 * time.Second))
	if s.room(lobbyID) != nil {
		t.Fatal("leere Lobby sollte geschlossen sein")
	}
	if s.room(gameID) == nil {
		t.Fatal("laufende Partie muss auf den Wiedereinstieg warten")
	}
	if s.room(freshID) == nil {
		t.Fatal("neue Session, in der noch niemand war, sollte bleiben")
	}
}

func TestLobbyStaysWhileSomeoneIsConnected(t *testing.T) {
	maps, rejected, _ := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	s := New(Config{ClientDir: t.TempDir(), LobbyGrace: time.Minute}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	srv := &testSrv{Server: hs}
	id := createSession(t, srv, "Belegt", "")["id"]
	c := dialSession(t, srv, id, "", "")
	c.next("welcome")
	s.sweep(time.Now().Add(time.Hour))
	if s.room(id) == nil {
		t.Fatal("Session mit Besuch wurde geschlossen")
	}
}

func TestAdminDeleteSession(t *testing.T) {
	ts := testServer(t)
	c := dial(t, ts, "")
	c.next("welcome")
	req, _ := http.NewRequest("DELETE", ts.URL+"/api/admin/sessions/"+ts.session, nil)
	req.Header.Set("X-Admin-Password", "geheim")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("Löschen: %s", res.Status)
	}
	if m := c.next("denied"); m["reason"] != "closed" {
		t.Fatalf("Spieler sollte erfahren, dass die Session zu ist: %v", m)
	}
	if n := len(listSessions(t, ts)); n != 0 {
		t.Fatalf("%d Sessions nach dem Löschen", n)
	}
}
