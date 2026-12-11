package web

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func testServer(t *testing.T) *httptest.Server {
	t.Helper()
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	clientDir := t.TempDir()
	_ = os.WriteFile(filepath.Join(clientDir, "index.html"), []byte("<h1>RisiLANko</h1>"), 0o644)
	s := New(Config{ClientDir: clientDir, AdminPassword: "geheim"}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return ts
}

type wsClient struct {
	t    *testing.T
	conn *websocket.Conn
}

func dial(t *testing.T, ts *httptest.Server, token string) *wsClient {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(ts.URL, "http")+"/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	c := &wsClient{t, conn}
	c.send(map[string]any{"t": "hello", "token": token})
	return c
}

func (c *wsClient) send(v any) {
	c.t.Helper()
	b, _ := json.Marshal(v)
	if err := c.conn.Write(context.Background(), websocket.MessageText, b); err != nil {
		c.t.Fatal(err)
	}
}

// next liest Nachrichten, bis eine vom gewünschten Typ kommt.
func (c *wsClient) next(typ string) map[string]any {
	c.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for {
		_, data, err := c.conn.Read(ctx)
		if err != nil {
			c.t.Fatalf("warte auf %q: %v", typ, err)
		}
		var m map[string]any
		_ = json.Unmarshal(data, &m)
		if m["t"] == typ {
			return m
		}
	}
}

func TestLobbyOverWebSocket(t *testing.T) {
	ts := testServer(t)
	a := dial(t, ts, "")
	welcome := a.next("welcome")
	token := welcome["token"].(string)

	a.send(map[string]any{"t": "join", "name": "Anna"})
	a.send(map[string]any{"t": "takeSeat", "seat": 2})
	var state map[string]any
	for {
		state = a.next("lobby")["state"].(map[string]any)
		if state["seats"].([]any)[2] != nil {
			break
		}
	}
	if n := len(state["seats"].([]any)); n != 10 {
		t.Fatalf("10 Plätze erwartet, %d", n)
	}
	if state["mapId"] != "erde" {
		t.Fatalf("Standardkarte erde erwartet, %v", state["mapId"])
	}

	b := dial(t, ts, "")
	b.next("welcome")
	b.send(map[string]any{"t": "join", "name": "Ben"})
	b.send(map[string]any{"t": "takeSeat", "seat": 2})
	if msg := b.next("error")["message"].(string); !strings.Contains(msg, "besetzt") {
		t.Fatalf("Fehler zu besetztem Platz erwartet, %q", msg)
	}

	// Neuladen: neue Verbindung mit Token bekommt denselben Spieler zurück.
	a.conn.Close(websocket.StatusNormalClosure, "")
	a2 := dial(t, ts, token)
	if w := a2.next("welcome"); w["name"] != "Anna" || w["playerId"] != welcome["playerId"] {
		t.Fatalf("Wiedereinstieg fehlgeschlagen: %v", w)
	}
}

func TestMapEndpoints(t *testing.T) {
	ts := testServer(t)
	res, err := http.Get(ts.URL + "/maps/erde/map.json")
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("map.json: %v %v", err, res.Status)
	}
	var m gamemap.Map
	_ = json.NewDecoder(res.Body).Decode(&m)
	if len(m.Territories) != 60 {
		t.Fatalf("60 Gebiete erwartet, %d", len(m.Territories))
	}
	res, _ = http.Get(ts.URL + "/maps/gibtsnicht/map.svg")
	if res.StatusCode != 404 {
		t.Fatalf("404 erwartet, %s", res.Status)
	}
}

func TestStaticAndTraversal(t *testing.T) {
	ts := testServer(t)
	res, _ := http.Get(ts.URL + "/")
	body, _ := io.ReadAll(res.Body)
	if !strings.Contains(string(body), "RisiLANko") {
		t.Fatalf("index.html erwartet, %q", body)
	}
	res, _ = http.Get(ts.URL + "/../../go.mod")
	if res.StatusCode != 404 {
		t.Fatalf("Pfad außerhalb des Client-Ordners muss 404 sein, %s", res.Status)
	}
}

func TestAdminNeedsPassword(t *testing.T) {
	ts := testServer(t)
	res, _ := http.Get(ts.URL + "/api/admin/overview")
	if res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("401 erwartet, %s", res.Status)
	}
	req, _ := http.NewRequest("GET", ts.URL+"/api/admin/overview", nil)
	req.Header.Set("X-Admin-Password", "geheim")
	res, _ = http.DefaultClient.Do(req)
	if res.StatusCode != 200 {
		t.Fatalf("200 erwartet, %s", res.Status)
	}
}
