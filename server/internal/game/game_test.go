package game

import (
	"math/rand/v2"
	"path/filepath"
	"strings"
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

// Testkarte:  a - b - c - d     b - e (See)     Kontinent west = a, b; ost = c, d, e
func testMap() *gamemap.Map {
	return &gamemap.Map{
		ID: "test", Name: "Test", MaxPlayers: 4,
		Continents: []gamemap.Continent{{ID: "west", Name: "West", Bonus: 2}, {ID: "ost", Name: "Ost", Bonus: 3}},
		Territories: []gamemap.Territory{
			{ID: "a", Name: "A", Continent: "west", SVGID: "t-a"},
			{ID: "b", Name: "B", Continent: "west", SVGID: "t-b"},
			{ID: "c", Name: "C", Continent: "ost", SVGID: "t-c"},
			{ID: "d", Name: "D", Continent: "ost", SVGID: "t-d"},
			{ID: "e", Name: "E", Continent: "ost", SVGID: "t-e"},
		},
		Links: []gamemap.Link{
			{A: "a", B: "b", Type: gamemap.Land}, {A: "b", B: "c", Type: gamemap.Land},
			{A: "c", B: "d", Type: gamemap.Land}, {A: "b", B: "e", Type: gamemap.Sea},
		},
	}
}

func seats(n int) []Seat {
	names := []string{"anna", "ben", "clara", "dora"}
	var s []Seat
	for i := range n {
		s = append(s, Seat{ID: names[i], Name: names[i], Color: names[i]})
	}
	return s
}

// planningGame liefert eine Partie in der Planung mit festgelegtem Besitz.
func planningGame(t *testing.T, players int, board map[string]TerritoryState) *Game {
	t.Helper()
	g, err := New(testMap(), seats(players), DefaultRules(), Variant{}, rand.New(rand.NewPCG(1, 2)))
	if err != nil {
		t.Fatal(err)
	}
	for id, st := range board {
		*g.Territories[id] = st
	}
	g.Phase = PhasePlanning
	g.Round = 1
	for _, p := range g.Players {
		p.Budget = 0
	}
	return g
}

func mustSubmit(t *testing.T, g *Game, player string, o Orders) {
	t.Helper()
	if err := g.Submit(player, o); err != nil {
		t.Fatalf("%s: %v", player, err)
	}
}

func expectReject(t *testing.T, g *Game, player string, o Orders, want string) {
	t.Helper()
	err := g.Submit(player, o)
	if err == nil || !strings.Contains(err.Error(), want) {
		t.Fatalf("Fehler mit %q erwartet, bekommen: %v", want, err)
	}
}

func eventsOf(g *Game, kind string) []Event {
	var list []Event
	for _, e := range g.Events {
		if e.Kind == kind {
			list = append(list, e)
		}
	}
	return list
}

func TestNewDealsAllTerritories(t *testing.T) {
	l, err := gamemap.LoadDir(filepath.Join("..", "..", "..", "maps", "erde"))
	if err != nil {
		t.Fatal(err)
	}
	seats10 := make([]Seat, 10)
	for i := range seats10 {
		seats10[i] = Seat{ID: string(rune('a' + i))}
	}
	g, err := New(l.Map, seats10, DefaultRules(), Variant{}, rand.New(rand.NewPCG(7, 7)))
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range g.Players {
		if n := g.territoryCount(p.ID); n != 6 {
			t.Errorf("%s hat %d Gebiete, 6 erwartet", p.ID, n)
		}
		if p.Budget != 18-6 {
			t.Errorf("%s: %d Startarmeen zum Setzen, 12 erwartet", p.ID, p.Budget)
		}
	}
	if len(g.deck) != 60+JokersPerDeck {
		t.Errorf("60 Gebietskarten und %d Joker erwartet, %d", JokersPerDeck, len(g.deck))
	}
}

func TestPlacementPhase(t *testing.T) {
	g, _ := New(testMap(), seats(2), DefaultRules(), Variant{}, rand.New(rand.NewPCG(3, 4)))
	anna := g.Player("anna")
	own := ""
	for id, st := range g.Territories {
		if st.Owner == "anna" {
			own = id
		}
	}
	expectReject(t, g, "anna", Orders{Attacks: []Attack{{From: own, To: "x", Armies: 1}}}, "nur Armeen gesetzt")
	expectReject(t, g, "anna", Orders{Reinforce: map[string]int{own: anna.Budget + 1}}, "nur")
	mustSubmit(t, g, "anna", Orders{Reinforce: map[string]int{own: anna.Budget}})
	before := g.Territories[own].Armies
	budget := anna.Budget
	g.EndPhase()
	if g.Phase != PhaseReinforce || g.Round != 1 {
		t.Fatalf("nach der Verteilung beginnt Runde 1 mit der Verstärkung, ist %s/%d", g.Phase, g.Round)
	}
	if g.Territories[own].Armies != before+budget {
		t.Fatalf("Startarmeen nicht gesetzt: %d statt %d", g.Territories[own].Armies, before+budget)
	}
	total := 0
	for _, st := range g.Territories {
		if st.Owner == "ben" {
			total += st.Armies
		}
	}
	if total != 40 {
		t.Fatalf("Ben hat nichts gesetzt, seine Armeen müssen zufällig verteilt sein: %d statt 40", total)
	}
}

func TestReinforcementWithContinentBonus(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{
		"a": {"anna", 1}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"anna", 1},
	})
	if n := g.Reinforcement("anna"); n != 3+2 {
		t.Fatalf("Anna: 3 + Westbonus 2 erwartet, %d", n)
	}
	if n := g.Reinforcement("ben"); n != 3 {
		t.Fatalf("Ben: Mindestnachschub 3 erwartet, %d", n)
	}
}

