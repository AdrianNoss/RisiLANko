package game

import (
	"cmp"
	"maps"
	"slices"
	"sort"
)

// Stufen der Kampfauflösung, in dieser Reihenfolge.
const (
	StageBorderClash  = 1 // Grenzgefecht: zwei Spieler greifen sich an derselben Grenze an
	StageSpoils       = 2 // Kriegsbeute: mehrere Spieler greifen dasselbe Gebiet an
	StageMassInvasion = 3 // Masseninvasion: ein Spieler greift aus mehreren Gebieten an
	StageNormal       = 4 // normaler Angriff aus einem Gebiet
	StageSurge        = 5 // Vorstoß
	StageFinal        = 6 // Schlussgefechte: Angriff und Vorstoß auf dasselbe Gebiet
)

// Event ist ein Schritt der Rundenauflösung, so wie ihn alle sehen.
type Event struct {
	Kind string `json:"kind"` // reinforce, march, clash, battle, move, card, eliminated, victory
	// Stufe bei Kämpfen (1 bis 6)
	Stage int `json:"stage,omitempty"`
	// Der Kampf ist ein Vorstoß (auch in den Schlussgefechten).
	Surge bool `json:"surge,omitempty"`
	// Angreifer oder handelnder Spieler
	Player string `json:"player,omitempty"`
	// Verteidiger oder Gegner im Grenzgefecht
	Opponent string   `json:"opponent,omitempty"`
	From     []string `json:"from,omitempty"`
	Target   string   `json:"target,omitempty"`
	// Armeen zu Beginn des Kampfes
	Armies    int    `json:"armies,omitempty"`
	Defenders int    `json:"defenders,omitempty"`
	Rolls     []Roll `json:"rolls,omitempty"`
	Winner    string `json:"winner,omitempty"`
	// Alle Sieger der Partie (nur bei victory)
	Winners []string `json:"winners,omitempty"`
	// Der Angreifer hat sich zurückgezogen; bei move: nach dem Sieg kehrt ein
	// Mitspieler ins Startgebiet zurück.
	Retreat bool `json:"retreat,omitempty"`
	// Öffentlich sichtbare Angriffe beim Ausmarsch (ohne Vorstöße)
	Attacks []Attack `json:"attacks,omitempty"`
	// Neuer Stand der betroffenen Gebiete nach diesem Schritt
	Changes []Change `json:"changes,omitempty"`
	// Gemeinsamer Angriff mehrerer Spieler: alle Angreifer mit Armeen zu Beginn
	Joint []JointForce `json:"joint,omitempty"`
	// Das Gebiet ist gefallen, die Angreifer kämpfen danach um die Beute.
	Spoils bool `json:"spoils,omitempty"`
	// Armeen je Startgebiet (passend zu From) zu Beginn: jede Front würfelt einzeln.
	Parts []int `json:"parts,omitempty"`
}

// Event-Arten für Bündnisse: breach = Player bricht den Pakt mit Opponent
// (Angriff auf Target).
const EventBreach = "breach"

// JointForce ist ein Angreifer in einem gemeinsamen Angriff.
type JointForce struct {
	Player string   `json:"player"`
	From   []string `json:"from"`
	Armies int      `json:"armies"`
	// Armeen je Startgebiet (passend zu From)
	Parts []int `json:"parts,omitempty"`
}

// Roll ist ein Würfelwurf: Augen beider Seiten und Verluste.
type Roll struct {
	A []int `json:"a"`
	D []int `json:"d"`
	// Farben der Würfel (DiceWhite bis DiceBlack), passend zu A und D
	AC    []int `json:"ac"`
	DC    []int `json:"dc"`
	ALoss int   `json:"aLoss"`
	DLoss int   `json:"dLoss"`
	// Nur im gemeinsamen Angriff: zu welchem Angreifer (Index in Joint) jeder
	// Angriffswürfel gehört und wie viele Armeen jeder Angreifer verlor.
	AP []int `json:"ap,omitempty"`
	AL []int `json:"al,omitempty"`
	// Fronten (Index in From) je Angriffswürfel und Verluste je Front.
	AF []int `json:"af,omitempty"`
	FL []int `json:"fl,omitempty"`
}

type Change struct {
	Territory string `json:"territory"`
	Owner     string `json:"owner"`
	Armies    int    `json:"armies"`
	Hidden    bool   `json:"hidden,omitempty"`
}

// force ist eine Angriffsarmee im Feld: alle Angriffe eines Spielers auf
// dasselbe Ziel zusammen (Massenangriff).
type force struct {
	player  string
	target  string
	sources []string
	// Armeen je Startgebiet, passend zu sources; jede Front würfelt einzeln.
	parts  []int
	armies int
	// Armeen zu Beginn des gemeinsamen Angriffs: der größte Angreifer eines
	// Teams besetzt das Gebiet.
	strength int
	done     bool
}

// syncParts gleicht die Armeen je Startgebiet an die Gesamtzahl an, etwa nach
// einem Grenzgefecht: Verluste trägt die größte Front.
func (f *force) syncParts() {
	if len(f.parts) != len(f.sources) {
		f.parts = splitArmies(f.armies, len(f.sources))
	}
	sum := 0
	for _, n := range f.parts {
		sum += n
	}
	for sum > f.armies {
		big := 0
		for k, n := range f.parts {
			if n > f.parts[big] {
				big = k
			}
		}
		f.parts[big]--
		sum--
	}
	if sum < f.armies && len(f.parts) > 0 {
		f.parts[0] += f.armies - sum
	}
}

