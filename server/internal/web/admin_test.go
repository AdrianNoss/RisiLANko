package web

import (
	"archive/zip"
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

// adminServer startet einen Server mit Datenordner dir.
func adminServer(t *testing.T, dir string) (*Server, *httptest.Server) {
	t.Helper()
	maps, rejected, err := gamemap.LoadAll(filepath.Join("..", "..", "..", "maps"))
	if err != nil {
		t.Fatal(err)
	}
	s := New(Config{ClientDir: t.TempDir(), AdminPassword: "geheim", DataDir: dir}, maps, rejected, slog.New(slog.NewTextHandler(io.Discard, nil)))
	hs := httptest.NewServer(s.Handler())
	t.Cleanup(hs.Close)
	return s, hs
}

func adminDo(t *testing.T, hs *httptest.Server, method, path, body string) (int, map[string]any) {
	t.Helper()
	req, _ := http.NewRequest(method, hs.URL+path, strings.NewReader(body))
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

func overview(t *testing.T, hs *httptest.Server) map[string]any {
	t.Helper()
	code, o := adminDo(t, hs, "GET", "/api/admin/overview", "")
	if code != http.StatusOK {
		t.Fatalf("Übersicht: %d", code)
	}
	return o
}

func TestSettingsSurviveRestart(t *testing.T) {
	dir := t.TempDir()
	_, hs := adminServer(t, dir)
	body := `{"planSeconds":77,"roundDefault":9,"rules":{"startArmies":[0,0,41,40,30,30,25,20,20,18,18],"setSoldiers":5,"setRiders":6,"setCannons":8,"setMixed":12,"territoryBonus":3,"forcedTradeAt":5,"maxSurges":1,"minReinforcement":4,"reinforceCap":0,"noPacts":true,"secretPacts":true,"missions":{"territories":true,"strong":false,"continents":false,"destroy":false,"territoryExtra":25,"strongExtra":10,"strongArmies":4}},"maxSessions":7}`
	if code, out := adminDo(t, hs, "POST", "/api/admin/settings", body); code != http.StatusOK {
		t.Fatalf("Speichern: %d %v", code, out)
	}
	s2, hs2 := adminServer(t, dir)
	o := overview(t, hs2)
	st := o["settings"].(map[string]any)
	rules := st["rules"].(map[string]any)
	if st["planSeconds"] != 77.0 || st["roundDefault"] != 9.0 || st["maxSessions"] != 7.0 || rules["setMixed"] != 12.0 || rules["noPacts"] != true || rules["secretPacts"] != true {
		t.Fatalf("nach Neustart nicht übernommen: %v", st)
	}
	// Unverändertes bleibt: Würfel und Freigaben
	if st["dice"] == nil || st["allowRounds"] != true {
		t.Fatalf("übrige Werte verloren: %v", st)
	}
	if s2.rules.SetMixed != 12 || s2.rules.Missions.Strong || s2.allowed.RoundDefault != 9 || s2.cfg.MaxSessions != 7 {
		t.Fatalf("Server übernimmt die Datei nicht: %+v %+v", s2.rules, s2.allowed)
	}
	if len(s2.rules.Dice.Faces) == 0 {
		t.Fatal("Würfel fehlen nach Neustart")
	}
}

func TestSettingsRejectBadRules(t *testing.T) {
	_, hs := adminServer(t, "")
	for _, body := range []string{
		`{"rules":{"setSoldiers":0}}`,
		`{"rules":{"missions":{"territories":false,"strong":false,"continents":false,"destroy":false,"noMap":true}}}`,
		`{"roundMin":10,"roundMax":5}`,
		`{"roundDefault":60}`,
		`{"maxSessions":0}`,
		`{"unbekannt":1}`,
	} {
		if code, _ := adminDo(t, hs, "POST", "/api/admin/settings", body); code != http.StatusBadRequest {
			t.Errorf("%s: 400 erwartet, %d", body, code)
		}
	}
}

func TestPresets(t *testing.T) {
	dir := t.TempDir()
	s, hs := adminServer(t, dir)
	presets := func(h *httptest.Server) []any { return overview(t, h)["presets"].([]any) }
	if n := len(presets(hs)); n != 3 {
		t.Fatalf("drei eingebaute Presets erwartet, %d", n)
	}
	if code, _ := adminDo(t, hs, "POST", "/api/admin/presets/schnell/apply", ""); code != http.StatusOK {
		t.Fatalf("Schnelle Runde laden: %d", code)
	}
	if s.timing.Planning.Seconds() != 90 || s.allowed.RoundDefault != 8 {
		t.Fatalf("Preset nicht angewandt: %+v", s.timing)
	}
	code, p := adminDo(t, hs, "POST", "/api/admin/presets", `{"name":"Mein Abend"}`)
	if code != http.StatusOK {
		t.Fatalf("Preset speichern: %d %v", code, p)
	}
	id := p["id"].(string)
	if code, _ := adminDo(t, hs, "POST", "/api/admin/presets", `{"id":"standard","name":"x"}`); code != http.StatusConflict {
		t.Fatalf("eingebautes Preset darf sich nicht ändern: %d", code)
	}
	if code, _ := adminDo(t, hs, "POST", "/api/admin/presets/standard/apply", ""); code != http.StatusOK {
		t.Fatal("Standard laden")
	}
	if s.timing.Planning.Seconds() != 180 {
		t.Fatalf("Standard nicht angewandt: %v", s.timing.Planning)
	}
	// eigenes Preset übersteht den Neustart und lässt sich laden
	_, hs2 := adminServer(t, dir)
	if n := len(presets(hs2)); n != 4 {
		t.Fatalf("eigenes Preset fehlt nach Neustart: %d", n)
	}
	if code, _ := adminDo(t, hs2, "POST", "/api/admin/presets/"+id+"/apply", ""); code != http.StatusOK {
		t.Fatal("eigenes Preset laden")
	}
	if code, _ := adminDo(t, hs2, "DELETE", "/api/admin/presets/"+id, ""); code != http.StatusOK {
		t.Fatal("eigenes Preset löschen")
	}
	if code, _ := adminDo(t, hs2, "DELETE", "/api/admin/presets/standard", ""); code != http.StatusNotFound {
		t.Fatal("eingebautes Preset darf nicht gelöscht werden")
	}
}

func TestActivePreset(t *testing.T) {
	dir := t.TempDir()
	_, hs := adminServer(t, dir)
	active := func(h *httptest.Server) any { return overview(t, h)["activePreset"] }
	want := func(h *httptest.Server, id string) {
		t.Helper()
		if got := active(h); got != id {
			t.Fatalf("aktive Voreinstellung %v, erwartet %s", got, id)
		}
	}
	want(hs, "standard")
	adminDo(t, hs, "POST", "/api/admin/presets/schnell/apply", "")
	want(hs, "schnell")
	// Einzelne Änderungen lassen die Voreinstellung als Vergleich stehen.
	adminDo(t, hs, "POST", "/api/admin/settings", `{"planSeconds":77}`)
	want(hs, "schnell")
	_, hs2 := adminServer(t, dir)
	want(hs2, "schnell")
	_, p := adminDo(t, hs2, "POST", "/api/admin/presets", `{"name":"Mein Abend"}`)
	id := p["id"].(string)
	want(hs2, id)
	adminDo(t, hs2, "POST", "/api/admin/presets/lang/apply", "")
	adminDo(t, hs2, "POST", "/api/admin/presets", `{"id":"`+id+`","name":"Umbenannt"}`)
	want(hs2, "lang")
	adminDo(t, hs2, "POST", "/api/admin/presets", `{"id":"`+id+`","name":"Umbenannt","update":true}`)
	want(hs2, id)
	adminDo(t, hs2, "DELETE", "/api/admin/presets/"+id, "")
	want(hs2, "standard")
}

func mapZip(t *testing.T, id string, svgExtra string) []byte {
	t.Helper()
	root := filepath.Join("..", "..", "..", "maps", "erde")
	js, _ := os.ReadFile(filepath.Join(root, "map.json"))
	svg, _ := os.ReadFile(filepath.Join(root, "map.svg"))
	js = bytes.Replace(js, []byte(`"id": "erde"`), []byte(`"id": "`+id+`"`), 1)
	js = bytes.Replace(js, []byte(`"name": "Erde"`), []byte(`"name": "Testwelt"`), 1)
	svg = bytes.Replace(svg, []byte("</svg>"), []byte(svgExtra+"</svg>"), 1)
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range map[string][]byte{"karte/map.json": js, "karte/map.svg": svg} {
		w, _ := zw.Create(name)
		_, _ = w.Write(data)
	}
	_ = zw.Close()
	return buf.Bytes()
}

func uploadMap(t *testing.T, hs *httptest.Server, data []byte) (int, map[string]any) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	fw, _ := mw.CreateFormFile("file", "karte.zip")
	_, _ = fw.Write(data)
	_ = mw.Close()
	req, _ := http.NewRequest("POST", hs.URL+"/api/admin/maps", &buf)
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

func TestMapUploadAndManage(t *testing.T) {
	dir := t.TempDir()
	s, hs := adminServer(t, dir)
	builtin := len(s.mapSummaries())
	has := func(sums []gamemap.Summary, id string) bool {
		for _, m := range sums {
			if m.ID == id {
				return true
			}
		}
		return false
	}
	if code, _ := uploadMap(t, hs, []byte("kein zip")); code != http.StatusBadRequest {
		t.Fatalf("kaputtes Archiv: %d", code)
	}
	if code, _ := uploadMap(t, hs, mapZip(t, "erde", "")); code != http.StatusBadRequest {
		t.Fatal("doppelte id muss abgelehnt werden")
	}
	if code, _ := uploadMap(t, hs, mapZip(t, "boese", `<script>alert(1)</script>`)); code != http.StatusBadRequest {
		t.Fatal("SVG mit Skript muss abgelehnt werden")
	}
	if code, out := uploadMap(t, hs, mapZip(t, "testwelt", "")); code != http.StatusOK {
		t.Fatalf("gültige Karte: %d %v", code, out)
	}
	if sums := s.mapSummaries(); len(sums) != builtin+1 || !has(sums, "testwelt") {
		t.Fatal("hochgeladene Karte fehlt in der Lobby")
	}
	// Standardkarte und Sperren
	if code, _ := adminDo(t, hs, "PATCH", "/api/admin/maps/erde", `{"enabled":false}`); code != http.StatusConflict {
		t.Fatal("Standardkarte darf nicht gesperrt werden")
	}
	if code, _ := adminDo(t, hs, "PATCH", "/api/admin/maps/testwelt", `{"default":true}`); code != http.StatusOK {
		t.Fatal("Standardkarte wählen")
	}
	if code, _ := adminDo(t, hs, "PATCH", "/api/admin/maps/erde", `{"enabled":false}`); code != http.StatusOK {
		t.Fatal("Erde sperren")
	}
	if sums := s.mapSummaries(); len(sums) != builtin || has(sums, "erde") {
		t.Fatalf("gesperrte Karte noch in der Lobby: %v", sums)
	}
	if code, _ := adminDo(t, hs, "DELETE", "/api/admin/maps/erde", ""); code != http.StatusConflict {
		t.Fatal("eingebaute Karte darf nicht gelöscht werden")
	}
	// Neustart: hochgeladene Karte, Sperre und Standardkarte bleiben
	s2, hs2 := adminServer(t, dir)
	if s2.maps.defaultID() != "testwelt" || len(s2.mapSummaries()) != builtin || has(s2.mapSummaries(), "erde") {
		t.Fatalf("Kartenstand nach Neustart: %s %v", s2.maps.defaultID(), s2.mapSummaries())
	}
	if code, _ := adminDo(t, hs2, "PATCH", "/api/admin/maps/erde", `{"enabled":true,"default":true}`); code != http.StatusOK {
		t.Fatal("Erde zurück")
	}
	if code, _ := adminDo(t, hs2, "DELETE", "/api/admin/maps/testwelt", ""); code != http.StatusOK {
		t.Fatal("hochgeladene Karte löschen")
	}
	if _, err := os.Stat(filepath.Join(dir, "maps", "testwelt")); !os.IsNotExist(err) {
		t.Fatal("Kartenordner nicht gelöscht")
	}
}

func editorBody(t *testing.T, id string, replace bool, drop string) string {
	t.Helper()
	root := filepath.Join("..", "..", "..", "maps", "erde")
	js, _ := os.ReadFile(filepath.Join(root, "map.json"))
	svg, _ := os.ReadFile(filepath.Join(root, "map.svg"))
	var m map[string]any
	_ = json.Unmarshal(js, &m)
	m["id"] = id
	if drop != "" {
		delete(m, drop)
	}
	raw, _ := json.Marshal(map[string]any{"map": m, "svg": string(svg), "replace": replace})
	return string(raw)
}

func TestEditorCheckAndSave(t *testing.T) {
	dir := t.TempDir()
	s, hs := adminServer(t, dir)
	code, out := adminDo(t, hs, "POST", "/api/admin/editor/check", editorBody(t, "neu", false, "links"))
	if code != http.StatusOK || len(out["problems"].([]any)) == 0 {
		t.Fatalf("Karte ohne Verbindungen muss Fehler melden: %d %v", code, out)
	}
	if code, out = adminDo(t, hs, "POST", "/api/admin/editor/check", editorBody(t, "neu", false, "")); code != http.StatusOK || len(out["problems"].([]any)) != 0 {
		t.Fatalf("gültige Karte: %d %v", code, out)
	}
	if code, _ = adminDo(t, hs, "POST", "/api/admin/editor/save", editorBody(t, "erde", true, "")); code != http.StatusBadRequest {
		t.Fatal("eingebaute Karte darf nicht ersetzt werden")
	}
	if code, out = adminDo(t, hs, "POST", "/api/admin/editor/save", editorBody(t, "neu", false, "")); code != http.StatusOK {
		t.Fatalf("speichern: %d %v", code, out)
	}
	if code, _ = adminDo(t, hs, "POST", "/api/admin/editor/save", editorBody(t, "neu", false, "")); code != http.StatusBadRequest {
		t.Fatal("ohne replace darf nichts überschrieben werden")
	}
	if code, out = adminDo(t, hs, "POST", "/api/admin/editor/save", editorBody(t, "neu", true, "")); code != http.StatusOK {
		t.Fatalf("ersetzen: %d %v", code, out)
	}
	if _, ok := s.maps.get("neu"); !ok {
		t.Fatal("Karte fehlt")
	}
	if code, _ := adminDo(t, hs, "GET", "/api/admin/maps/neu/map.json", ""); code != http.StatusOK {
		t.Fatal("Kartendaten für den Editor")
	}
}