func TestOrderValidation(t *testing.T) {
	board := map[string]TerritoryState{"a": {"anna", 5}, "b": {"anna", 3}, "c": {"ben", 2}, "d": {"ben", 2}, "e": {"ben", 2}}
	g := planningGame(t, 2, board)
	expectReject(t, g, "anna", Orders{Attacks: []Attack{{From: "a", To: "c", Armies: 1}}}, "grenzt nicht")
	expectReject(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 3}}}, "eine muss bleiben")
	expectReject(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 1}, {From: "b", To: "e", Armies: 2}}}, "eine muss bleiben")
	expectReject(t, g, "anna", Orders{Surges: []Surge{{From: "c", To: "d", Armies: 1}}}, "braucht einen Angriff")
	expectReject(t, g, "anna", Orders{Move: &Move{From: "a", To: "b", Armies: 1}}, "Bewegungsphase")
	expectReject(t, g, "anna", Orders{Reinforce: map[string]int{"c": 1}}, "gehört dir nicht")
	// Verstärkung zählt für die Angriffsstärke mit.
	g.Player("anna").Budget = 3
	mustSubmit(t, g, "anna", Orders{Reinforce: map[string]int{"b": 3}, Attacks: []Attack{{From: "b", To: "c", Armies: 5}}})
}

func TestMoveNeedsConnectedTerritories(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 5}, "b": {"ben", 1}, "c": {"anna", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	g.Phase = PhaseMove
	expectReject(t, g, "anna", Orders{Move: &Move{From: "a", To: "c", Armies: 2}}, "nicht über eigene Gebiete verbunden")
	expectReject(t, g, "anna", Orders{Move: &Move{From: "a", To: "b", Armies: 1}}, "zwei eigenen")
	expectReject(t, g, "anna", Orders{Attacks: []Attack{{From: "a", To: "b", Armies: 1}}}, "nur einmal verschoben")
}

func TestNormalAttackConquersAndDrawsCard(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 30}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 25}}})
	g.EndPhase()
	if g.Phase != PhaseReview {
		t.Fatalf("Rückblick erwartet, %s", g.Phase)
	}
	if g.Territories["c"].Owner != "anna" {
		t.Fatal("25 gegen 1 muss erobern")
	}
	if b := g.Territories["b"].Armies; b != 5 {
		t.Fatalf("in b bleiben 5, sind %d", b)
	}
	battles := eventsOf(g, "battle")
	if len(battles) != 1 || battles[0].Stage != StageNormal || battles[0].Winner != "anna" {
		t.Fatalf("ein normaler Kampf erwartet: %+v", battles)
	}
	if len(g.Player("anna").Cards) != 1 || len(g.Player("ben").Cards) != 0 {
		t.Fatal("nur wer erobert, zieht eine Karte")
	}
	g.EndPhase() // Bewegungsphase
	g.EndPhase()
	if g.Phase != PhaseReinforce || g.Round != 2 {
		t.Fatal("nach Rückblick und Bewegung beginnt Runde 2")
	}
}