// splitArmies verteilt Armeen gleichmäßig auf n Fronten.
func splitArmies(armies, n int) []int {
	n = max(1, n)
	out := make([]int, n)
	for i := range out {
		out[i] = armies / n
		if i < armies%n {
			out[i]++
		}
	}
	return out
}

// Decision ist die Entscheidung vor einem Wurf.
type Decision int

const (
	// DecideRoll: es wird gewürfelt.
	DecideRoll Decision = iota
	// DecideRetreat: der Angreifer zieht sich zurück.
	DecideRetreat
)

// LiveBattle ist der Kampf, der gerade läuft. Der Server zeigt ihn allen und
// trägt ein, wer schon gewürfelt hat.
type LiveBattle struct {
	Kind     string   `json:"kind"` // clash, battle oder spoils
	Stage    int      `json:"stage"`
	Surge    bool     `json:"surge,omitempty"`
	Attacker string   `json:"attacker"`
	Defender string   `json:"defender"`
	From     []string `json:"from"`
	Target   string   `json:"target"`
	// Armeen zu Beginn und jetzt
	StartArmies    int    `json:"startArmies"`
	StartDefenders int    `json:"startDefenders"`
	Armies         int    `json:"armies"`
	Defenders      int    `json:"defenders"`
	Rolls          []Roll `json:"rolls"`
	// Gemeinsamer Angriff: alle Angreifer mit ihren aktuellen Armeen
	Joint []JointForce `json:"joint,omitempty"`
	// Armeen je Startgebiet (passend zu From), aktueller Stand
	Parts []int `json:"parts,omitempty"`
	// Rückzug ist nur bei Angriffen möglich, nicht im Grenzgefecht.
	CanRetreat bool `json:"canRetreat"`
	// Vom Server gesetzt: wer für den nächsten Wurf schon bereit ist, bis wann
	// automatisch gewürfelt wird (Unix-ms, 0 = ohne Zeitlimit), ob
	// durchgekämpft wird und ob gerade auf die Knöpfe gewartet wird.
	AttackerReady bool  `json:"attackerReady"`
	DefenderReady bool  `json:"defenderReady"`
	Deadline      int64 `json:"deadline"`
	Blitz         bool  `json:"blitz"`
	Waiting       bool  `json:"waiting"`
	// Der Kampf ist entschieden; das Fenster bleibt offen, bis der Sieger bestätigt.
	Over   bool   `json:"over"`
	Winner string `json:"winner,omitempty"`
	// Gemeinsamer Angriff hat das Gebiet genommen, gleich folgt der Kampf um die Beute.
	Spoils bool `json:"spoils,omitempty"`
}

// Roller entscheidet vor jedem Wurf, ob gewürfelt oder zurückgezogen wird.
// Der Server wartet hier auf den Würfeln-Knopf; Tests würfeln sofort.
type Roller interface {
	Next(b *LiveBattle) Decision
}

// Pacer kann ein Roller zusätzlich erfüllen, um die Auflösung an den
// Übergängen anzuhalten: nach der Verstärkung, vor jeder neuen Kampfstufe, vor
// jedem Kampf und nach jedem entschiedenen Kampf. Tests lassen das weg.
type Pacer interface {
	// Reinforced: die Verstärkungen stehen auf der Karte (changed = betroffene Gebiete).
	Reinforced(changed []string)
	// Marched: alle offenen Angriffe sind ausgerückt und für alle eingezeichnet
	// (territories = Start- und Zielgebiete); danach beginnen die Kämpfe.
	Marched(territories []string)
	// Stage: die erste Schlacht einer neuen Kampfstufe steht bevor.
	Stage(stage int)
	// BattleStart: der Kampf ist angesagt, noch ohne Wurf.
	BattleStart(b *LiveBattle)
	// BattleEnd: der Kampf ist entschieden (b.Over, b.Winner).
	BattleEnd(b *LiveBattle)
}

// AutoRoller würfelt sofort und zieht sich nie zurück.
type AutoRoller struct{}

func (AutoRoller) Next(*LiveBattle) Decision { return DecideRoll }

type resolution struct {
	g         *Game
	roller    Roller
	pacer     Pacer
	stage     int
	emit      func(Event)
	conquered map[string]bool
	lastLoser map[string]string // ausgeschiedener Spieler -> wer sein letztes Gebiet nahm
}

// add hängt einen Schritt an und meldet ihn sofort (Live-Anzeige).
func (r *resolution) add(ev Event) {
	r.g.Events = append(r.g.Events, ev)
	if r.emit != nil {
		r.emit(ev)
	}
}

// ChangedTerritories liefert alle Gebiete, die die bisherigen Ereignisse verändert haben.
func (g *Game) ChangedTerritories() []string {
	var ids []string
	for _, ev := range g.Events {
		for _, c := range ev.Changes {
			if !slices.Contains(ids, c.Territory) {
				ids = append(ids, c.Territory)
			}
		}
	}
	return ids
}

func (g *Game) snapshot() map[string]TerritoryState {
	s := make(map[string]TerritoryState, len(g.Territories))
	for id, t := range g.Territories {
		s[id] = *t
	}
	return s
}

func (g *Game) change(ids ...string) []Change {
	list := make([]Change, 0, len(ids))
	for _, id := range ids {
		t := g.Territories[id]
		list = append(list, Change{Territory: id, Owner: t.Owner, Armies: t.Armies})
	}
	return list
}

