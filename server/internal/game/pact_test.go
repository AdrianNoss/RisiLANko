package game

import (
	"strings"
	"testing"
)

func TestPactOfferAcceptAndVisibility(t *testing.T) {
	g := planningGame(t, 3, nil)
	if err := g.OfferPact("anna", "ben", 3); err != nil {
		t.Fatal(err)
	}
	if v := g.ViewFor("clara"); len(v.You.Offers) != 0 || len(v.Pacts) != 0 {
		t.Fatal("Angebote sieht nur, wen sie betreffen")
	}
	if v := g.ViewFor("ben"); len(v.You.Offers) != 1 || v.You.Offers[0].From != "anna" {
		t.Fatalf("ben sieht das Angebot: %+v", v.You.Offers)
	}
	if err := g.AnswerPact("ben", "anna", true); err != nil {
		t.Fatal(err)
	}
	// In der Planung geschlossen: gilt ab der nächsten Runde, 3 Runden lang.
	p := g.PactBetween("ben", "anna")
	if p == nil || p.Since != 2 || p.Until != 4 {
		t.Fatalf("Pakt Runde 2 bis 4 erwartet: %+v", p)
	}
	if g.pactActive("anna", "ben") {
		t.Fatal("der Pakt gilt noch nicht in der laufenden Runde")
	}
	if v := g.ViewFor("clara"); len(v.Pacts) != 1 {
		t.Fatal("geschlossene Pakte sehen alle")
	}
	if err := g.OfferPact("ben", "anna", 2); err == nil {
		t.Fatal("ein zweiter Pakt mit demselben Feldherrn geht nicht")
	}
}

func TestPactInReinforceStartsNow(t *testing.T) {
	g := planningGame(t, 2, nil)
	g.Phase = PhaseReinforce
	g.Round = 3
	if err := g.OfferPact("anna", "ben", 2); err != nil {
		t.Fatal(err)
	}
	// Gegenangebot schließt den Pakt, es gilt die kürzere Laufzeit.
	if err := g.OfferPact("ben", "anna", 5); err != nil {
		t.Fatal(err)
	}
	p := g.PactBetween("anna", "ben")
	if p == nil || p.Since != 3 || p.Until != 4 || len(g.Offers) != 0 {
		t.Fatalf("Pakt Runde 3 bis 4 erwartet: %+v, Angebote %v", p, g.Offers)
	}
}

func TestPactDeclineWithdrawAndLimits(t *testing.T) {
	g := planningGame(t, 3, nil)
	for _, bad := range []struct {
		from, to string
		rounds   int
		want     string
	}{
		{"anna", "anna", 3, "kein Pakt"},
		{"anna", "niemand", 3, "kein Pakt"},
		{"anna", "ben", 0, "1 bis 10"},
		{"anna", "ben", 11, "1 bis 10"},
	} {
		if err := g.OfferPact(bad.from, bad.to, bad.rounds); err == nil || !strings.Contains(err.Error(), bad.want) {
			t.Fatalf("%+v: Fehler mit %q erwartet, bekommen %v", bad, bad.want, err)
		}
	}
	if err := g.OfferPact("anna", "ben", 3); err != nil {
		t.Fatal(err)
	}
	if err := g.AnswerPact("ben", "anna", false); err != nil || len(g.Offers) != 0 || len(g.Pacts) != 0 {
		t.Fatalf("Ablehnen entfernt das Angebot: %v %v %v", err, g.Offers, g.Pacts)
	}
	if err := g.OfferPact("anna", "clara", 3); err != nil {
		t.Fatal(err)
	}
	if err := g.AnswerPact("ben", "anna", true); err == nil {
		t.Fatal("nur der Empfänger kann annehmen")
	}
	if err := g.WithdrawPact("anna", "clara"); err != nil || len(g.Offers) != 0 {
		t.Fatalf("Zurückziehen entfernt das Angebot: %v", err)
	}
}

func TestPactTeamsNotNeeded(t *testing.T) {
	g := variantGame(t, teamSeats(1, 1, 2), Variant{Teams: true}, nil)
	ids := []string{g.Players[0].ID, g.Players[1].ID, g.Players[2].ID}
	if err := g.OfferPact(ids[0], ids[1], 3); err == nil {
		t.Fatal("im selben Team gibt es keinen Pakt")
	}
	if err := g.OfferPact(ids[0], ids[2], 3); err != nil {
		t.Fatalf("Pakt mit dem anderen Team erwartet: %v", err)
	}
}