func TestMutualAttackIsBorderClash(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 4}, "c": {"ben", 10}, "d": {"ben", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "c", To: "b", Armies: 9}}})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 3}}})
	g.EndPhase()
	clashes := eventsOf(g, "clash")
	if len(clashes) != 1 || clashes[0].Stage != StageBorderClash {
		t.Fatalf("gegenseitiger Angriff an derselben Grenze ist ein Grenzgefecht: %+v", g.Events)
	}
	march := eventsOf(g, "march")
	if len(march) != 1 || len(march[0].Attacks) != 2 {
		t.Fatal("Ausmarsch mit beiden Angriffen erwartet")
	}
}

func TestMultiFrontStrongestFirst(t *testing.T) {
	g := planningGame(t, 3, map[string]TerritoryState{"a": {"anna", 1}, "b": {"clara", 2}, "c": {"ben", 8}, "d": {"ben", 1}, "e": {"anna", 20}})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "e", To: "b", Armies: 15}}})
	mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "c", To: "b", Armies: 6}}})
	g.EndPhase()
	battles := eventsOf(g, "battle")
	if len(battles) < 1 || battles[0].Stage != StageSpoils || battles[0].Player != "anna" {
		t.Fatalf("stärkster Angreifer zuerst, Stufe 2: %+v", battles)
	}
	for _, b := range battles {
		if b.Stage != StageSpoils {
			t.Fatalf("alle Kämpfe um b sind Mehrfrontenangriffe: %+v", b)
		}
	}
}

func TestSurgeOnlyAfterConquestAndHidden(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 40}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "anna", Orders{
		Attacks: []Attack{{From: "b", To: "c", Armies: 30}},
		Surges:  []Surge{{From: "c", To: "d", Armies: 20}},
	})
	if v := g.ViewFor("ben"); v.You.Orders != nil {
		t.Fatal("fremde Befehle bleiben verborgen")
	}
	if v := g.ViewFor("anna"); v.You.Orders == nil || len(v.You.Orders.Surges) != 1 {
		t.Fatal("eigene Befehle sind sichtbar")
	}
	g.EndPhase()
	surges := []Event{}
	for _, e := range eventsOf(g, "battle") {
		if e.Stage == StageSurge {
			surges = append(surges, e)
		}
	}
	if len(surges) != 1 || g.Territories["d"].Owner != "anna" {
		t.Fatalf("Vorstoß nach erfolgreicher Eroberung erwartet: %+v", g.Events)
	}
	for _, a := range eventsOf(g, "march")[0].Attacks {
		if a.To == "d" {
			t.Fatal("Vorstöße erscheinen nicht im Ausmarsch")
		}
	}
}

func TestSurgeSkippedWhenConquestFails(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 2}, "c": {"ben", 30}, "d": {"ben", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 1}}, Surges: []Surge{{From: "c", To: "d", Armies: 1}}})
	g.EndPhase()
	for _, e := range g.Events {
		if e.Stage == StageSurge {
			t.Fatal("ohne Eroberung kein Vorstoß")
		}
	}
}

