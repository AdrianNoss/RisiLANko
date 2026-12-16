package game

import "slices"

// Nebel des Krieges: Jeder sieht die Armeen nur in eigenen Gebieten (im
// Team auch in denen der Mitspieler) und in deren Nachbargebieten. Wem ein
// Gebiet gehört, bleibt für alle sichtbar. Kämpfe sind weiterhin für alle
// zu sehen, erst danach liegt wieder Nebel über fernen Gebieten.

// hiddenArmies ist die Schätzung der KI für ein Gebiet im Nebel.
const hiddenArmies = 3

// fogged: gilt in dieser Ansicht der Nebel? Nach Partieende ist alles offen.
func (g *Game) fogged() bool {
	return g.Variant.Fog && g.Phase != PhaseFinished
}

// Visible liefert die Gebiete, deren Armeen playerID sieht, oder nil, wenn
// ohne Nebel gespielt wird (dann ist alles sichtbar). Zuschauer und
// Ausgeschiedene ohne Team sehen keine fremden Armeen. Während Kampf und
// Rückblick zählen auch die Gebiete, die man zu Rundenbeginn hielt, damit
// man den Verlust eines Gebiets noch mitverfolgen kann.
func (g *Game) Visible(playerID string) map[string]bool {
	if !g.fogged() {
		return nil
	}
	vis := map[string]bool{}
	see := func(board map[string]TerritoryState) {
		for id, t := range board {
			if playerID != "" && g.allied(playerID, t.Owner) {
				vis[id] = true
				for n := range g.adj[id] {
					vis[n] = true
				}
			}
		}
	}
	see(g.snapshot())
	if g.Before != nil && (g.Phase == PhaseResolving || g.Phase == PhaseReview || g.Phase == PhaseMove) {
		see(g.Before)
	}
	return vis
}

// botArmies: Armeen eines Gebiets, wie der Bot sie sieht; im Nebel geschätzt.
// vis == nil heißt ohne Nebel.
func (g *Game) botArmies(vis map[string]bool, territory string) int {
	if vis != nil && !vis[territory] {
		return hiddenArmies
	}
	return g.Territories[territory].Armies
}

// TerritoryView ist ein Gebiet in der Ansicht eines Spielers.
type TerritoryView struct {
	TerritoryState
	// Nebel des Krieges: die Armeen sind für diesen Spieler verborgen.
	Hidden bool `json:"hidden,omitempty"`
}

// boardView baut die Ansicht eines Spielstands; vis == nil zeigt alles.
func boardView(board map[string]TerritoryState, vis map[string]bool) map[string]TerritoryView {
	if board == nil {
		return nil
	}
	out := make(map[string]TerritoryView, len(board))
	for id, t := range board {
		if vis != nil && !vis[id] {
			out[id] = TerritoryView{TerritoryState: TerritoryState{Owner: t.Owner}, Hidden: true}
		} else {
			out[id] = TerritoryView{TerritoryState: t}
		}
	}
	return out
}

func fogChanges(list []Change, vis map[string]bool) []Change {
	if list == nil {
		return nil
	}
	out := make([]Change, len(list))
	for i, c := range list {
		if !vis[c.Territory] {
			c = Change{Territory: c.Territory, Owner: c.Owner, Hidden: true}
		}
		out[i] = c
	}
	return out
}

// fogEvents verbirgt Armeen ferner Gebiete in den Schritten der Auflösung.
// Kämpfe bleiben öffentlich; Truppenbewegungen ganz im Nebel fallen weg.
func fogEvents(events []Event, vis map[string]bool) []Event {
	if events == nil {
		return nil
	}
	out := make([]Event, 0, len(events))
	for _, ev := range events {
		if ev.Kind == "move" && !vis[ev.Target] && !slices.ContainsFunc(ev.From, func(id string) bool { return vis[id] }) {
			continue
		}
		ev.Changes = fogChanges(ev.Changes, vis)
		out = append(out, ev)
	}
	return out
}

// FogTerritories filtert eine Liste von Gebieten (etwa blinkende Gebiete
// nach dem Setzen) auf das, was playerID sieht.
func (g *Game) FogTerritories(playerID string, ids []string) []string {
	vis := g.Visible(playerID)
	if vis == nil {
		return ids
	}
	return slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return !vis[id] })
}
