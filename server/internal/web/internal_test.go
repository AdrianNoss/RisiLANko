package web

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func internalServer(t *testing.T, password string) *httptest.Server {
	t.Helper()
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(Config{ClientDir: t.TempDir(), AdminPassword: "geheim", ServerPassword: password}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	return hs
}

func jarClient(t *testing.T) *http.Client {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	return &http.Client{Jar: jar}
}

func status(t *testing.T, c *http.Client, method, url, body string, header map[string]string) int {
	t.Helper()
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	for k, v := range header {
		req.Header.Set(k, v)
	}
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func TestInternalModeLocksServer(t *testing.T) {
	hs := internalServer(t, "lanparty")
	c := jarClient(t)

	var st map[string]bool
	res, _ := c.Get(hs.URL + "/api/server")
	_ = json.NewDecoder(res.Body).Decode(&st)
	res.Body.Close()
	if !st["internal"] || st["authorized"] {
		t.Fatalf("Status vor Anmeldung: %v", st)
	}
	for _, path := range []string{"/api/sessions", "/api/maps", "/maps/erde/map.json"} {
		if code := status(t, c, "GET", hs.URL+path, "", nil); code != http.StatusUnauthorized {
			t.Fatalf("%s ohne Anmeldung: %d", path, code)
		}
	}
	if code := status(t, c, "POST", hs.URL+"/api/sessions", `{"name":"x"}`, nil); code != http.StatusUnauthorized {
		t.Fatalf("Session anlegen ohne Anmeldung: %d", code)
	}

	// WebSocket ohne Cookie wird abgelehnt.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(hs.URL, "http")+"/ws?session=abc", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	ws := &wsClient{t: t, conn: conn}
	ws.send(map[string]any{"t": "hello"})
	if m := ws.next("denied"); m["reason"] != "server" {
		t.Fatalf("WebSocket ohne Anmeldung: %v", m)
	}

	if code := status(t, c, "POST", hs.URL+"/api/server/login", `{"password":"falsch"}`, nil); code != http.StatusForbidden {
		t.Fatalf("falsches Server-Passwort: %d", code)
	}
	if code := status(t, c, "POST", hs.URL+"/api/server/login", `{"password":"lanparty"}`, nil); code != http.StatusOK {
		t.Fatalf("richtiges Server-Passwort: %d", code)
	}
	if code := status(t, c, "GET", hs.URL+"/api/sessions", "", nil); code != http.StatusOK {
		t.Fatalf("nach Anmeldung: %d", code)
	}

	// Admin ändert das Passwort: alte Zugänge verfallen.
	admin := map[string]string{"X-Admin-Password": "geheim"}
	if code := status(t, http.DefaultClient, "POST", hs.URL+"/api/admin/server-password", `{"password":"neu"}`, admin); code != http.StatusOK {
		t.Fatalf("Passwort ändern: %d", code)
	}
	if code := status(t, c, "GET", hs.URL+"/api/sessions", "", nil); code != http.StatusUnauthorized {
		t.Fatalf("alter Zugang nach Änderung: %d", code)
	}
	// Admin schaltet den internen Modus aus.
	if code := status(t, http.DefaultClient, "POST", hs.URL+"/api/admin/server-password", `{"password":""}`, admin); code != http.StatusOK {
		t.Fatalf("Modus ausschalten: %d", code)
	}
	if code := status(t, c, "GET", hs.URL+"/api/sessions", "", nil); code != http.StatusOK {
		t.Fatalf("offener Server: %d", code)
	}
}

func TestOpenServerNeedsNoLogin(t *testing.T) {
	hs := internalServer(t, "")
	var st map[string]bool
	res, _ := http.Get(hs.URL + "/api/server")
	_ = json.NewDecoder(res.Body).Decode(&st)
	res.Body.Close()
	if st["internal"] || !st["authorized"] {
		t.Fatalf("offener Server: %v", st)
	}
	if code := status(t, http.DefaultClient, "POST", hs.URL+"/api/admin/server-password", `{"password":"x"}`, nil); code != http.StatusUnauthorized {
		t.Fatalf("Server-Passwort ohne Admin: %d", code)
	}
}
