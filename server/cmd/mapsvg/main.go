// mapsvg erzeugt eine schematische Platzhalter-Grafik (map.svg) aus map.json.
//
// Jedes Gebiet wird als Kreis an seiner labelPos gezeichnet, Landgrenzen als
// Linie, Seewege gestrichelt. Gedacht für neue Karten, bevor sie gezeichnet
// sind; die Karte "Erde" zeichnet scripts/map/build_erde.py.
//
// Aufruf (im Ordner server/): go run ./cmd/mapsvg ../maps/<id>
package main

import (
	"fmt"
	"html"
	"math"
	"os"
	"path/filepath"
	"strings"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

const (
	width  = 2000.0
	height = 1000.0
	radius = 24.0
)

var tints = []string{"#d9c9a3", "#cdb98c", "#e0d2ad", "#c9b48a", "#d4c19a", "#d8c69c", "#e6ddc8"}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "Aufruf: go run ./cmd/mapsvg <kartenordner>")
		os.Exit(1)
	}
	dir := os.Args[1]
	data, err := os.ReadFile(filepath.Join(dir, "map.json"))
	if err != nil {
		fail(err)
	}
	m, err := gamemap.Parse(data, nil)
	if err != nil {
		fail(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "map.svg"), []byte(render(m)), 0o644); err != nil {
		fail(err)
	}
	fmt.Printf("map.svg geschrieben: %d Gebiete, %d Verbindungen\n", len(m.Territories), len(m.Links))
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

func render(m *gamemap.Map) string {
	pos := map[string][2]float64{}
	for _, t := range m.Territories {
		pos[t.ID] = t.LabelPos
	}
	tint := map[string]string{}
	for i, c := range m.Continents {
		tint[c.ID] = tints[i%len(tints)]
	}

	var b strings.Builder
	fmt.Fprintf(&b, `<?xml version="1.0" encoding="UTF-8"?>
<!-- Platzhaltergrafik, erzeugt aus map.json mit server/cmd/mapsvg. Nicht von Hand bearbeiten. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %[1]g %[2]g" width="%[1]g" height="%[2]g">
<style>
.land{stroke:#5a4630;stroke-width:3}
.sea{stroke:#3c5a73;stroke-width:2.5;stroke-dasharray:10 8}
.territory circle{stroke:#3b2c1c;stroke-width:2.5}
.name{font-family:Georgia,'Palatino Linotype',serif;font-size:15px;fill:#3b2c1c;text-anchor:middle}
</style>
<rect width="%[1]g" height="%[2]g" fill="#efe3c6"/>
<g id="links">
`, width, height)

	line := func(cls string, x1, y1, x2, y2 float64) {
		fmt.Fprintf(&b, "<line class=\"%s\" x1=\"%g\" y1=\"%g\" x2=\"%g\" y2=\"%g\"/>\n", cls, x1, y1, x2, y2)
	}
	for _, l := range m.Links {
		a, z := pos[l.A], pos[l.B]
		cls := string(l.Type)
		if math.Abs(z[0]-a[0]) > width/2 {
			// Seeweg über den Kartenrand: zwei Hälften, die links und rechts hinauslaufen.
			left, right := a, z
			if left[0] > right[0] {
				left, right = right, left
			}
			span := left[0] + (width - right[0])
			yEdge := math.Round((left[1]+(right[1]-left[1])*left[0]/span)*10) / 10
			line(cls, left[0], left[1], 0, yEdge)
			line(cls, right[0], right[1], width, yEdge)
		} else {
			line(cls, a[0], a[1], z[0], z[1])
		}
	}
	b.WriteString("</g>\n<g id=\"territories\">\n")
	for _, t := range m.Territories {
		x, y := t.LabelPos[0], t.LabelPos[1]
		fmt.Fprintf(&b, `<g class="territory" data-continent="%s"><circle id="%s" cx="%g" cy="%g" r="%g" fill="%s"/><text class="name" x="%g" y="%g">%s</text></g>`+"\n",
			t.Continent, t.SVGID, x, y, radius, tint[t.Continent], x, y+radius+16, html.EscapeString(t.Name))
	}
	b.WriteString("</g>\n</svg>\n")
	return b.String()
}
