package lobby

// MaxSeats ist die höchste Zahl an Plätzen in einer Partie.
const MaxSeats = 10

// MaxNameLength ist die Höchstlänge eines Spielernamens in Zeichen.
const MaxNameLength = 20

// Color ist eine Spielerfarbe mit Wappen, damit Farben auch für Farbenblinde
// unterscheidbar bleiben. Die Liste muss zu client/src/constants.ts passen.
type Color struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Hex   string `json:"hex"`
	Crest string `json:"crest"`
}

var Colors = []Color{
	{"rot", "Rot", "#a8322d", "Löwe"},
	{"blau", "Blau", "#2f4f8f", "Anker"},
	{"gruen", "Grün", "#3f6e3a", "Eiche"},
	{"gelb", "Gelb", "#c9a227", "Sonne"},
	{"violett", "Violett", "#6b3f7f", "Krone"},
	{"orange", "Orange", "#c46a24", "Flamme"},
	{"tuerkis", "Türkis", "#2f7f7a", "Welle"},
	{"braun", "Braun", "#6e4a2e", "Bär"},
	{"grau", "Grau", "#5d5d5d", "Turm"},
	{"rosa", "Rosa", "#b0577d", "Rose"},
}

func validColor(id string) bool {
	for _, c := range Colors {
		if c.ID == id {
			return true
		}
	}
	return false
}