func TestMovePhaseAfterBattles(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 6}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	g.EndPhase() // Auflösung ohne Angriffe
	if g.Phase != PhaseReview {
		t.Fatalf("Rückblick erwartet, %s", g.Phase)
	}
	g.EndPhase()
	if g.Phase != PhaseMove || g.Round != 1 {
		t.Fatalf("nach den Kämpfen kommt die Bewegungsphase derselben Runde: %s/%d", g.Phase, g.Round)
	}
	expectReject(t, g, "anna", Orders{Move: &Move{From: "a", To: "b", Armies: 6}}, "eine muss bleiben")
	mustSubmit(t, g, "anna", Orders{Move: &Move{From: "a", To: "b", Armies: 5}})
	g.EndPhase()
	if g.Territories["a"].Armies != 1 || g.Territories["b"].Armies != 6 {
		t.Fatalf("Verschieben a->b: %+v %+v", g.Territories["a"], g.Territories["b"])
	}
	if moves := eventsOf(g, "move"); len(moves) != 1 || moves[0].Armies != 5 {
		t.Fatalf("ein Verschiebe-Ereignis mit 5 Armeen erwartet: %+v", g.Events)
	}
	if g.Phase != PhaseReinforce || g.Round != 2 {
		t.Fatalf("nach dem Verschieben endet die Runde: %s/%d", g.Phase, g.Round)
	}
}

func TestTradeAndTerritoryBonus(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	anna := g.Player("anna")
	anna.Cards = []Card{{1, "a", Soldier}, {2, "c", Rider}, {3, "d", Cannon}, {4, "e", Soldier}}
	anna.Budget = 3
	expectReject(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}}, "Verstärkungsphase")
	g.Phase = PhaseReinforce
	expectReject(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 1}}}, "nur Armeen gesetzt")
	expectReject(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 4}}}, "drei gleiche Einheiten")
	expectReject(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 9}}}, "nicht eintauschen")
	expectReject(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}, Reinforce: map[string]int{"b": 16}}, "nur 15")
	// Zwei Gebiete für 3 + 10 + 2 (Gebietsbonus) = 15 Armeen: höchstens 8 pro Gebiet statt 5.
	expectReject(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}, Reinforce: map[string]int{"b": 13}}, "höchstens 8")
	mustSubmit(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}, Reinforce: map[string]int{"a": 7, "b": 8}})
	g.EndPhase()
	if g.Phase != PhasePlanning || anna.Submitted || g.Round != 1 {
		t.Fatalf("nach der Verstärkung beginnt die Planung derselben Runde: %s/%d", g.Phase, g.Round)
	}
	if ch := g.ChangedTerritories(); len(ch) != 2 {
		t.Fatalf("a und b haben sich verändert: %v", ch)
	}
	if g.Territories["a"].Armies != 1+7 {
		t.Fatalf("nur die 7 gesetzten Armeen auf a erwartet, a hat %d", g.Territories["a"].Armies)
	}
	if g.Territories["b"].Armies != 1+8 {
		t.Fatalf("b soll 9 haben, hat %d", g.Territories["b"].Armies)
	}
	if len(anna.Cards) != 1 {
		t.Fatal("eingetauschte Karten verlassen die Hand")
	}
}

func TestForcedTradeAtFiveCards(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	g.Phase = PhaseMove
	anna := g.Player("anna")
	anna.Cards = []Card{{1, "c", Soldier}, {2, "c", Soldier}, {3, "d", Soldier}, {4, "e", Rider}, {5, "e", Cannon}}
	g.EndPhase()
	if len(anna.Cards) != 2 {
		t.Fatalf("mit 5 Karten wird ein Satz getauscht, übrig %d", len(anna.Cards))
	}
	if anna.Budget != 3+2+10 {
		t.Fatalf("Nachschub 3 + Westbonus 2 + gemischter Satz 10 erwartet, %d", anna.Budget)
	}
}

func TestEliminationAndVictory(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"anna", 1}, "d": {"anna", 40}, "e": {"anna", 1}})
	*g.Territories["c"] = TerritoryState{"ben", 1}
	g.Player("ben").Cards = []Card{{7, "a", Cannon}}
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "d", To: "c", Armies: 39}}})
	g.EndPhase()
	if !g.Player("ben").Eliminated {
		t.Fatal("Ben hat kein Gebiet mehr")
	}
	if g.Phase != PhaseFinished || g.Winner != "anna" {
		t.Fatalf("Anna gewinnt, Phase %s, Sieger %q", g.Phase, g.Winner)
	}
	if n := len(g.Player("anna").Cards); n != 2 {
		t.Fatalf("Anna erbt Bens Karte und zieht eine eigene: %d Karten", n)
	}
}

