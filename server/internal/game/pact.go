package game

import (
	"errors"
	"slices"
)

// Bündnisse: Zwei Feldherren schließen einen Waffenstillstand für ein paar
// Runden. Der Server verbietet keinen Angriff auf den Paktpartner, aber wer
// ihn trotzdem angreift, bricht den Pakt, und das sehen alle.

// Grenzen für die Laufzeit eines Pakts in Runden.
const (
	MinPactRounds     = 1
	MaxPactRounds     = 10
	DefaultPactRounds = 3
)

// Pact ist ein geschlossener Waffenstillstand zwischen A und B. Er gilt von
// Runde Since bis einschließlich Runde Until. Pakte sind öffentlich, außer
// das Admin-Panel stellt geheime Bündnisse ein (Rules.SecretPacts).
type Pact struct {
	A     string `json:"a"`
	B     string `json:"b"`
	Since int    `json:"since"`
	Until int    `json:"until"`
	// EndBy hat vorgeschlagen, den Pakt vorzeitig zu beenden. Das sehen nur die beiden Partner.
	EndBy string `json:"endBy,omitempty"`
}

// PactOffer ist ein offenes Angebot. Nur Anbieter und Empfänger sehen es.
type PactOffer struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Rounds int    `json:"rounds"`
}

// Breach ist ein gebrochener Pakt: Player hat Victim in Runde Round angegriffen.
type Breach struct {
	Round  int    `json:"round"`
	Player string `json:"player"`
	Victim string `json:"victim"`
	Target string `json:"target"`
}

func (p Pact) has(id string) bool { return p.A == id || p.B == id }

func (p Pact) between(a, b string) bool {
	return (p.A == a && p.B == b) || (p.A == b && p.B == a)
}

// pactStart ist die erste Runde, in der ein jetzt geschlossener Pakt gilt:
// vor der Planung die laufende Runde, danach die nächste. So kann niemand
// einen Pakt annehmen, während schon ein Angriff auf ihn geplant ist.
func (g *Game) pactStart() int {
	switch g.Phase {
	case PhasePlacement:
		return 1
	case PhaseReinforce:
		return g.Round
	default:
		return g.Round + 1
	}
}

// PactBetween liefert den Pakt zwischen a und b (laufend oder kommend) oder nil.
func (g *Game) PactBetween(a, b string) *Pact {
	for i := range g.Pacts {
		if g.Pacts[i].between(a, b) {
			return &g.Pacts[i]
		}
	}
	return nil
}

// visiblePacts sind die Pakte, die playerID sehen darf: bei geheimen
// Bündnissen bis zum Partieende nur die eigenen. Brüche bleiben öffentlich.
func (g *Game) visiblePacts(playerID string) []Pact {
	out := []Pact{}
	for _, p := range g.Pacts {
		if !g.Rules.SecretPacts || g.Phase == PhaseFinished || p.has(playerID) {
			if !p.has(playerID) {
				p.EndBy = ""
			}
			out = append(out, p)
		}
	}
	return out
}

// pactActive: Gilt zwischen a und b in der laufenden Runde ein Pakt?
func (g *Game) pactActive(a, b string) bool {
	if a == "" || b == "" || a == b {
		return false
	}
	p := g.PactBetween(a, b)
	return p != nil && p.Since <= g.Round && g.Round <= p.Until
}

func (g *Game) pactPartner(playerID, other string) (*Player, *Player, error) {
	p := g.Player(playerID)
	if p == nil || p.Eliminated {
		return nil, nil, errors.New("Du spielst in dieser Partie nicht mit.")
	}
	if g.Phase == PhaseFinished {
		return nil, nil, errors.New("Die Partie ist schon entschieden.")
	}
	o := g.Player(other)
	if o == nil || o.Eliminated || o.ID == p.ID {
		return nil, nil, errors.New("Mit diesem Feldherrn ist kein Pakt möglich.")
	}
	return p, o, nil
}

// OfferPact bietet other einen Waffenstillstand für rounds Runden an. Liegt
// schon ein Angebot von other vor, ist der Pakt damit geschlossen.
func (g *Game) OfferPact(playerID, other string, rounds int) error {
	if g.Rules.NoPacts {
		return errors.New("Bündnisse sind im Admin-Panel abgeschaltet.")
	}
	p, o, err := g.pactPartner(playerID, other)
	if err != nil {
		return err
	}
	if rounds < MinPactRounds || rounds > MaxPactRounds {
		return errors.New("Ein Pakt dauert 1 bis 10 Runden.")
	}
	if g.allied(p.ID, o.ID) {
		return errors.New("Ihr seid im selben Team.")
	}
	if g.PactBetween(p.ID, o.ID) != nil {
		return errors.New("Mit diesem Feldherrn hast du schon einen Pakt.")
	}
	for i, off := range g.Offers {
		if off.From == o.ID && off.To == p.ID {
			// Gegenangebot: beide wollen, es gilt die kürzere Laufzeit.
			g.Offers = slices.Delete(g.Offers, i, i+1)
			g.conclude(o.ID, p.ID, min(off.Rounds, rounds))
			return nil
		}
		if off.From == p.ID && off.To == o.ID {
			g.Offers[i].Rounds = rounds
			return nil
		}
	}
	g.Offers = append(g.Offers, PactOffer{From: p.ID, To: o.ID, Rounds: rounds})
	return nil
}

