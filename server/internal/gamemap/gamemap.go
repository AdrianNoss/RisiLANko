// Package gamemap liest und prüft Karten im RisiLANko-Kartenformat.
//
// Eine Karte ist ein Ordner mit map.json (Spiellogik) und map.svg (Grafik).
// Jedes Gebiet in map.json verweist über svgId auf ein Element der Grafik.
package gamemap

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

type Continent struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Names enthält übersetzte Namen je Sprachcode, z. B. "en".
	Names map[string]string `json:"names,omitempty"`
	Bonus int               `json:"bonus"`
}

type Territory struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	Names     map[string]string `json:"names,omitempty"`
	Continent string            `json:"continent"`
	SVGID     string            `json:"svgId"`
	LabelPos  [2]float64        `json:"labelPos"`
}

type LinkType string

const (
	Land LinkType = "land"
	Sea  LinkType = "sea"
)

type Link struct {
	A    string   `json:"a"`
	B    string   `json:"b"`
	Type LinkType `json:"type"`
}

// Mission ist ein geheimes Ziel, das zur Karte gehört: alle genannten
// Gebiete gleichzeitig halten. Text ist der fertige Auftrag auf Deutsch,
// Texts enthält Übersetzungen je Sprachcode.
type Mission struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Names       map[string]string `json:"names,omitempty"`
	Territories []string          `json:"territories"`
	Text        string            `json:"text"`
	Texts       map[string]string `json:"texts,omitempty"`
}

type Map struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Names       map[string]string `json:"names,omitempty"`
	MaxPlayers  int               `json:"maxPlayers"`
	Continents  []Continent       `json:"continents"`
	Territories []Territory       `json:"territories"`
	Links       []Link            `json:"links"`
	// Missions sind optionale Kartenmissionen für die Variante "Geheime Mission".
	Missions []Mission `json:"missions,omitempty"`
}

// Summary ist die Kurzinfo für Lobby und Admin-Panel.
type Summary struct {
	ID             string            `json:"id"`
	Name           string            `json:"name"`
	Names          map[string]string `json:"names,omitempty"`
	MaxPlayers     int               `json:"maxPlayers"`
	TerritoryCount int               `json:"territoryCount"`
}

func (m *Map) Summary() Summary {
	return Summary{ID: m.ID, Name: m.Name, Names: m.Names, MaxPlayers: m.MaxPlayers, TerritoryCount: len(m.Territories)}
}

// Adjacency liefert die Nachbarn je Gebiet. Verbindungen gelten in beide Richtungen.
func (m *Map) Adjacency() map[string][]string {
	adj := make(map[string][]string, len(m.Territories))
	for _, t := range m.Territories {
		adj[t.ID] = nil
	}
	for _, l := range m.Links {
		adj[l.A] = append(adj[l.A], l.B)
		adj[l.B] = append(adj[l.B], l.A)
	}
	return adj
}

// ValidationError sammelt alle gefundenen Fehler einer Karte.
type ValidationError struct {
	Problems []string
}

func (e *ValidationError) Error() string {
	return strings.Join(e.Problems, "\n")
}

var idPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

// Parse liest map.json und prüft die Karte. svgIDs ist optional (nil = nicht prüfen).
//
// Geprüft wird: Pflichtfelder, eindeutige ids, gültige Kontinente, jede
// Verbindung zeigt auf vorhandene Gebiete und kommt nur einmal vor (damit gilt
// sie automatisch beidseitig), jeder Kontinent hat Gebiete, jedes Gebiet ist
// erreichbar und jede svgId kommt in der Grafik vor.
func Parse(data []byte, svgIDs map[string]bool) (*Map, error) {
	var m Map
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return nil, &ValidationError{Problems: []string{"map.json ist ungültig: " + err.Error()}}
	}
	if p := Validate(&m, svgIDs); len(p) > 0 {
		return nil, &ValidationError{Problems: p}
	}
	return &m, nil
}