// EndPhase beendet die laufende Phase. Verteilphase: Armeen werden gesetzt und
// die erste Runde beginnt mit der Verstärkung. Verstärkung: Nachschub und
// Kartentausch werden gesetzt, die Planung beginnt. Planung: die Runde wird
// sofort aufgelöst (ohne Warten auf Würfeln-Knöpfe) und der Rückblick
// beginnt. Rückblick: die Bewegungsphase beginnt. Bewegung: die
// Verschiebungen werden ausgeführt, die nächste Runde beginnt.
func (g *Game) EndPhase() {
	switch g.Phase {
	case PhasePlacement:
		g.Before = g.snapshot()
		g.Events = nil
		g.applyReinforcements()
		g.recordStats()
		g.startRound()
	case PhaseReinforce:
		g.Before = g.snapshot()
		g.Events = nil
		g.applyReinforcements()
		g.Phase = PhasePlanning
		for _, p := range g.Active() {
			p.Orders, p.Submitted = nil, false
		}
	case PhasePlanning:
		g.StartResolution()
		g.Resolve(AutoRoller{}, nil)
	case PhaseReview:
		g.Phase = PhaseMove
		for _, p := range g.Active() {
			p.Orders, p.Submitted = nil, false
		}
	case PhaseMove:
		g.Before = g.snapshot()
		g.Events = nil
		g.applyMoves()
		g.startRound()
	}
}

// StartResolution beendet die Planung. Danach muss Resolve aufgerufen werden.
func (g *Game) StartResolution() {
	g.Phase = PhaseResolving
	g.Before = g.snapshot()
	g.Events = nil
	g.Live = nil
}

// applyReinforcements setzt Verstärkungen und Kartentausch aller Spieler.
// Nicht gesetzte Armeen landen zufällig auf eigenen Gebieten.
func (g *Game) applyReinforcements() {
	touched := map[string]bool{}
	for _, p := range g.Active() {
		o := p.Orders
		if o == nil {
			o = &Orders{}
		}
		budget := p.Budget
		for _, ids := range o.Trades {
			budget += g.trade(p, ids)
		}
		place := map[string]int{}
		placed := 0
		for id, n := range o.Reinforce {
			place[id] += n
			placed += n
		}
		g.randomPlacement(p.ID, budget-placed, place, g.reinforceCap(p.ID, budget))
		for id, n := range place {
			if n > 0 {
				g.Territories[id].Armies += n
				touched[id] = true
			}
		}
		p.Budget = 0
	}
	ids := slices.Sorted(maps.Keys(touched))
	if len(ids) > 0 {
		g.Events = append(g.Events, Event{Kind: "reinforce", Changes: g.change(ids...)})
	}
}

// Resolve löst die Runde Schritt für Schritt auf. roller entscheidet vor
// jedem Wurf, emit (optional) erfährt jeden fertigen Schritt sofort.
func (g *Game) Resolve(roller Roller, emit func(Event)) {
	r := &resolution{g: g, roller: roller, emit: emit, conquered: map[string]bool{}, lastLoser: map[string]string{}}
	r.pacer, _ = roller.(Pacer)

	// Befehle sichern, bevor die Verstärkung den Besitz verändert (tut sie nicht,
	// aber Kartentausch entfernt Karten aus der Hand).
	orders := map[string]*Orders{}
	for _, p := range g.Active() {
		if p.Orders != nil {
			orders[p.ID] = p.Orders
		} else {
			orders[p.ID] = &Orders{}
		}
	}

	g.applyReinforcements()
	if emit != nil {
		for _, ev := range g.Events {
			emit(ev)
		}
	}
	// Normalerweise ist der Nachschub schon in der Verstärkungsphase gesetzt.
	if changed := g.ChangedTerritories(); r.pacer != nil && len(changed) > 0 {
		r.pacer.Reinforced(changed)
	}

	// Ausmarsch: gebundene Armeen verlassen ihre Startgebiete.
	var forces []*force
	byKey := map[[2]string]*force{}
	var public []Attack
	marched := map[string]bool{}
	for _, p := range g.Players {
		o, ok := orders[p.ID]
		if !ok {
			continue
		}
		for _, a := range o.Attacks {
			src := g.Territories[a.From]
			// Sicherheitsnetz: es bleibt immer mindestens eine Armee zurück.
			n := min(a.Armies, src.Armies-1)
			if src.Owner != p.ID || n < 1 {
				continue
			}
			src.Armies -= n
			marched[a.From] = true
			public = append(public, Attack{From: a.From, To: a.To, Armies: n})
			key := [2]string{p.ID, a.To}
			f, ok := byKey[key]
			if !ok {
				f = &force{player: p.ID, target: a.To}
				byKey[key] = f
				forces = append(forces, f)
			}
			f.sources = append(f.sources, a.From)
			f.parts = append(f.parts, n)
			f.armies += n
		}
	}
	if len(public) > 0 {
		r.add(Event{Kind: "march", Attacks: public, Changes: g.change(slices.Sorted(maps.Keys(marched))...)})
		// Wer einen Paktpartner angreift, bricht den Pakt, sichtbar für alle.
		// Greifen sich beide an, sind beide Paktbrecher.
		var broken [][2]string
		for _, f := range forces {
			victim := g.Territories[f.target].Owner
			if !slices.Contains(broken, [2]string{f.player, victim}) && g.breakPact(f.player, victim, f.target) {
				broken = append(broken, [2]string{f.player, victim})
				r.add(Event{Kind: EventBreach, Player: f.player, Opponent: victim, Target: f.target})
			}
		}
		for _, b := range broken {
			g.endPact(b[0], b[1])
		}
		if r.pacer != nil {
			involved := map[string]bool{}
			for _, a := range public {
				involved[a.From], involved[a.To] = true, true
			}
			r.pacer.Marched(slices.Sorted(maps.Keys(involved)))
		}
	}

	// Reihenfolge: Grenzgefechte, Kriegsbeute (mehrere Spieler auf ein
	// Gebiet), Masseninvasionen, Angriffe, Vorstöße. Trifft ein Vorstoß mit
	// einem Angriff eines einzelnen Spielers auf dasselbe Gebiet, kämpfen
	// beide erst ganz am Schluss der Runde (Schlussgefechte).
	surges := r.plannedSurges(orders)
	late := map[string]bool{}
	for _, pl := range surges {
		late[pl.s.To] = true
	}
	r.borderClashes(forces)
	r.multiFront(forces)
	deferred := r.normal(forces, late)
	r.surges(surges, deferred)
	r.finishRound()
	g.Live = nil
}

