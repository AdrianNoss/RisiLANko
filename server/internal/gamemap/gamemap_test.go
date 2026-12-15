package gamemap

import (
	"path/filepath"
	"strings"
	"testing"
)

func validMap() *Map {
	return &Map{
		ID: "test", Name: "Test", MaxPlayers: 4,
		Continents: []Continent{{ID: "nord", Name: "Nord", Bonus: 2}, {ID: "sued", Name: "Süd", Bonus: 1}},
		Territories: []Territory{
			{ID: "a", Name: "A", Continent: "nord", SVGID: "t-a"},
			{ID: "b", Name: "B", Continent: "nord", SVGID: "t-b"},
			{ID: "c", Name: "C", Continent: "sued", SVGID: "t-c"},
		},
		Links: []Link{{A: "a", B: "b", Type: Land}, {A: "b", B: "c", Type: Sea}},
	}
}

func expectProblem(t *testing.T, m *Map, svg map[string]bool, want string) {
	t.Helper()
	problems := Validate(m, svg)
	for _, p := range problems {
		if strings.Contains(p, want) {
			return
		}
	}
	t.Fatalf("erwartet Fehler mit %q, bekommen: %v", want, problems)
}

func TestValidMap(t *testing.T) {
	if p := Validate(validMap(), map[string]bool{"t-a": true, "t-b": true, "t-c": true}); len(p) > 0 {
		t.Fatalf("gültige Karte abgelehnt: %v", p)
	}
}

func TestLinksAreSymmetric(t *testing.T) {
	adj := validMap().Adjacency()
	if len(adj["c"]) != 1 || adj["c"][0] != "b" {
		t.Fatalf("Rückrichtung fehlt: %v", adj)
	}
}

func TestRejectsUnreachableTerritory(t *testing.T) {
	m := validMap()
	m.Links = m.Links[:1]
	expectProblem(t, m, nil, "Nicht erreichbare Gebiete: c")
}

func TestRejectsUnknownTerritoryInLink(t *testing.T) {
	m := validMap()
	m.Links = append(m.Links, Link{A: "a", B: "x", Type: Land})
	expectProblem(t, m, nil, `unbekanntes Gebiet "x"`)
}

func TestRejectsDuplicateLinkInReverse(t *testing.T) {
	m := validMap()
	m.Links = append(m.Links, Link{A: "b", B: "a", Type: Land})
	expectProblem(t, m, nil, "doppelt vorhanden")
}

func TestRejectsEmptyContinent(t *testing.T) {
	m := validMap()
	m.Continents = append(m.Continents, Continent{ID: "leer", Name: "Leer", Bonus: 1})
	expectProblem(t, m, nil, `Kontinent "leer" hat keine Gebiete`)
}

func TestRejectsUnknownContinent(t *testing.T) {
	m := validMap()
	m.Territories[0].Continent = "west"
	expectProblem(t, m, nil, `unbekannter Kontinent "west"`)
}

func TestRejectsMissingSVGElement(t *testing.T) {
	expectProblem(t, validMap(), map[string]bool{"t-a": true, "t-b": true}, `svgId "t-c" kommt in der Kartengrafik nicht vor`)
}

func TestRejectsBadLinkType(t *testing.T) {
	m := validMap()
	m.Links[0].Type = "luft"
	expectProblem(t, m, nil, `"type" muss "land" oder "sea" sein`)
}

func TestParseRejectsUnknownField(t *testing.T) {
	_, err := Parse([]byte(`{"id":"x","nmae":"Tippfehler"}`), nil)
	if err == nil || !strings.Contains(err.Error(), "nmae") {
		t.Fatalf("unbekanntes Feld nicht erkannt: %v", err)
	}
}

func TestSVGIDs(t *testing.T) {
	ids := SVGIDs([]byte(`<svg><circle id="t-a"/><g id = "x"></g></svg>`))
	if !ids["t-a"] || !ids["x"] || len(ids) != 2 {
		t.Fatalf("falsche ids: %v", ids)
	}
}

// Die mitgelieferte Standardkarte muss immer gültig sein.
func TestBundledEarthMap(t *testing.T) {
	l, err := LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	m := l.Map
	if len(m.Territories) != 60 {
		t.Errorf("Erde soll 60 Gebiete haben, hat %d", len(m.Territories))
	}
	if m.MaxPlayers != 10 {
		t.Errorf("Erde soll 10 Plätze haben, hat %d", m.MaxPlayers)
	}
	want := map[string]int{"asien": 14, "nordamerika": 13, "europa": 10, "afrika": 9, "suedamerika": 6, "ozeanien": 6, "antarktis": 2}
	got := map[string]int{}
	for _, t := range m.Territories {
		got[t.Continent]++
	}
	for c, n := range want {
		if got[c] != n {
			t.Errorf("Kontinent %s: %d Gebiete erwartet, %d gefunden", c, n, got[c])
		}
	}
}

func TestRejectsBadMission(t *testing.T) {
	m := validMap()
	m.Missions = []Mission{{ID: "x", Text: "Halte A und Z.", Territories: []string{"a", "z"}}}
	expectProblem(t, m, nil, `Mission "x": unbekanntes Gebiet "z"`)
	m.Missions = []Mission{{ID: "x", Text: "Halte A.", Territories: []string{"a"}}}
	expectProblem(t, m, nil, `mindestens zwei Gebiete`)
}

// Die Karten Deutschland, Saarland und Mainzweiler: gültig, zusammenhängend, mit Missionen.
func TestBundledRegionalMaps(t *testing.T) {
	for id, n := range map[string]int{"deutschland": 64, "saarland": 50, "mainzweiler": 38} {
		l, err := LoadDir(filepath.Join("..", "..", "..", "maps", id))
		if err != nil {
			t.Fatalf("%s: %v", id, err)
		}
		m := l.Map
		if len(m.Territories) != n || m.MaxPlayers != 10 {
			t.Errorf("%s: %d Gebiete, %d Plätze", id, len(m.Territories), m.MaxPlayers)
		}
		if len(m.Missions) < 8 {
			t.Errorf("%s: nur %d Kartenmissionen", id, len(m.Missions))
		}
		for _, ms := range m.Missions {
			if ms.Texts["en"] == "" {
				t.Errorf("%s: Mission %s ohne englischen Text", id, ms.ID)
			}
		}
	}
}
