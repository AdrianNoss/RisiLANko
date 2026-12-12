package lobby

import (
	"errors"
	"slices"
	"strings"
)

// BotLevels sind die Stufen der KI-Gegner (gleich wie im Spielpaket).
var BotLevels = []string{"spaziergang", "herausfordernd", "amok"}

// BotNames sind die Namen der KI-Feldherren, der Reihe nach vergeben.
var BotNames = []string{
	"Graf Pulverdampf", "Oberst Knurrhahn", "Marschall Murks", "Baronin Eisenhut", "General Donnerbalg",
	"Majorin Moorbrand", "Hauptmann Haudrauf", "Herzogin Hagelschlag", "Leutnant Lärm", "Feldwebel Bombast",
}

// Bot ändert KI-Gegner in der Lobby (nur der Gastgeber, nur wenn das
// Admin-Panel sie freigegeben hat): add setzt einen auf den freien Platz
// seat, level ändert die Stufe, team das Team, remove räumt den Platz.
func (l *Lobby) Bot(playerID, action string, seat int, botID, level string, team int) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.inGame {
		return errGameRunning
	}
	if l.hostID() != playerID {
		return errors.New("Nur der Gastgeber setzt KI-Gegner.")
	}
	if action == "add" {
		if !l.allowed.Bots {
			return errors.New("KI-Gegner sind im Admin-Panel abgeschaltet.")
		}
		if seat < 0 || seat >= l.seatCount() {
			return errors.New("Diesen Platz gibt es nicht.")
		}
		if l.occupant(seat) != nil {
			return errors.New("Der Platz ist schon besetzt.")
		}
		if level == "" {
			level = BotLevels[1]
		}
		if !slices.Contains(BotLevels, level) {
			return errors.New("Diese KI-Stufe gibt es nicht.")
		}
		name := l.freeBotName()
		if name == "" {
			return errors.New("Es gibt keine freien KI-Namen mehr.")
		}
		l.joinCounter++
		p := &player{id: randomID(), token: randomID(), name: name, seat: seat, ready: true, joinedAt: l.joinCounter, bot: level, team: seat%2 + 1}
		p.color = l.firstFreeColor(p)
		l.players[p.id] = p
		l.byToken[p.token] = p
		return nil
	}
	p, ok := l.players[botID]
	if !ok || p.bot == "" {
		return errors.New("Diesen KI-Gegner gibt es nicht.")
	}
	switch action {
	case "remove":
		l.removeLocked(p)
	case "level":
		if !slices.Contains(BotLevels, level) {
			return errors.New("Diese KI-Stufe gibt es nicht.")
		}
		p.bot = level
	case "team":
		if team < 1 || team > MaxTeams {
			return errors.New("Dieses Team gibt es nicht.")
		}
		p.team = team
	default:
		return errors.New("Unbekannte Aktion.")
	}
	return nil
}

func (l *Lobby) freeBotName() string {
	for _, name := range BotNames {
		if !slices.ContainsFunc(l.ordered(), func(p *player) bool { return strings.EqualFold(p.name, name) }) {
			return name
		}
	}
	return ""
}

// BotLevel liefert die Stufe eines KI-Gegners, leer für Menschen.
func (l *Lobby) BotLevel(playerID string) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	if p, ok := l.players[playerID]; ok {
		return p.bot
	}
	return ""
}