func (r *resolution) borderClashes(forces []*force) {
	type clash struct{ a, b *force }
	var clashes []clash
	for i, f := range forces {
		for _, h := range forces[i+1:] {
			if f.player == h.player {
				continue
			}
			if slices.Contains(f.sources, h.target) && slices.Contains(h.sources, f.target) {
				clashes = append(clashes, clash{f, h})
			}
		}
	}
	sort.SliceStable(clashes, func(i, j int) bool {
		return clashes[i].a.armies+clashes[i].b.armies > clashes[j].a.armies+clashes[j].b.armies
	})
	for _, c := range clashes {
		if c.a.armies == 0 || c.b.armies == 0 {
			continue
		}
		r.clash(c.a, c.b)
	}
}

// clash: beide Angriffsarmeen treffen sich zwischen den Gebieten. Beide werfen
// bis zu drei Würfel; bei Gleichstand verlieren beide. Der Sieger zieht danach
// mit dem Rest weiter und kämpft in einer späteren Stufe gegen die
// zurückgebliebenen Verteidiger.
func (r *resolution) clash(a, b *force) {
	ev := Event{Kind: "clash", Stage: StageBorderClash, Player: a.player, Opponent: b.player, From: []string{b.target}, Target: a.target, Armies: a.armies, Defenders: b.armies}
	live := r.startLive(ev, false)
	for a.armies > 0 && b.armies > 0 {
		r.roller.Next(live) // im Grenzgefecht gibt es keinen Rückzug
		// Beide Heere werfen je einen Farbwürfel; bei Gleichstand verlieren
		// beide. Der schwächere Würfel bestimmt die Verluste.
		roll := r.colorRoll(a.armies, b.armies, true)
		hit := r.g.Rules.Dice.DamageOf(append(roll.AC, roll.DC...)...)
		switch {
		case roll.A[0] > roll.D[0]:
			roll.DLoss = hit
		case roll.D[0] > roll.A[0]:
			roll.ALoss = hit
		default:
			roll.ALoss, roll.DLoss = hit, hit
		}
		roll.ALoss = min(roll.ALoss, a.armies)
		roll.DLoss = min(roll.DLoss, b.armies)
		a.armies = max(0, a.armies-roll.ALoss)
		b.armies = max(0, b.armies-roll.DLoss)
		ev.Rolls = append(ev.Rolls, roll)
		live.Rolls, live.Armies, live.Defenders = ev.Rolls, a.armies, b.armies
	}
	switch {
	case a.armies > 0:
		ev.Winner = a.player
		b.done = true
	case b.armies > 0:
		ev.Winner = b.player
		a.done = true
	default:
		a.done, b.done = true, true
	}
	r.add(ev)
	r.endLive(live, ev.Winner)
}

// startLive macht einen Kampf zum laufenden Kampf, den alle sehen.
func (r *resolution) startLive(ev Event, canRetreat bool) *LiveBattle {
	live := &LiveBattle{
		Kind: ev.Kind, Stage: ev.Stage, Surge: ev.Surge, Attacker: ev.Player, Defender: ev.Opponent,
		From: ev.From, Target: ev.Target,
		StartArmies: ev.Armies, StartDefenders: ev.Defenders, Armies: ev.Armies, Defenders: ev.Defenders,
		Rolls: []Roll{}, CanRetreat: canRetreat,
	}
	if r.pacer != nil && ev.Stage != r.stage {
		// Erst die Stufe ansagen; der Kampf wird danach sichtbar, sonst
		// blitzt die Kampfansicht schon während der Ansage auf.
		r.stage = ev.Stage
		r.pacer.Stage(ev.Stage)
	}
	r.g.Live = live
	if r.pacer != nil {
		r.pacer.BattleStart(live)
	}
	return live
}

// endLive meldet den entschiedenen Kampf und schließt ihn danach.
func (r *resolution) endLive(live *LiveBattle, winner string) {
	live.Over, live.Winner, live.Waiting, live.Deadline = true, winner, false, 0
	if r.pacer != nil {
		r.pacer.BattleEnd(live)
	}
	r.g.Live = nil
}