// Validate liefert eine Liste verständlicher Fehlermeldungen, leer wenn alles stimmt.
func Validate(m *Map, svgIDs map[string]bool) []string {
	var p []string
	add := func(format string, args ...any) { p = append(p, fmt.Sprintf(format, args...)) }

	if !idPattern.MatchString(m.ID) {
		add(`Feld "id" fehlt oder enthält ungültige Zeichen (erlaubt: a-z, 0-9, -).`)
	}
	if strings.TrimSpace(m.Name) == "" {
		add(`Feld "name" fehlt.`)
	}
	if m.MaxPlayers < 2 {
		add(`Feld "maxPlayers" muss mindestens 2 sein.`)
	}

	continents := map[string]int{}
	for i, c := range m.Continents {
		if c.ID == "" || c.Name == "" {
			add(`Kontinent Nr. %d: "id" und "name" sind Pflicht.`, i+1)
			continue
		}
		if c.Bonus < 0 {
			add(`Kontinent "%s": "bonus" darf nicht negativ sein.`, c.ID)
		}
		if _, dup := continents[c.ID]; dup {
			add(`Kontinent "%s" ist doppelt vorhanden.`, c.ID)
		}
		continents[c.ID] = 0
	}

	territories := map[string]bool{}
	usedSVG := map[string]bool{}
	for i, t := range m.Territories {
		if t.ID == "" || t.Name == "" {
			add(`Gebiet Nr. %d: "id" und "name" sind Pflicht.`, i+1)
			continue
		}
		if !idPattern.MatchString(t.ID) {
			add(`Gebiet "%s": ungültige id.`, t.ID)
		}
		if territories[t.ID] {
			add(`Gebiet "%s" ist doppelt vorhanden.`, t.ID)
		}
		territories[t.ID] = true
		if n, ok := continents[t.Continent]; ok {
			continents[t.Continent] = n + 1
		} else {
			add(`Gebiet "%s": unbekannter Kontinent "%s".`, t.ID, t.Continent)
		}
		switch {
		case t.SVGID == "":
			add(`Gebiet "%s": "svgId" fehlt.`, t.ID)
		case usedSVG[t.SVGID]:
			add(`Gebiet "%s": svgId "%s" ist doppelt vergeben.`, t.ID, t.SVGID)
		case svgIDs != nil && !svgIDs[t.SVGID]:
			add(`Gebiet "%s": svgId "%s" kommt in der Kartengrafik nicht vor.`, t.ID, t.SVGID)
		}
		usedSVG[t.SVGID] = true
	}
	if len(territories) == 0 {
		add("Die Karte hat keine Gebiete.")
	}
	for _, c := range m.Continents {
		if continents[c.ID] == 0 && c.ID != "" {
			add(`Kontinent "%s" hat keine Gebiete.`, c.ID)
		}
	}

	pairs := map[[2]string]bool{}
	adj := map[string][]string{}
	for i, l := range m.Links {
		if l.A == "" || l.B == "" {
			add(`Verbindung Nr. %d: "a" und "b" sind Pflicht.`, i+1)
			continue
		}
		if l.Type != Land && l.Type != Sea {
			add(`Verbindung %s – %s: "type" muss "land" oder "sea" sein.`, l.A, l.B)
		}
		if l.A == l.B {
			add(`Verbindung %s – %s: Gebiet ist mit sich selbst verbunden.`, l.A, l.B)
		}
		for _, end := range []string{l.A, l.B} {
			if !territories[end] {
				add(`Verbindung %s – %s: unbekanntes Gebiet "%s".`, l.A, l.B, end)
			}
		}
		key := [2]string{l.A, l.B}
		if key[0] > key[1] {
			key[0], key[1] = key[1], key[0]
		}
		if pairs[key] {
			add(`Verbindung %s – %s ist doppelt vorhanden.`, l.A, l.B)
		}
		pairs[key] = true
		adj[l.A] = append(adj[l.A], l.B)
		adj[l.B] = append(adj[l.B], l.A)
	}

	missionIDs := map[string]bool{}
	for i, ms := range m.Missions {
		if ms.ID == "" || strings.TrimSpace(ms.Text) == "" {
			add(`Mission Nr. %d: "id" und "text" sind Pflicht.`, i+1)
			continue
		}
		if missionIDs[ms.ID] {
			add(`Mission "%s" ist doppelt vorhanden.`, ms.ID)
		}
		missionIDs[ms.ID] = true
		if len(ms.Territories) < 2 {
			add(`Mission "%s": mindestens zwei Gebiete nötig.`, ms.ID)
		}
		seen := map[string]bool{}
		for _, t := range ms.Territories {
			if !territories[t] {
				add(`Mission "%s": unbekanntes Gebiet "%s".`, ms.ID, t)
			}
			if seen[t] {
				add(`Mission "%s": Gebiet "%s" doppelt.`, ms.ID, t)
			}
			seen[t] = true
		}
	}

	if len(p) == 0 {
		start := m.Territories[0].ID
		seen := map[string]bool{start: true}
		queue := []string{start}
		for len(queue) > 0 {
			cur := queue[0]
			queue = queue[1:]
			for _, next := range adj[cur] {
				if !seen[next] {
					seen[next] = true
					queue = append(queue, next)
				}
			}
		}
		var unreachable []string
		for _, t := range m.Territories {
			if !seen[t.ID] {
				unreachable = append(unreachable, t.ID)
			}
		}
		if len(unreachable) > 0 {
			add("Nicht erreichbare Gebiete: %s.", strings.Join(unreachable, ", "))
		}
	}
	return p
}

