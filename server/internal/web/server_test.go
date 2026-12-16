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

// testSrv ist ein Testserver mit einer offenen Session, in die dial verbindet.
type testSrv struct {
	*httptest.Server
	session string
	timing  Timing
}

func testServer(t *testing.T) *testSrv {
	t.Helper()
	return testServerWith(t, Timing{})
}

func testServerWith(t *testing.T, timing Timing) *testSrv {
	t.Helper()
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	clientDir := t.TempDir()
	_ = os.WriteFile(filepath.Join(clientDir, "index.html"), []byte("<h1>RisiLANko</h1>"), 0o644)
	s := New(Config{ClientDir: clientDir, AdminPassword: "geheim", Timing: timing}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	ts := &testSrv{Server: hs, timing: timing}
	ts.session = createSession(t, ts, "Testpartie", "")["id"]
	return ts
}

// createSession legt eine Session an und liefert id und access.
func createSession(t *testing.T, ts *testSrv, name, password string) map[string]string {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"name": name, "password": password})
	res, err := http.Post(ts.URL+"/api/sessions", "application/json", strings.NewReader(string(body)))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]string
	_ = json.NewDecoder(res.Body).Decode(&out)
	if res.StatusCode != http.StatusOK {
		t.Fatalf("Session anlegen: %s %v", res.Status, out)
	}
	return out
}

type wsClient struct {
	t    *testing.T
	conn *websocket.Conn
	// Token aus dem letzten welcome
	token string
}

func dial(t *testing.T, ts *testSrv, token string) *wsClient {
	t.Helper()
	return dialSession(t, ts, ts.session, "", token)
}

func dialSession(t *testing.T, ts *testSrv, session, access, token string) *wsClient {
	t.Helper()
	return dialHello(t, ts, session, map[string]any{"t": "hello", "token": token, "access": access})
}