func (r *resolution) multiFront(forces []*force) {
	byTarget := map[string][]*force{}
	var targets []string
	for _, f := range forces {
		if f.done {
			continue
		}
		if _, ok := byTarget[f.target]; !ok {
			targets = append(targets, f.target)
		}
		byTarget[f.target] = append(byTarget[f.target], f)
	}
	total := func(id string) int {
		n := r.g.Territories[id].Armies
		for _, f := range byTarget[id] {
			n += f.armies
		}
		return n
	}
	var multi []string
	for _, id := range targets {
		if len(byTarget[id]) > 1 {
			multi = append(multi, id)
		}
	}
	sort.SliceStable(multi, func(i, j int) bool { return total(multi[i]) > total(multi[j]) })
	for _, id := range multi {
		list := byTarget[id]
		sort.SliceStable(list, func(i, j int) bool { return list[i].armies > list[j].armies })
		// Wer dem Besitzer feind ist, greift gemeinsam an; Besitzer und
		// Verbündete ziehen danach wie gewohnt ein.
		owner := r.g.Territories[id].Owner
		var enemies, friends []*force
		for _, f := range list {
			if r.g.allied(f.player, owner) {
				friends = append(friends, f)
			} else {
				enemies = append(enemies, f)
			}
		}
		if len(enemies) > 1 {
			r.joint(id, enemies)
		} else {
			friends = append(enemies, friends...)
		}
		for _, f := range friends {
			f.syncParts()
			r.battle(StageSpoils, false, f.player, f.sources, id, f.parts)
			f.done = true
		}
	}
}

// joint: mehrere Spieler greifen dasselbe Gebiet gemeinsam an. Jede
// angreifende Armee (jedes Startgebiet jedes Spielers) wirft ihren eigenen
// Würfel gegen den einen Würfel des Verteidigers; wer einen Vergleich
// verliert, verliert an dieser Front. Fällt das Gebiet, kämpfen die
// überlebenden Angreifer um die Beute. Verbündete kämpfen nicht gegeneinander:
// Der größte Angreifer besetzt das Gebiet, die anderen ziehen sich zurück.
func (r *resolution) joint(target string, forces []*force) {
	t := r.g.Territories[target]
	defender := t.Owner
	ev := Event{Kind: "battle", Stage: StageSpoils, Player: forces[0].player, Opponent: defender, Target: target, Defenders: t.Armies}
	for _, f := range forces {
		f.syncParts()
		f.strength = f.armies
		ev.From = append(ev.From, f.sources...)
		ev.Parts = append(ev.Parts, f.parts...)
		ev.Armies += f.armies
	}
	ev.Joint = jointNow(forces)
	live := r.startLive(ev, false)
	live.Joint = ev.Joint
	alive := func() int {
		n := 0
		for _, f := range forces {
			n += f.armies
		}
		return n
	}
	flat := func() []int {
		var out []int
		for _, f := range forces {
			out = append(out, f.parts...)
		}
		return out
	}
	live.Parts = flat()
	for alive() > 0 && t.Armies > 0 {
		r.roller.Next(live)
		parts := flat()
		roll := r.frontsRoll(parts, t.Armies)
		roll.AL = make([]int, len(forces))
		k := 0
		for i, f := range forces {
			for j := range f.parts {
				f.parts[j] = parts[k]
				roll.AL[i] += roll.FL[k]
				k++
			}
			f.armies -= roll.AL[i]
		}
		// Angreifer je Würfel, für Statistik und Anzeige
		owner := make([]int, 0, len(parts))
		for i, f := range forces {
			for range f.parts {
				owner = append(owner, i)
			}
		}
		for _, front := range roll.AF {
			roll.AP = append(roll.AP, owner[front])
		}
		t.Armies -= roll.DLoss
		live.Parts = flat()
		ev.Rolls = append(ev.Rolls, roll)
		live.Rolls, live.Joint, live.Armies, live.Defenders = ev.Rolls, jointNow(forces), alive(), t.Armies
	}
	for _, f := range forces {
		f.done = true
	}
	if t.Armies > 0 {
		ev.Winner = defender
		ev.Changes = r.g.change(target)
		r.add(ev)
		r.endLive(live, defender)
		return
	}
	// Das Gebiet ist gefallen.
	var left []*force
	for _, f := range forces {
		if f.armies > 0 {
			left = append(left, f)
		}
	}
	sort.SliceStable(left, func(i, j int) bool { return left[i].armies > left[j].armies })
	last := &ev
	if len(left) > 1 && !r.allAllied(left) {
		ev.Spoils = true
		live.Spoils = true
		r.add(ev)
		r.endLive(live, "")
		left, last = r.spoils(target, left)
	} else {
		left = strongestFirst(left)
		ev.Winner = left[0].player
		defer r.endLive(live, ev.Winner)
	}
	left = strongestFirst(left)
	defer func() {
		r.add(*last)
		for _, f := range left[1:] {
			r.withdraw(f)
		}
	}()
	champ := left[0]
	t.Owner, t.Armies = champ.player, champ.armies
	if t.Armies == 0 {
		// Alle Angreifer sind gefallen: das leere Gebiet bleibt beim Verteidiger.
		t.Owner, t.Armies = defender, 1
	} else {
		r.conquered[champ.player] = true
		if r.g.territoryCount(defender) == 0 {
			r.lastLoser[defender] = champ.player
		}
	}
	last.Changes = r.g.change(target)
}

