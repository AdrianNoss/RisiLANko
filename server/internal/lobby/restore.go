package lobby

import (
	"errors"
	"strings"
)

// RestoreSeat ist ein Platz aus einem gespeicherten Spielstand.
type RestoreSeat struct {
	PlayerID string
	Name     string
	Color    string
	Team     int
	Bot      string
}

// Restore besetzt die Plätze mit den Feldherren eines Spielstands und
// sperrt die Lobby für die fortgesetzte Partie. Bisherige Plätze werden
// geräumt, KI-Gegner entfernt. Wer schon die id eines Feldherrn hat (Partie in
// derselben Session unterbrochen), sitzt wieder auf seinem Platz. Wer mit
// gleichem Namen in der Lobby ist, wird zu diesem Feldherrn; das Ergebnis
// ordnet dafür alte ids neuen zu. Alle anderen Plätze bleiben getrennt, bis
// sich ihr Feldherr per Wiedereinstieg zurückmeldet.
func (l *Lobby) Restore(seats []RestoreSeat, mapID string, v Variant) (map[string]string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return nil, errGameRunning
	}
	if len(seats) > MaxSeats {
		return nil, errors.New("Der Spielstand hat zu viele Plätze.")
	}
	found := false
	for _, m := range l.maps() {
		if m.ID == mapID {
			found = true
		}
	}
	if !found {
		return nil, errors.New("Die Karte dieses Spielstands ist nicht freigegeben.")
	}
	for _, p := range l.players {
		if p.bot != "" {
			l.removeLocked(p)
			continue
		}
		p.seat, p.ready = -1, false
	}
	matched := map[string]string{}
	used := map[*player]bool{}
	for i, s := range seats {
		if p, ok := l.players[s.PlayerID]; ok {
			p.seat, p.color, p.team, p.name = i, s.Color, s.Team, s.Name
			used[p] = true
		}
	}
	for i, s := range seats {
		if _, ok := l.players[s.PlayerID]; ok {
			continue
		}
		o := &player{id: s.PlayerID, token: randomID(), name: s.Name, seat: i, color: s.Color, team: s.Team, bot: s.Bot, ready: s.Bot != ""}
		if s.Bot == "" {
			for _, q := range l.players {
				if !used[q] && q.name != "" && strings.EqualFold(q.name, s.Name) {
					o.conns, o.connected, o.joinedAt = q.conns, q.connected, q.joinedAt
					matched[q.id] = o.id
					used[q] = true
					l.removeLocked(q)
					break
				}
			}
		}
		if o.joinedAt == 0 {
			l.joinCounter++
			o.joinedAt = l.joinCounter
		}
		l.players[o.id] = o
		l.byToken[o.token] = o
		used[o] = true
	}
	l.mapID = mapID
	l.variant = v
	l.inGame = true
	return matched, nil
}

// Session liefert id, Token und Namen eines Spielers.
func (l *Lobby) Session(playerID string) Session {
	l.mu.Lock()
	defer l.mu.Unlock()
	if p, ok := l.players[playerID]; ok {
		return Session{p.id, p.token, p.name}
	}
	return Session{}
}