func dialHello(t *testing.T, ts *testSrv, session string, hello map[string]any) *wsClient {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(ts.URL, "http")+"/ws?session="+session, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	c := &wsClient{t: t, conn: conn}
	c.send(hello)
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
		if tok, ok := m["token"].(string); ok && m["t"] == "welcome" {
			c.token = tok
		}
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

func TestGameStartsAndRoundsAdvance(t *testing.T) {
	ts := testServer(t)
	a := dial(t, ts, "")
	a.next("welcome")
	b := dial(t, ts, "")
	b.next("welcome")
	// Anna tritt zuerst bei und ist damit Gastgeberin. Erst danach kommt Ben,
	// sonst entscheidet die Reihenfolge der Verbindungen.
	a.send(map[string]any{"t": "join", "name": "Anna"})
	waitLobby(t, a, func(st map[string]any) bool { return len(st["spectators"].([]any)) == 1 })
	b.send(map[string]any{"t": "join", "name": "Ben"})
	a.send(map[string]any{"t": "takeSeat", "seat": 0})
	b.send(map[string]any{"t": "takeSeat", "seat": 1})
	a.send(map[string]any{"t": "setReady", "ready": true})
	b.send(map[string]any{"t": "setReady", "ready": true})

	// Ben ist nicht Gastgeber.
	b.send(map[string]any{"t": "startGame"})
	if msg := b.next("error")["message"].(string); !strings.Contains(msg, "Gastgeber") {
		t.Fatalf("nur der Gastgeber startet: %q", msg)
	}
	// Warten, bis beide bereit sind, dann starten.
	for {
		st := a.next("lobby")["state"].(map[string]any)
		seats := st["seats"].([]any)
		if seatReady(seats, 0) && seatReady(seats, 1) {
			break
		}
	}
	a.send(map[string]any{"t": "startGame"})
	view := a.next("game")["view"].(map[string]any)
	if view["phase"] != "placement" {
		t.Fatalf("Partie beginnt mit der Verteilphase: %v", view["phase"])
	}
	if view["you"] == nil {
		t.Fatal("Spieler sieht seine eigene Ansicht")
	}
	if n := len(view["territories"].(map[string]any)); n != 60 {
		t.Fatalf("60 Gebiete erwartet, %d", n)
	}

	// Beide geben ab und bestätigen die Aufstellung: die erste Runde beginnt
	// mit der Verstärkung.
	a.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	b.send(map[string]any{"t": "orders", "orders": map[string]any{}})
	confirmed := false
	for {
		m := b.next("game")
		v := m["view"].(map[string]any)
		if m["gate"] != nil && !confirmed {
			a.send(map[string]any{"t": "confirm"})
			b.send(map[string]any{"t": "confirm"})
			confirmed = true
		}
		if m["gate"] == nil && v["phase"] == "reinforce" {
			if !confirmed || v["round"].(float64) != 1 {
				t.Fatalf("Runde 1 nach Bestätigung erwartet, %v", v["round"])
			}
			break
		}
	}

	// Ungültiger Befehl wird abgelehnt (in der Verstärkung gibt es keine Angriffe).
	a.send(map[string]any{"t": "orders", "orders": map[string]any{"attacks": []any{map[string]any{"from": "island", "to": "patagonien", "armies": 1}}}})
	a.next("error")

	// Lobby ist während der Partie gesperrt.
	b.send(map[string]any{"t": "leaveSeat"})
	if msg := b.next("error")["message"].(string); !strings.Contains(msg, "läuft") {
		t.Fatalf("Plätze sind gesperrt: %q", msg)
	}
}

func TestAdminEndGame(t *testing.T) {
	ts := testServer(t)
	req, _ := http.NewRequest("POST", ts.URL+"/api/admin/sessions/"+ts.session+"/end-game", nil)
	req.Header.Set("X-Admin-Password", "geheim")
	res, _ := http.DefaultClient.Do(req)
	if res.StatusCode != http.StatusConflict {
		t.Fatalf("ohne Partie 409 erwartet, %s", res.Status)
	}
}

func TestAdminSettings(t *testing.T) {
	ts := testServer(t)
	post := func(body string) int {
		req, _ := http.NewRequest("POST", ts.URL+"/api/admin/settings", strings.NewReader(body))
		req.Header.Set("X-Admin-Password", "geheim")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res.StatusCode
	}
	if code := post(`{"planSeconds":5,"placeSeconds":60,"reinforceSeconds":60,"moveSeconds":60,"autoDiceSeconds":8,"smallBattle":0}`); code != http.StatusBadRequest {
		t.Fatalf("Planungszeit unter 10 s muss abgelehnt werden: %d", code)
	}
	if code := post(`{"planSeconds":90,"placeSeconds":60,"reinforceSeconds":120,"moveSeconds":90,"autoDiceSeconds":0,"smallBattle":5,"confirmSeconds":45,"allowBlitz":false,"allowRounds":true,"allowMission":false,"allowTeams":true}`); code != http.StatusOK {
		t.Fatalf("gültige Werte müssen gespeichert werden: %d", code)
	}
	req, _ := http.NewRequest("GET", ts.URL+"/api/admin/overview", nil)
	req.Header.Set("X-Admin-Password", "geheim")
	res, _ := http.DefaultClient.Do(req)
	var o struct{ Settings Settings }
	_ = json.NewDecoder(res.Body).Decode(&o)
	if o.Settings.PlanSeconds != 90 || o.Settings.AutoDiceSeconds != 0 || o.Settings.SmallBattle != 5 || o.Settings.ConfirmSeconds != 45 || o.Settings.ReinforceSeconds != 120 || o.Settings.MoveSeconds != 90 ||
		!o.Settings.AllowRounds || o.Settings.AllowMission || !o.Settings.AllowTeams || o.Settings.AllowBlitz {
		t.Fatalf("Werte nicht übernommen: %+v", o.Settings)
	}
}

// seatReady meldet, ob Platz i besetzt und bereit ist. Lobby-Stände können in
// beliebiger Reihenfolge eintreffen, daher kann ein Platz noch leer sein.
func seatReady(seats []any, i int) bool {
	seat, ok := seats[i].(map[string]any)
	return ok && seat["ready"] == true
}

// waitLobby liest Lobby-Stände, bis ok zutrifft.
func waitLobby(t *testing.T, c *wsClient, ok func(state map[string]any) bool) {
	t.Helper()
	for {
		if ok(c.next("lobby")["state"].(map[string]any)) {
			return
		}
	}
}

func TestAdminDiceSettings(t *testing.T) {
	ts := testServer(t)
	post := func(body string) int {
		req, _ := http.NewRequest("POST", ts.URL+"/api/admin/settings", strings.NewReader(body))
		req.Header.Set("X-Admin-Password", "geheim")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res.StatusCode
	}
	base := `"planSeconds":60,"placeSeconds":60,"reinforceSeconds":60,"moveSeconds":60,"autoDiceSeconds":8,"smallBattle":0`
	bad := `{` + base + `,"dice":{"faces":[[1,1,1,1,1,1],[1,1,1,1,1,1],[0,0,0,0,0,0],[1,1,1,1,1,1],[1,1,1,1,1,1]],"attack":[4,8,13,19],"defense":[7,13,21,0],"damage":[1,2,3,4,5]}}`
	if code := post(bad); code != http.StatusBadRequest {
		t.Fatalf("Würfel ohne Seiten muss abgelehnt werden: %d", code)
	}
	good := `{` + base + `,"dice":{"faces":[[1,1,1,1,1,1],[1,1,1,1,1,1],[1,1,1,1,1,1],[1,1,1,1,1,1],[1,1,1,1,1,1]],"attack":[3,6,9,12],"defense":[5,10,0,0],"damage":[1,1,2,2,3]}}`
	if code := post(good); code != http.StatusOK {
		t.Fatalf("gültige Würfeltabelle muss gespeichert werden: %d", code)
	}
}