// strongestFirst ordnet verbündete Angreifer: Wer noch Armeen hat, vor
// Aufgeriebenen, dann nach Stärke zu Beginn des Angriffs, bei Gleichstand
// nach Überlebenden.
func strongestFirst(fs []*force) []*force {
	fs = slices.Clone(fs)
	slices.SortStableFunc(fs, func(a, b *force) int {
		if (a.armies > 0) != (b.armies > 0) {
			return cmp.Compare(min(b.armies, 1), min(a.armies, 1))
		}
		return cmp.Or(cmp.Compare(b.strength, a.strength), cmp.Compare(b.armies, a.armies))
	})
	return fs
}

// withdraw: nach einem gemeinsamen Sieg kehren die Überlebenden eines
// Verbündeten zurück, jede Front in ihr Startgebiet. Ist das verloren, geht es
// in ein anderes Startgebiet des Angriffs, und gibt es keins mehr, bleiben die
// Armeen im eroberten Gebiet beim Mitspieler.
func (r *resolution) withdraw(f *force) {
	f.syncParts() // Verluste im Kampf um die Beute
	owned := func(id string) bool { return r.g.Territories[id].Owner == f.player }
	for k, n := range f.parts {
		if n < 1 {
			continue
		}
		home := f.sources[k]
		if !owned(home) {
			home = f.target
			if i := slices.IndexFunc(f.sources, owned); i >= 0 {
				home = f.sources[i]
			}
		}
		r.g.Territories[home].Armies += n
		r.add(Event{Kind: "move", Stage: StageSpoils, Retreat: home != f.target, Player: f.player, From: []string{f.target}, Target: home, Armies: n, Changes: r.g.change(home)})
	}
}

func jointNow(forces []*force) []JointForce {
	out := make([]JointForce, len(forces))
	for i, f := range forces {
		out[i] = JointForce{Player: f.player, From: f.sources, Armies: f.armies, Parts: slices.Clone(f.parts)}
	}
	return out
}

func (r *resolution) allAllied(fs []*force) bool {
	for _, f := range fs[1:] {
		if !r.g.allied(fs[0].player, f.player) {
			return false
		}
	}
	return true
}

// spoils: die siegreichen Angreifer würfeln untereinander um das Gebiet,
// der Stärkste gegen jeden Herausforderer, je ein Würfel nach Angriffstabelle,
// bei Gleichstand verlieren beide. Liefert die Sieger (Verbündete zusammen),
// den Sieger des letzten Gefechts zuerst, und das letzte Gefecht, noch nicht gemeldet,
// damit es den neuen Stand des Gebiets tragen kann.
func (r *resolution) spoils(target string, left []*force) ([]*force, *Event) {
	d := r.g.Rules.Dice
	champ := left[0]
	allies := []*force{}
	var pending *Event
	for _, ch := range left[1:] {
		if champ.armies == 0 {
			champ = ch
			continue
		}
		if r.g.allied(champ.player, ch.player) {
			allies = append(allies, ch)
			continue
		}
		if pending != nil {
			r.add(*pending)
		}
		ev := Event{Kind: "spoils", Stage: StageSpoils, Player: champ.player, Opponent: ch.player, From: ch.sources, Target: target, Armies: champ.armies, Defenders: ch.armies}
		live := r.startLive(ev, false)
		for champ.armies > 0 && ch.armies > 0 {
			r.roller.Next(live)
			roll := r.colorRoll(champ.armies, ch.armies, true)
			hit := d.DamageOf(append(roll.AC, roll.DC...)...)
			switch {
			case roll.A[0] > roll.D[0]:
				roll.DLoss = hit
			case roll.D[0] > roll.A[0]:
				roll.ALoss = hit
			default:
				roll.ALoss, roll.DLoss = hit, hit
			}
			roll.ALoss = min(roll.ALoss, champ.armies)
			roll.DLoss = min(roll.DLoss, ch.armies)
			champ.armies -= roll.ALoss
			ch.armies -= roll.DLoss
			ev.Rolls = append(ev.Rolls, roll)
			live.Rolls, live.Armies, live.Defenders = ev.Rolls, champ.armies, ch.armies
		}
		switch {
		case champ.armies > 0:
			ev.Winner = champ.player
		case ch.armies > 0:
			ev.Winner = ch.player
			champ, allies = ch, nil
		}
		r.endLive(live, ev.Winner)
		pending = &ev
	}
	out := []*force{champ}
	for _, a := range allies {
		if r.g.allied(champ.player, a.player) {
			out = append(out, a)
		}
	}
	if pending == nil {
		// Nur Verbündete oder alle Gegner schon gefallen: kein Gefecht mehr.
		pending = &Event{Kind: "spoils", Stage: StageSpoils, Player: champ.player, Target: target, Winner: champ.player}
	}
	return out, pending
}

// normal: Masseninvasionen (ein Spieler aus mehreren Gebieten) vor Angriffen
// aus einem Gebiet, jeweils die größten Kämpfe zuerst. Angriffe auf ein Ziel
// in late laufen noch nicht; sie kommen nach Ziel geordnet zurück.
func (r *resolution) normal(forces []*force, late map[string]bool) map[string][]*force {
	var mass, single []*force
	deferred := map[string][]*force{}
	for _, f := range forces {
		switch {
		case f.done:
		case late[f.target]:
			deferred[f.target] = append(deferred[f.target], f)
		case len(f.sources) > 1:
			mass = append(mass, f)
		default:
			single = append(single, f)
		}
	}
	size := func(f *force) int { return f.armies + r.g.Territories[f.target].Armies }
	for _, step := range []struct {
		stage int
		list  []*force
	}{{StageMassInvasion, mass}, {StageNormal, single}} {
		sort.SliceStable(step.list, func(i, j int) bool { return size(step.list[i]) > size(step.list[j]) })
		for _, f := range step.list {
			f.syncParts()
			r.battle(step.stage, false, f.player, f.sources, f.target, f.parts)
			f.done = true
		}
	}
	return deferred
}