// AnswerPact nimmt das Angebot von other an oder lehnt es ab.
func (g *Game) AnswerPact(playerID, other string, accept bool) error {
	if accept {
		if _, _, err := g.pactPartner(playerID, other); err != nil {
			return err
		}
	}
	for i, off := range g.Offers {
		if off.From == other && off.To == playerID {
			g.Offers = slices.Delete(g.Offers, i, i+1)
			if accept {
				g.conclude(other, playerID, off.Rounds)
			}
			return nil
		}
	}
	return errors.New("Dieses Angebot gibt es nicht mehr.")
}

// WithdrawPact zieht das eigene Angebot an other zurück.
func (g *Game) WithdrawPact(playerID, other string) error {
	for i, off := range g.Offers {
		if off.From == playerID && off.To == other {
			g.Offers = slices.Delete(g.Offers, i, i+1)
			return nil
		}
	}
	return errors.New("Dieses Angebot gibt es nicht mehr.")
}

// DissolvePact schlägt other vor, den gemeinsamen Pakt vorzeitig zu beenden,
// oder stimmt dessen Vorschlag zu. Erst wenn beide wollen, endet der Pakt.
func (g *Game) DissolvePact(playerID, other string) error {
	_, o, err := g.pactPartner(playerID, other)
	if err != nil {
		return err
	}
	p := g.PactBetween(playerID, other)
	if p == nil {
		return errors.New("Mit diesem Feldherrn hast du keinen Pakt.")
	}
	// Spiegelbild von pactStart: Ab der Planung gilt der Pakt noch bis zum
	// Rundenende, sonst würde ein schon geplanter Angriff nachträglich erlaubt.
	last := g.pactStart() - 1
	if p.Until <= last {
		return errors.New("Dieser Pakt endet ohnehin mit dieser Runde.")
	}
	// Eine KI stimmt immer zu.
	if p.EndBy != other && o.Bot == "" {
		p.EndBy = playerID
		return nil
	}
	p.EndBy = ""
	p.Until = last
	if p.Until < max(p.Since, g.Round) {
		g.endPact(playerID, other)
	}
	return nil
}

// KeepPact verwirft den Vorschlag, den Pakt mit other zu beenden: Der eine
// zieht ihn zurück, der andere lehnt ihn ab.
func (g *Game) KeepPact(playerID, other string) error {
	p := g.PactBetween(playerID, other)
	if p == nil || p.EndBy == "" {
		return errors.New("Diesen Vorschlag gibt es nicht mehr.")
	}
	p.EndBy = ""
	return nil
}

func (g *Game) conclude(a, b string, rounds int) {
	since := g.pactStart()
	g.Pacts = append(g.Pacts, Pact{A: a, B: b, Since: since, Until: since + rounds - 1})
}

// breakPact vermerkt den Bruch für alle, wenn zwischen player und victim
// gerade ein Pakt gilt. Aufgelöst wird der Pakt erst mit endPact, damit beide
// Seiten eines Grenzgefechts als Paktbrecher zählen.
func (g *Game) breakPact(player, victim, target string) bool {
	if !g.pactActive(player, victim) {
		return false
	}
	g.Breaches = append(g.Breaches, Breach{Round: g.Round, Player: player, Victim: victim, Target: target})
	return true
}

// endPact löst den Pakt zwischen a und b auf.
func (g *Game) endPact(a, b string) {
	g.Pacts = slices.DeleteFunc(g.Pacts, func(p Pact) bool { return p.between(a, b) })
}

// expirePacts räumt zu Beginn einer Runde abgelaufene Pakte und Pakte und
// Angebote ausgeschiedener Spieler weg.
func (g *Game) expirePacts() {
	out := func(id string) bool { p := g.Player(id); return p == nil || p.Eliminated }
	g.Pacts = slices.DeleteFunc(g.Pacts, func(p Pact) bool { return p.Until < g.Round || out(p.A) || out(p.B) })
	g.Offers = slices.DeleteFunc(g.Offers, func(o PactOffer) bool { return out(o.From) || out(o.To) })
}

// breachCount zählt, wie oft ein Spieler einen Pakt gebrochen hat.
func (g *Game) breachCount(playerID string) int {
	n := 0
	for _, b := range g.Breaches {
		if b.Player == playerID {
			n++
		}
	}
	return n
}
