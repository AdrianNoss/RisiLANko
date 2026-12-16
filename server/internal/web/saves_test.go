package web

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// testServerData ist ein Testserver mit Datenordner, wie nach einem Neustart.
func testServerData(t *testing.T, dir string) *testSrv {
	t.Helper()
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	clientDir := t.TempDir()
	_ = os.WriteFile(filepath.Join(clientDir, "index.html"), []byte("<h1>RisiLANko</h1>"), 0o644)
	timing := fastGates(DefaultTiming())
	s := New(Config{ClientDir: clientDir, AdminPassword: "geheim", Timing: timing, DataDir: dir}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	ts := &testSrv{Server: hs, timing: timing}
	ts.session = createSession(t, ts, "Testpartie", "")["id"]
	return ts
}

func lobbySaves(t *testing.T, c *wsClient, ok func(saves []any) bool) []any {
	t.Helper()
	for {
		m := c.next("lobby")
		saves, _ := m["saves"].([]any)
		if ok(saves) {
			return saves
		}
	}
}

// Der Gastgeber unterbricht die Partie, alle landen in der Lobby, der Stand
// steht in der Liste und lässt sich in derselben Session fortsetzen.
func TestPauseAndResumeInSameSession(t *testing.T) {
	ts := testServerWith(t, fastGates(DefaultTiming()))
	a, b, view := startTwoPlayerGameOn(t, ts)
	if view["phase"] != "planning" {
		t.Fatalf("Planung erwartet: %v", view["phase"])
	}
	territories := view["territories"]

	b.send(map[string]any{"t": "pauseGame"})
	if msg := b.next("error")["message"].(string); msg == "" {
		t.Fatal("nur der Gastgeber darf unterbrechen")
	}
	a.send(map[string]any{"t": "pauseGame"})
	b.next("notice")
	saves := lobbySaves(t, b, func(s []any) bool { return len(s) == 1 && s[0].(map[string]any)["running"] != true })
	save := saves[0].(map[string]any)
	if save["round"].(float64) != 1 || save["phase"] != "planning" || len(save["players"].([]any)) != 2 {
		t.Fatalf("Spielstand unvollständig: %v", save)
	}

	a.send(map[string]any{"t": "resumeGame", "saveId": save["id"]})
	for _, c := range []*wsClient{a, b} {
		for {
			m := c.next("game")
			v, _ := m["view"].(map[string]any)
			if v == nil || v["phase"] != "planning" {
				continue
			}
			if v["you"] == nil {
				t.Fatal("nach dem Fortsetzen fehlt die eigene Sicht")
			}
			if !jsonEqual(v["territories"], territories) {
				t.Fatal("Gebiete nach dem Fortsetzen anders")
			}
			break
		}
	}
}

// Nach einem Neustart des Servers steht der Stand im Datenordner. In einer
// neuen Session sitzen Spieler mit gleichem Namen sofort wieder auf ihren
// Plätzen.
func TestResumeAfterServerRestart(t *testing.T) {
	// Eigener Ordner statt t.TempDir: Nach dem Test schreiben die Räume beim
	// Trennen der Verbindungen noch einmal; aufgeräumt wird ganz zum Schluss.
	dir, err := os.MkdirTemp("", "risilanko-saves")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		time.Sleep(200 * time.Millisecond)
		_ = os.RemoveAll(dir)
	})
	ts := testServerData(t, dir)
	a, b, view := startTwoPlayerGameOn(t, ts)
	var annaID string
	for _, p := range view["players"].([]any) {
		if p := p.(map[string]any); p["name"] == "Anna" {
			annaID = p["id"].(string)
		}
	}
	a.conn.CloseNow()
	b.conn.CloseNow()
	ts.Close()

	files, _ := filepath.Glob(filepath.Join(dir, savesDir, "*.json"))
	if len(files) != 1 {
		t.Fatalf("ein Spielstand im Datenordner erwartet: %v", files)
	}

	ts2 := testServerData(t, dir)
	c := dial(t, ts2, "")
	c.next("welcome")
	c.send(map[string]any{"t": "join", "name": "anna"})
	saves := lobbySaves(t, c, func(s []any) bool { return len(s) == 1 })
	c.send(map[string]any{"t": "resumeGame", "saveId": saves[0].(map[string]any)["id"]})
	w := c.next("welcome")
	if w["playerId"] != annaID || w["name"] != "Anna" {
		t.Fatalf("Anna sollte ihren Platz zurückhaben: %v", w)
	}
	for {
		v, _ := c.next("game")["view"].(map[string]any)
		if v != nil && v["phase"] == "planning" && v["you"] != nil {
			break
		}
	}
	// Ben kommt mit einem neuen Browser und holt sich seinen Platz per Namen.
	d := dial(t, ts2, "")
	d.next("welcome")
	d.send(map[string]any{"t": "join", "name": "Ben"})
	if w := d.next("welcome"); w["name"] != "Ben" {
		t.Fatalf("Ben sollte seinen Platz zurückhaben: %v", w)
	}
	// Ein zweiter Versuch, denselben Stand zu laden, scheitert.
	ts2Second := createSession(t, ts2, "Zweite", "")["id"]
	e := dialSession(t, ts2, ts2Second, "", "")
	e.next("welcome")
	e.send(map[string]any{"t": "join", "name": "Clara"})
	saves = lobbySaves(t, e, func(s []any) bool { return len(s) == 1 })
	if saves[0].(map[string]any)["running"] != true {
		t.Fatal("laufender Stand sollte markiert sein")
	}
	e.send(map[string]any{"t": "resumeGame", "saveId": saves[0].(map[string]any)["id"]})
	if msg := e.next("error")["message"].(string); msg == "" {
		t.Fatal("laufender Stand darf nicht doppelt geladen werden")
	}
}

func jsonEqual(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}