// surgeBreach prüft, ob ein Vorstoß von player auf target einen Pakt bricht, und
// meldet den Bruch.
func (r *resolution) surgeBreach(player, target string) {
	victim := r.g.Territories[target].Owner
	if r.g.breakPact(player, victim, target) {
		r.g.endPact(player, victim)
		r.add(Event{Kind: EventBreach, Player: player, Opponent: victim, Target: target})
	}
}

type plannedSurge struct {
	player string
	s      Surge
}

// plannedSurges: alle geplanten Vorstöße, die größten zuerst.
func (r *resolution) plannedSurges(orders map[string]*Orders) []plannedSurge {
	var list []plannedSurge
	for _, p := range r.g.Players {
		if o, ok := orders[p.ID]; ok {
			for _, s := range o.Surges {
				list = append(list, plannedSurge{p.ID, s})
			}
		}
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].s.Armies > list[j].s.Armies })
	return list
}

// surges: erst die Vorstöße ohne Konkurrenz, dann die Schlussgefechte: je
// Ziel zuerst die zurückgestellten Angriffe, danach die Vorstöße dorthin.
func (r *resolution) surges(list []plannedSurge, deferred map[string][]*force) {
	var targets []string
	for _, pl := range list {
		if _, ok := deferred[pl.s.To]; !ok {
			r.surge(StageSurge, pl)
		} else if !slices.Contains(targets, pl.s.To) {
			targets = append(targets, pl.s.To)
		}
	}
	for _, target := range targets {
		fs := deferred[target]
		sort.SliceStable(fs, func(i, j int) bool { return fs[i].armies > fs[j].armies })
		for _, f := range fs {
			f.syncParts()
			r.battle(StageFinal, false, f.player, f.sources, f.target, f.parts)
			f.done = true
		}
		for _, pl := range list {
			if pl.s.To == target {
				r.surge(StageFinal, pl)
			}
		}
	}
}

// surge: ein Vorstoß läuft nur, wenn das Startgebiet jetzt dem Spieler
// gehört, mit höchstens den dort angekommenen Armeen (eine bleibt zurück).
func (r *resolution) surge(stage int, pl plannedSurge) {
	src := r.g.Territories[pl.s.From]
	if src.Owner != pl.player {
		return
	}
	n := min(pl.s.Armies, src.Armies-1)
	if n < 1 {
		return
	}
	src.Armies -= n
	r.surgeBreach(pl.player, pl.s.To)
	r.battle(stage, true, pl.player, []string{pl.s.From}, pl.s.To, []int{n})
}

// applyMoves führt am Ende der Bewegungsphase alle Verschiebungen aus.
func (g *Game) applyMoves() {
	for _, p := range g.Active() {
		if p.Orders == nil || p.Orders.Move == nil {
			continue
		}
		m := p.Orders.Move
		from, to := g.Territories[m.From], g.Territories[m.To]
		if from.Owner != p.ID || !g.allied(p.ID, to.Owner) || !g.connectedTeam(p.ID, m.From, m.To) {
			continue
		}
		n := min(m.Armies, from.Armies-1)
		if n < 1 {
			continue
		}
		from.Armies -= n
		to.Armies += n
		g.Events = append(g.Events, Event{Kind: "move", Player: p.ID, From: []string{m.From}, Target: m.To, Armies: n, Changes: g.change(m.From, m.To)})
	}
	for _, p := range g.Players {
		p.Orders, p.Submitted = nil, false
	}
}