func TestAllSubmittedIgnoresDisconnected(t *testing.T) {
	g := planningGame(t, 3, map[string]TerritoryState{"a": {"anna", 1}, "b": {"ben", 1}, "c": {"clara", 1}, "d": {"clara", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "anna", Orders{})
	mustSubmit(t, g, "ben", Orders{})
	if g.AllSubmitted(func(string) bool { return true }) {
		t.Fatal("Clara fehlt noch")
	}
	if !g.AllSubmitted(func(id string) bool { return id != "clara" }) {
		t.Fatal("getrennte Spieler halten die Runde nicht auf")
	}
}

// scriptedRoller zieht sich nach n Würfen zurück und merkt sich, was er sah.
type scriptedRoller struct {
	retreatAfter int
	seen         []LiveBattle
}

func (s *scriptedRoller) Next(b *LiveBattle) Decision {
	s.seen = append(s.seen, *b)
	if b.CanRetreat && len(b.Rolls) >= s.retreatAfter {
		return DecideRetreat
	}
	return DecideRoll
}

func TestRetreatReturnsArmies(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 21}, "c": {"ben", 30}, "d": {"ben", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 20}}})
	g.StartResolution()
	if g.Phase != PhaseResolving {
		t.Fatalf("Auflösung erwartet, %s", g.Phase)
	}
	roller := &scriptedRoller{retreatAfter: 1}
	var emitted []string
	g.Resolve(roller, func(e Event) { emitted = append(emitted, e.Kind) })
	if len(roller.seen) != 2 || roller.seen[0].Attacker != "anna" || roller.seen[0].Target != "c" || roller.seen[0].Armies != 20 {
		t.Fatalf("Roller sieht den laufenden Kampf vor jedem Wurf: %+v", roller.seen)
	}
	battle := eventsOf(g, "battle")[0]
	if !battle.Retreat || battle.Winner != "ben" || len(battle.Rolls) != 1 {
		t.Fatalf("Rückzug nach einem Wurf erwartet: %+v", battle)
	}
	back := 20 - battle.Rolls[0].ALoss
	if got := g.Territories["b"].Armies; got != 1+back {
		t.Fatalf("Überlebende kehren nach b zurück: %d statt %d", got, 1+back)
	}
	if g.Live != nil {
		t.Fatal("nach der Auflösung läuft kein Kampf mehr")
	}
	if len(emitted) != len(g.Events) {
		t.Fatalf("jeder Schritt wird gemeldet: %v", emitted)
	}
}

func TestNoRetreatInBorderClash(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 10}, "c": {"ben", 10}, "d": {"ben", 1}, "e": {"ben", 1}})
	mustSubmit(t, g, "ben", Orders{Attacks: []Attack{{From: "c", To: "b", Armies: 9}}})
	mustSubmit(t, g, "anna", Orders{Attacks: []Attack{{From: "b", To: "c", Armies: 9}}})
	g.StartResolution()
	roller := &scriptedRoller{retreatAfter: 0}
	g.Resolve(roller, nil)
	if roller.seen[0].Kind != "clash" || roller.seen[0].CanRetreat {
		t.Fatalf("im Grenzgefecht ist kein Rückzug möglich: %+v", roller.seen[0])
	}
	if c := eventsOf(g, "clash"); len(c) != 1 || c[0].Winner == "" && len(c[0].Rolls) == 0 {
		t.Fatalf("Grenzgefecht muss ausgekämpft werden: %+v", c)
	}
}

func TestSetValueWithJokers(t *testing.T) {
	r := DefaultRules()
	c := func(s ...Symbol) [3]Card { return [3]Card{{Symbol: s[0]}, {Symbol: s[1]}, {Symbol: s[2]}} }
	cases := []struct {
		set  [3]Card
		want int
	}{
		{c(Soldier, Soldier, Soldier), 4},
		{c(Rider, Rider, Rider), 6},
		{c(Cannon, Cannon, Cannon), 8},
		{c(Soldier, Rider, Cannon), 10},
		{c(Soldier, Soldier, Rider), 0},
		{c(Cannon, Cannon, Joker), 8},
		{c(Soldier, Soldier, Joker), 4},
		{c(Soldier, Cannon, Joker), 10},
		{c(Rider, Joker, Joker), 10},
		{c(Joker, Joker, Joker), 10},
	}
	for _, tc := range cases {
		if got := r.SetValue(tc.set); got != tc.want {
			t.Errorf("%v: %d statt %d", tc.set, got, tc.want)
		}
	}
}