var svgIDPattern = regexp.MustCompile(`\sid\s*=\s*"([^"]+)"`)

// SVGIDs sammelt alle id-Attribute einer SVG-Datei.
func SVGIDs(svg []byte) map[string]bool {
	ids := map[string]bool{}
	for _, m := range svgIDPattern.FindAllSubmatch(svg, -1) {
		ids[string(m[1])] = true
	}
	return ids
}

// Loaded ist eine geprüfte Karte samt Grafik.
type Loaded struct {
	Map *Map
	SVG []byte
}

// LoadDir lädt und prüft eine Karte aus einem Ordner.
func LoadDir(dir string) (*Loaded, error) {
	data, err := os.ReadFile(filepath.Join(dir, "map.json"))
	if err != nil {
		return nil, &ValidationError{Problems: []string{"map.json fehlt oder ist nicht lesbar."}}
	}
	svg, err := os.ReadFile(filepath.Join(dir, "map.svg"))
	if err != nil {
		return nil, &ValidationError{Problems: []string{"map.svg fehlt oder ist nicht lesbar."}}
	}
	m, err := Parse(data, SVGIDs(svg))
	if err != nil {
		return nil, err
	}
	return &Loaded{Map: m, SVG: svg}, nil
}

// Rejected beschreibt einen Kartenordner, der nicht geladen werden konnte.
type Rejected struct {
	Folder   string   `json:"folder"`
	Problems []string `json:"problems"`
}

// LoadAll lädt alle Kartenordner unterhalb von root, sortiert nach Ordnername.
func LoadAll(root string) (map[string]*Loaded, []Rejected, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, nil, err
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Name() < entries[j].Name() })
	maps := map[string]*Loaded{}
	var rejected []Rejected
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		l, err := LoadDir(filepath.Join(root, e.Name()))
		if err != nil {
			problems := []string{err.Error()}
			if ve, ok := err.(*ValidationError); ok {
				problems = ve.Problems
			}
			rejected = append(rejected, Rejected{Folder: e.Name(), Problems: problems})
			continue
		}
		if _, dup := maps[l.Map.ID]; dup {
			rejected = append(rejected, Rejected{Folder: e.Name(), Problems: []string{fmt.Sprintf(`Karten-id "%s" ist schon vergeben.`, l.Map.ID)}})
			continue
		}
		maps[l.Map.ID] = l
	}
	return maps, rejected, nil
}
