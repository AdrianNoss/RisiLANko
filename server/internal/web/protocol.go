package web

import (
	"encoding/json"

	"github.com/AdrianNoss/RisiLANko/server/internal/game"
	"github.com/AdrianNoss/RisiLANko/server/internal/lobby"
)

// Nachrichten zwischen Browser und Server. Jede Nachricht ist ein JSON-Objekt
// mit dem Feld "t" als Typ. Gegenstück im Client: client/src/protocol.ts.

// clientMessage enthält die Felder aller Nachrichten vom Browser.
type clientMessage struct {
	T      string `json:"t"`
	Token  string `json:"token,omitempty"`  // hello
	Access string `json:"access,omitempty"` // hello: Zugangsschlüssel geschützter Sessions
	// hello: Beamer/Zuschauer-Bildschirm. Nimmt nie einen Platz ein, sieht
	// nur, was alle sehen, und darf nichts senden.
	Watch   bool           `json:"watch,omitempty"`
	Name    string         `json:"name,omitempty"`    // join
	Seat    *int           `json:"seat,omitempty"`    // takeSeat
	Color   string         `json:"color,omitempty"`   // setColor
	Ready   bool           `json:"ready,omitempty"`   // setReady
	MapID   string         `json:"mapId,omitempty"`   // selectMap
	Text    string         `json:"text,omitempty"`    // chat
	To      string         `json:"to,omitempty"`      // chat: leer = alle, "team" oder Spieler-ID
	Orders  *game.Orders   `json:"orders,omitempty"`  // orders
	Action  string         `json:"action,omitempty"`  // dice: roll, retreat, blitz
	Team    int            `json:"team,omitempty"`    // setTeam
	Variant *lobby.Variant `json:"variant,omitempty"` // setVariant
	Rounds  int            `json:"rounds,omitempty"`  // pact: Laufzeit eines Angebots
	Cards   []int          `json:"cards,omitempty"`   // trade: drei Karten-IDs
	Level   string         `json:"level,omitempty"`   // bot: KI-Stufe
	// resumeGame, deleteSave: Spielstand
	SaveID string `json:"saveId,omitempty"`
	// reclaim: getrennter Spieler, dessen Platz diese Verbindung übernimmt;
	// kick: Spieler, den der Gastgeber entfernt
	PlayerID string `json:"playerId,omitempty"`
}

type welcomeMsg struct {
	T        string `json:"t"`
	PlayerID string `json:"playerId"`
	Token    string `json:"token"`
	Name     string `json:"name"`
	// Die Session, in der man gelandet ist
	Session SessionInfo `json:"session"`
}

// deniedMsg: Verbindung abgelehnt oder beendet. Reason ist server (interner
// Modus ohne Anmeldung), missing (Session gibt es nicht), password (Zugang
// fehlt), closed (Session geschlossen) oder kicked (vom Gastgeber entfernt).
type deniedMsg struct {
	T       string `json:"t"`
	Reason  string `json:"reason"`
	Message string `json:"message,omitempty"`
}

type lobbyMsg struct {
	T     string      `json:"t"`
	State lobby.State `json:"state"`
	// Gespeicherte Partien, die sich fortsetzen lassen (alle Sessions)
	Saves []SaveInfo `json:"saves"`
}

// noticeMsg: kurzer Hinweis an alle, z. B. kind "paused" (Partie unterbrochen
// und gespeichert).
type noticeMsg struct {
	T    string `json:"t"`
	Kind string `json:"kind"`
}

type chatMsg struct {
	T      string `json:"t"`
	From   string `json:"from"`
	FromID string `json:"fromId"`
	Text   string `json:"text"`
	At     int64  `json:"at"`
	// all, team oder private
	Scope string `json:"scope"`
	// Empfänger bei private
	To     string `json:"to,omitempty"`
	ToName string `json:"toName,omitempty"`
}

// easterEggMsg: alle Browser spielen den Sound /audio/easteregg/<name>.mp3.
type easterEggMsg struct {
	T    string `json:"t"`
	Name string `json:"name"`
}

type errorMsg struct {
	T       string `json:"t"`
	Message string `json:"message"`
}

const maxChatLength = 300

func mustJSON(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}