func TestDeckHasJokersAndThreeUnits(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	count := map[Symbol]int{}
	for _, c := range g.deck {
		count[c.Symbol]++
		if (c.Symbol == Joker) != (c.Territory == "") {
			t.Fatalf("nur Joker haben kein Gebiet: %+v", c)
		}
	}
	if count[Joker] != JokersPerDeck || len(g.deck) != len(g.Map.Territories)+JokersPerDeck {
		t.Fatalf("Stapel: %v", count)
	}
}

func TestJokerTradeGivesNoTerritoryBonus(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	anna := g.Player("anna")
	anna.Cards = []Card{{1, "c", Cannon}, {2, "d", Cannon}, {3, "", Joker}}
	anna.Budget = 3
	g.Phase = PhaseReinforce
	mustSubmit(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}, Reinforce: map[string]int{"a": 5, "b": 6}})
	g.EndPhase()
	if g.Territories["b"].Armies != 7 || g.Territories["a"].Armies != 6 {
		t.Fatalf("drei Kanonen mit Joker = 8, kein Gebietsbonus: a %d, b %d", g.Territories["a"].Armies, g.Territories["b"].Armies)
	}
}

func TestReinforceCapPerTerritory(t *testing.T) {
	board := map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"anna", 1}, "d": {"ben", 1}, "e": {"ben", 1}}
	g := planningGame(t, 2, board)
	g.Phase = PhaseReinforce
	anna := g.Player("anna")
	anna.Budget = 12
	// Drei Gebiete reichen für 12 Armeen: höchstens 5 pro Gebiet.
	expectReject(t, g, "anna", Orders{Reinforce: map[string]int{"a": 6, "b": 6}}, "höchstens 5")
	mustSubmit(t, g, "anna", Orders{Reinforce: map[string]int{"a": 5}})
	// Nicht gesetzte Armeen landen zufällig, aber auch höchstens 5 pro Gebiet.
	g.EndPhase()
	for _, id := range []string{"a", "b", "c"} {
		if n := g.Territories[id].Armies; n > 1+5 {
			t.Fatalf("%s hat %d Armeen, mehr als 5 neue", id, n)
		}
	}
	if sum := g.Territories["a"].Armies + g.Territories["b"].Armies + g.Territories["c"].Armies; sum != 3+12 {
		t.Fatalf("alle 12 Armeen müssen stehen, Summe %d", sum)
	}

	// Ben hat zwei Gebiete und 14 Armeen: dann sind 7 pro Gebiet erlaubt.
	g.Phase = PhaseReinforce
	ben := g.Player("ben")
	ben.Budget = 14
	expectReject(t, g, "ben", Orders{Reinforce: map[string]int{"d": 8}}, "höchstens 7")
	mustSubmit(t, g, "ben", Orders{Reinforce: map[string]int{"d": 7, "e": 7}})
}