// battle: Angreifer mit bis zu 3 Würfeln gegen Verteidiger mit bis zu 2, die
// höchsten Würfel werden paarweise verglichen, Gleichstand gewinnt der
// Verteidiger. Gekämpft wird, bis eine Seite keine Armeen mehr hat. Gehört
// das Ziel inzwischen dem Angreifer, ziehen die Armeen einfach ein.
func (r *resolution) battle(stage int, surge bool, player string, sources []string, target string, parts []int) {
	parts = slices.Clone(parts)
	armies := 0
	for _, n := range parts {
		armies += n
	}
	if armies < 1 {
		return
	}
	t := r.g.Territories[target]
	ev := Event{Kind: "battle", Stage: stage, Surge: surge, Player: player, Opponent: t.Owner, From: sources, Target: target, Armies: armies, Defenders: t.Armies}
	if len(parts) > 1 {
		ev.Parts = slices.Clone(parts)
	}
	if t.Owner == player {
		t.Armies += armies
		ev.Kind = "move"
		ev.Opponent, ev.Defenders = "", 0
		ev.Changes = r.g.change(target)
		r.add(ev)
		return
	}
	if r.g.allied(player, t.Owner) {
		// Ein Verbündeter hat das Ziel zuerst genommen: die Armeen kehren heim,
		// oder verstärken den Verbündeten, wenn die Heimat verloren ist.
		ev.Kind = "move"
		ev.Opponent, ev.Defenders = "", 0
		if home := r.g.Territories[sources[0]]; home.Owner == player {
			home.Armies += armies
			ev.Target = sources[0]
			ev.Changes = r.g.change(sources[0])
		} else {
			t.Armies += armies
			ev.Changes = r.g.change(target)
		}
		r.add(ev)
		return
	}
	defender := t.Owner
	live := r.startLive(ev, true)
	if len(parts) > 1 {
		live.Parts = slices.Clone(parts)
	}
	for armies > 0 && t.Armies > 0 {
		if r.roller.Next(live) == DecideRetreat {
			ev.Retreat = true
			break
		}
		// Jede angreifende Armee (jedes Startgebiet) wirft ihren eigenen
		// Farbwürfel gegen den Würfel des Verteidigers, siehe frontsRoll.
		roll := r.frontsRoll(parts, t.Armies)
		if len(parts) == 1 {
			roll.AF, roll.FL = nil, nil
		}
		armies -= roll.ALoss
		t.Armies -= roll.DLoss
		ev.Rolls = append(ev.Rolls, roll)
		live.Rolls, live.Armies, live.Defenders = ev.Rolls, armies, t.Armies
		if len(parts) > 1 {
			live.Parts = slices.Clone(parts)
		}
	}
	changed := []string{target}
	switch {
	case ev.Retreat:
		// Die übrigen Angreifer kehren ins erste Startgebiet zurück, wenn es
		// noch dem Angreifer gehört; sonst sind sie verloren.
		ev.Winner = defender
		if home := r.g.Territories[sources[0]]; home.Owner == player {
			home.Armies += armies
			changed = append(changed, sources[0])
		}
	case armies > 0:
		t.Owner = player
		t.Armies = armies
		ev.Winner = player
		r.conquered[player] = true
		if r.g.territoryCount(defender) == 0 {
			r.lastLoser[defender] = player
		}
	default:
		ev.Winner = defender
	}
	ev.Changes = r.g.change(changed...)
	r.add(ev)
	r.endLive(live, ev.Winner)
}

// colorRoll wirft je einen Farbwürfel für Angreifer und Gegenseite.
// clash: beide Seiten sind Angreifer (Grenzgefecht).
// frontsRoll: jede Front mit Armeen wirft einen eigenen Farbwürfel (Farbe
// nach ihrer Größe) gegen den einen Würfel des Verteidigers. Wer einen
// Vergleich verliert, büßt so viele Armeen ein, wie der schwächste Würfel des
// Wurfs angibt; Gleichstand gewinnt der Angreifer. Verliert der Verteidiger
// gegen alle, zahlt er für jeden Vergleich; gewinnt er gegen alle, verliert
// jede Front. parts wird um die Verluste verringert.
func (r *resolution) frontsRoll(parts []int, defenders int) Roll {
	d := r.g.Rules.Dice
	roll := Roll{FL: make([]int, len(parts))}
	for k, n := range parts {
		if n == 0 {
			continue
		}
		c := d.Color(n, true)
		roll.AC = append(roll.AC, c)
		roll.A = append(roll.A, d.Roll(r.g.rng, c))
		roll.AF = append(roll.AF, k)
	}
	c := d.Color(defenders, false)
	roll.DC = []int{c}
	roll.D = []int{d.Roll(r.g.rng, c)}
	hit := d.DamageOf(append(slices.Clone(roll.AC), c)...)
	for i, v := range roll.A {
		k := roll.AF[i]
		if v >= roll.D[0] {
			roll.DLoss += hit
			continue
		}
		l := min(hit, parts[k])
		parts[k] -= l
		roll.FL[k] += l
		roll.ALoss += l
	}
	roll.DLoss = min(roll.DLoss, defenders)
	return roll
}

func (r *resolution) colorRoll(armies, defenders int, clash bool) Roll {
	d := r.g.Rules.Dice
	a := d.Color(armies, true)
	roll := Roll{AC: []int{a}, A: []int{d.Roll(r.g.rng, a)}}
	c := d.Color(defenders, clash)
	roll.DC = []int{c}
	roll.D = []int{d.Roll(r.g.rng, c)}
	return roll
}

// finishRound: Nachschubkarten ziehen, Ausgeschiedene markieren, Sieg prüfen.
func (r *resolution) finishRound() {
	g := r.g
	for _, p := range g.Active() {
		if r.conquered[p.ID] {
			g.drawCard(p)
			r.add(Event{Kind: "card", Player: p.ID})
		}
	}
	for _, p := range g.Active() {
		if g.territoryCount(p.ID) > 0 {
			continue
		}
		p.Eliminated = true
		p.EliminatedBy = r.lastLoser[p.ID]
		if heir := g.Player(r.lastLoser[p.ID]); heir != nil {
			heir.Cards = append(heir.Cards, p.Cards...)
		} else {
			g.discard = append(g.discard, p.Cards...)
		}
		p.Cards = nil
		r.add(Event{Kind: "eliminated", Player: p.ID, Opponent: r.lastLoser[p.ID]})
	}
	g.expirePacts()
	for _, p := range g.Players {
		p.Orders, p.Submitted = nil, false
	}
	g.recordStats()
	if winners := g.checkVictory(); len(winners) > 0 {
		g.Winners = winners
		g.Winner = winners[0]
		g.Phase = PhaseFinished
		r.add(Event{Kind: "victory", Player: g.Winner, Winners: winners})
		return
	}
	g.Phase = PhaseReview
}