func TestAttackingPactPartnerBreaksPact(t *testing.T) {
	g := planningGame(t, 3, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 20}, "c": {"ben", 3}, "d": {"ben", 1}, "e": {"clara", 1}})
	g.Pacts = []Pact{{A: "anna", B: "ben", Since: 1, Until: 3}, {A: "anna", B: "clara", Since: 1, Until: 3}}
	// Der Server verbietet den Angriff nicht.
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 10}}})
	g.EndPhase()
	breaches := eventsOf(g, EventBreach)
	if len(breaches) != 1 || breaches[0].Player != "anna" || breaches[0].Opponent != "ben" || breaches[0].Target != "c" {
		t.Fatalf("ein Paktbruch erwartet: %+v", breaches)
	}
	// Der Bruch steht direkt nach dem Ausmarsch, vor allen Kämpfen.
	if g.Events[0].Kind != "march" || g.Events[1].Kind != EventBreach {
		t.Fatalf("Reihenfolge march, breach erwartet: %+v", g.Events)
	}
	if g.PactBetween("anna", "ben") != nil {
		t.Fatal("der gebrochene Pakt ist aufgelöst")
	}
	if g.PactBetween("anna", "clara") == nil {
		t.Fatal("der Pakt mit clara bleibt")
	}
	v := g.ViewFor("clara")
	if len(v.Breaches) != 1 || v.Players[0].Breaches != 1 || v.Players[1].Breaches != 0 {
		t.Fatalf("alle sehen den Bruch: %+v / %+v", v.Breaches, v.Players)
	}
}

func TestBorderClashBetweenPartnersBreaksForBoth(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 10}, "c": {"ben", 10}, "d": {"ben", 1}, "e": {"ben", 1}})
	g.Pacts = []Pact{{A: "anna", B: "ben", Since: 1, Until: 2}}
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 5}}})
	mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "c", To: "b", Armies: 5}}})
	g.EndPhase()
	// Beide haben angegriffen, beide sind Paktbrecher.
	if n := len(eventsOf(g, EventBreach)); n != 2 || len(g.Breaches) != 2 {
		t.Fatalf("zwei Brüche erwartet: %d", n)
	}
	if len(g.Pacts) != 0 {
		t.Fatal("Pakt aufgelöst")
	}
}

func TestPactNotYetActiveIsNoBreach(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 20}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	g.Pacts = []Pact{{A: "anna", B: "ben", Since: 2, Until: 3}}
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 10}}})
	g.EndPhase()
	if len(eventsOf(g, EventBreach)) != 0 || g.PactBetween("anna", "ben") == nil {
		t.Fatal("ein Angriff vor Beginn des Pakts bricht ihn nicht")
	}
}

func TestSurgeIntoPartnerBreaksPact(t *testing.T) {
	g := planningGame(t, 3, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 40}, "c": {"clara", 1}, "d": {"ben", 1}, "e": {"clara", 1}})
	g.Pacts = []Pact{{A: "anna", B: "ben", Since: 1, Until: 3}}
	mustSubmit(t, g, "anna", Orders{
		Attacks: []Attack{{From: "b", To: "c", Armies: 30}},
		Surges:  []Surge{{From: "c", To: "d", Armies: 20}},
	})
	g.EndPhase()
	b := eventsOf(g, EventBreach)
	if len(b) != 1 || b[0].Opponent != "ben" || b[0].Target != "d" {
		t.Fatalf("Vorstoß auf den Paktpartner bricht den Pakt: %+v", b)
	}
	// Der Bruch erscheint erst, wenn der Vorstoß läuft, nicht beim Ausmarsch.
	if g.Events[0].Kind != "march" || g.Events[1].Kind == EventBreach {
		t.Fatal("der verdeckte Vorstoß verrät sich nicht beim Ausmarsch")
	}
}

func TestPactExpires(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 5}, "b": {"anna", 5}, "c": {"ben", 5}, "d": {"ben", 5}, "e": {"ben", 5}})
	g.Pacts = []Pact{{A: "anna", B: "ben", Since: 1, Until: 2}}
	endRound(g)
	nextRound(g) // Runde 2
	if g.Round != 2 || g.PactBetween("anna", "ben") == nil {
		t.Fatalf("Pakt gilt in Runde 2: Runde %d, %v", g.Round, g.Pacts)
	}
	endRound(g)
	nextRound(g) // Runde 3
	if g.Round != 3 || len(g.Pacts) != 0 {
		t.Fatalf("Pakt ist nach Runde 2 abgelaufen: Runde %d, %v", g.Round, g.Pacts)
	}
}

func TestSecretPactsOnlyPartnersSee(t *testing.T) {
	g := planningGame(t, 3, nil)
	g.Rules.SecretPacts = true
	if err := g.OfferPact("anna", "ben", 3); err != nil {
		t.Fatal(err)
	}
	if err := g.AnswerPact("ben", "anna", true); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"anna", "ben"} {
		if v := g.ViewFor(id); len(v.Pacts) != 1 || !v.Rules.SecretPacts {
			t.Fatalf("%s sieht den eigenen Pakt: %+v", id, v.Pacts)
		}
	}
	if v := g.ViewFor("clara"); len(v.Pacts) != 0 {
		t.Fatal("ein geheimer Pakt bleibt für andere verborgen")
	}
	if v := g.ViewFor(""); len(v.Pacts) != 0 {
		t.Fatal("ein geheimer Pakt bleibt für Zuschauer verborgen")
	}
	// Verrat wird öffentlich.
	g.Breaches = append(g.Breaches, Breach{Round: 2, Player: "anna", Victim: "ben", Target: "x"})
	if v := g.ViewFor("clara"); len(v.Breaches) != 1 || v.Players[0].Breaches != 1 {
		t.Fatal("einen Verrat sehen alle")
	}
	g.Phase = PhaseFinished
	if v := g.ViewFor("clara"); len(v.Pacts) != 1 {
		t.Fatal("nach Partieende werden geheime Pakte aufgedeckt")
	}
}