func TestTradeNowBanksUntilNextReinforcement(t *testing.T) {
	g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 3}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
	anna := g.Player("anna")
	anna.Cards = []Card{{1, "a", Soldier}, {2, "c", Rider}, {3, "d", Cannon}, {4, "e", Soldier}}
	if err := g.TradeNow("anna", [3]int{1, 2, 4}); err == nil {
		t.Fatal("ungültiger Satz muss abgelehnt werden")
	}
	if err := g.TradeNow("anna", [3]int{1, 2, 9}); err == nil {
		t.Fatal("fremde Karte muss abgelehnt werden")
	}
	if err := g.TradeNow("anna", [3]int{1, 2, 3}); err != nil {
		t.Fatalf("Tausch in der Planung: %v", err)
	}
	if len(anna.Cards) != 1 || anna.Budget != 0 || g.Territories["a"].Armies != 3 {
		t.Fatalf("Karten weg, aber noch kein Nachschub: %d Karten, Budget %d, a %d", len(anna.Cards), anna.Budget, g.Territories["a"].Armies)
	}
	if v := g.ViewFor("anna"); v.You.Banked != g.Rules.SetMixed+g.Rules.TerritoryBonus {
		t.Fatalf("Ansicht zeigt %d gutgeschrieben", v.You.Banked)
	}
	g.EndPhase() // Auflösung ohne Angriffe
	g.EndPhase() // Rückblick -> Bewegung
	g.EndPhase() // Bewegung -> neue Runde
	if g.Phase != PhaseReinforce {
		t.Fatalf("Verstärkung erwartet, %s", g.Phase)
	}
	if want := g.Reinforcement("anna") + g.Rules.SetMixed + g.Rules.TerritoryBonus; anna.Budget != want {
		t.Fatalf("Nachschub %d erwartet, %d", want, anna.Budget)
	}
	if g.Territories["a"].Armies != 3 || anna.Banked != 0 {
		t.Fatalf("der Gebietsbonus ist frei verfügbar, a hat %d", g.Territories["a"].Armies)
	}
	if err := g.TradeNow("anna", [3]int{1, 2, 3}); err == nil {
		t.Fatal("in der Verstärkung wird über die Befehle getauscht")
	}
}

// Jede eingetauschte Karte mit einem eigenen Gebiet bringt den Bonus zum
// freien Nachschub, egal auf welchem Weg getauscht wird.
func TestTerritoryBonusForEveryOwnedCard(t *testing.T) {
	newGame := func(t *testing.T) (*Game, *Player) {
		g := planningGame(t, 2, map[string]TerritoryState{"a": {"anna", 1}, "b": {"anna", 1}, "c": {"ben", 1}, "d": {"ben", 1}, "e": {"ben", 1}})
		anna := g.Player("anna")
		anna.Cards = []Card{{1, "a", Soldier}, {2, "b", Soldier}, {3, "c", Soldier}}
		return g, anna
	}
	// Drei Soldaten und zwei eigene Gebiete.
	const total = 4 + 2 + 2
	expectBudget := func(t *testing.T, g *Game, anna *Player) {
		t.Helper()
		if want := g.Reinforcement("anna") + total; anna.Budget != want {
			t.Fatalf("Nachschub %d erwartet, %d", want, anna.Budget)
		}
		if g.Territories["a"].Armies != 1 || g.Territories["b"].Armies != 1 {
			t.Fatal("der Bonus darf nicht fest auf den Gebieten landen")
		}
	}

	t.Run("Verstärkung", func(t *testing.T) {
		g, anna := newGame(t)
		g.Phase, anna.Budget = PhaseReinforce, 0
		expectReject(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}, Reinforce: map[string]int{"a": 5, "b": 4}}, "nur 8")
		mustSubmit(t, g, "anna", Orders{Trades: [][3]int{{1, 2, 3}}, Reinforce: map[string]int{"a": 5, "b": 3}})
		g.EndPhase()
		if a, b := g.Territories["a"].Armies, g.Territories["b"].Armies; a != 1+5 || b != 1+3 {
			t.Fatalf("a 6 und b 4 erwartet: %d, %d", a, b)
		}
	})
	t.Run("Sofort", func(t *testing.T) {
		g, anna := newGame(t)
		if err := g.TradeNow("anna", [3]int{1, 2, 3}); err != nil {
			t.Fatal(err)
		}
		if v := g.ViewFor("anna"); v.You.Banked != total {
			t.Fatalf("Ansicht zeigt %d gutgeschrieben statt %d", v.You.Banked, total)
		}
		g.Phase = PhaseMove
		g.EndPhase()
		expectBudget(t, g, anna)
	})
	t.Run("Zwangstausch", func(t *testing.T) {
		g, anna := newGame(t)
		// Alle Soldatensätze sind gleich viel wert, der mit eigenen Gebieten bringt mehr.
		anna.Cards = append([]Card{{4, "d", Soldier}, {5, "e", Soldier}}, anna.Cards...)
		g.Phase = PhaseMove
		g.EndPhase()
		expectBudget(t, g, anna)
	})
}
