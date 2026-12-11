package game

// RoundStats ist der Stand aller Spieler am Ende einer Runde, für die
// Auswertung nach der Partie. Alle Listen sind nach Game.Players geordnet.
// Runde 0 ist der Stand nach der Verteilphase.
type RoundStats struct {
	Round int `json:"round"`
	// Gehaltene Gebiete und Armeen auf der Karte am Rundenende.
	Territories []int `json:"territories"`
	Armies      []int `json:"armies"`
	// Nachschub für die nächste Runde.
	Income []int `json:"income"`
	// In dieser Runde: verlorene Armeen, vernichtete gegnerische Armeen,
	// eroberte und verlorene Gebiete.
	Losses    []int `json:"losses"`
	Kills     []int `json:"kills"`
	Conquered []int `json:"conquered"`
	Lost      []int `json:"lost"`
}

// recordStats hängt den Stand nach einer Runde an g.History an. Verluste und
// Eroberungen ergeben sich aus den Ereignissen und dem Stand vor der Runde.
func (g *Game) recordStats() {
	n := len(g.Players)
	s := RoundStats{
		Round:       g.Round,
		Territories: make([]int, n),
		Armies:      make([]int, n),
		Income:      make([]int, n),
		Losses:      make([]int, n),
		Kills:       make([]int, n),
		Conquered:   make([]int, n),
		Lost:        make([]int, n),
	}
	index := make(map[string]int, n)
	for i, p := range g.Players {
		index[p.ID] = i
	}
	for _, t := range g.Territories {
		if i, ok := index[t.Owner]; ok {
			s.Territories[i]++
			s.Armies[i] += t.Armies
		}
	}
	for i, p := range g.Players {
		if !p.Eliminated {
			s.Income[i] = g.Reinforcement(p.ID)
		}
	}
	for id, before := range g.Before {
		after := g.Territories[id]
		if after == nil || after.Owner == before.Owner {
			continue
		}
		if i, ok := index[after.Owner]; ok {
			s.Conquered[i]++
		}
		if i, ok := index[before.Owner]; ok {
			s.Lost[i]++
		}
	}
	loss := func(player, by string, n int) {
		if n <= 0 {
			return
		}
		if i, ok := index[player]; ok {
			s.Losses[i] += n
		}
		if i, ok := index[by]; ok {
			s.Kills[i] += n
		}
	}
	for _, ev := range g.Events {
		if ev.Kind != "clash" && ev.Kind != "battle" && ev.Kind != "spoils" {
			continue
		}
		for _, r := range ev.Rolls {
			if len(ev.Joint) > 0 {
				// Gemeinsamer Angriff: Verluste je Angreifer, die Verteidiger-
				// verluste teilen sich die Angreifer nach ihren Würfeln.
				for k, l := range r.AL {
					if k < len(ev.Joint) {
						loss(ev.Joint[k].Player, ev.Opponent, l)
					}
				}
				g.shareKills(&s, index, ev, r)
				continue
			}
			loss(ev.Player, ev.Opponent, r.ALoss)
			loss(ev.Opponent, ev.Player, r.DLoss)
		}
	}
	g.History = append(g.History, s)
	g.trackRambos()
}

// shareKills verteilt die Verluste des Verteidigers in einem gemeinsamen
// Angriff auf die Angreifer, gewichtet nach ihren Würfeln in diesem Wurf.
func (g *Game) shareKills(s *RoundStats, index map[string]int, ev Event, r Roll) {
	if r.DLoss <= 0 {
		return
	}
	if i, ok := index[ev.Opponent]; ok {
		s.Losses[i] += r.DLoss
	}
	if len(r.AP) == 0 {
		return
	}
	left := r.DLoss
	for k := 0; k < len(r.AP) && left > 0; k++ {
		p := r.AP[k]
		if p < 0 || p >= len(ev.Joint) {
			continue
		}
		share := r.DLoss / len(r.AP)
		if k < r.DLoss%len(r.AP) {
			share++
		}
		share = min(share, left)
		left -= share
		if i, ok := index[ev.Joint[p].Player]; ok {
			s.Kills[i] += share
		}
	}
}