// pactGame liefert eine Partie in der Planung von Runde 3 mit einem Pakt
// zwischen anna und ben, der bis Runde 6 läuft.
func pactGame(t *testing.T) *Game {
	t.Helper()
	g := planningGame(t, 3, nil)
	g.Round = 3
	g.Pacts = []Pact{{A: "anna", B: "ben", Since: 1, Until: 6}}
	return g
}

func TestDissolvePactNeedsBoth(t *testing.T) {
	g := pactGame(t)
	if err := g.DissolvePact("anna", "ben"); err != nil {
		t.Fatal(err)
	}
	// Zweimal vorschlagen ersetzt nicht die Zustimmung des anderen.
	if err := g.DissolvePact("anna", "ben"); err != nil {
		t.Fatal(err)
	}
	if p := g.PactBetween("anna", "ben"); p == nil || p.Until != 6 {
		t.Fatalf("einseitig bleibt der Pakt bestehen: %+v", p)
	}
	if err := g.DissolvePact("ben", "anna"); err != nil {
		t.Fatal(err)
	}
	// In der Planung beendet: gilt noch in dieser Runde.
	if p := g.PactBetween("anna", "ben"); p == nil || p.Until != 3 || p.EndBy != "" || !g.pactActive("anna", "ben") {
		t.Fatalf("Pakt bis Ende von Runde 3 erwartet: %+v", p)
	}
	if err := g.DissolvePact("anna", "ben"); err == nil {
		t.Fatal("ein Pakt, der ohnehin mit dieser Runde endet, lässt sich nicht noch einmal beenden")
	}
	if len(g.Breaches) != 0 {
		t.Fatal("einvernehmlich beenden ist kein Bruch")
	}
}

func TestDissolvePactInReinforceEndsNow(t *testing.T) {
	g := pactGame(t)
	g.Phase = PhaseReinforce
	_ = g.DissolvePact("ben", "anna")
	_ = g.DissolvePact("anna", "ben")
	if g.PactBetween("anna", "ben") != nil {
		t.Fatal("vor der Planung endet der Pakt sofort")
	}
}

func TestDissolvePactBeforeItStarts(t *testing.T) {
	g := pactGame(t)
	g.Pacts[0].Since = 4
	_ = g.DissolvePact("ben", "anna")
	_ = g.DissolvePact("anna", "ben")
	if g.PactBetween("anna", "ben") != nil {
		t.Fatal("ein Pakt, der noch nicht gilt, fällt ganz weg")
	}
}

func TestKeepPactDropsProposal(t *testing.T) {
	for _, who := range [][2]string{{"anna", "ben"}, {"ben", "anna"}} {
		g := pactGame(t)
		_ = g.DissolvePact("anna", "ben")
		if err := g.KeepPact(who[0], who[1]); err != nil {
			t.Fatal(err)
		}
		if p := g.PactBetween("anna", "ben"); p == nil || p.EndBy != "" || p.Until != 6 {
			t.Fatalf("Pakt läuft weiter: %+v", p)
		}
		if err := g.KeepPact(who[0], who[1]); err == nil {
			t.Fatal("ohne Vorschlag gibt es nichts abzulehnen")
		}
	}
}

func TestDissolvePactProposalIsPrivate(t *testing.T) {
	g := pactGame(t)
	if err := g.DissolvePact("clara", "ben"); err == nil {
		t.Fatal("ohne Pakt gibt es nichts zu beenden")
	}
	_ = g.DissolvePact("anna", "ben")
	for id, want := range map[string]string{"anna": "anna", "ben": "anna", "clara": "", "": ""} {
		if got := g.ViewFor(id).Pacts[0].EndBy; got != want {
			t.Fatalf("%q sieht EndBy %q, erwartet %q", id, got, want)
		}
	}
	if g.Pacts[0].EndBy != "anna" {
		t.Fatal("die Ansicht ändert den Pakt nicht")
	}
}

func TestBotAgreesToDissolvePact(t *testing.T) {
	g := pactGame(t)
	g.Phase = PhaseReinforce
	g.Player("ben").Bot = BotEasy
	if err := g.DissolvePact("anna", "ben"); err != nil {
		t.Fatal(err)
	}
	if g.PactBetween("anna", "ben") != nil {
		t.Fatal("eine KI stimmt dem Ende sofort zu")
	}
}
