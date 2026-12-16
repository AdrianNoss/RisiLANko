package lobby

import (
	"testing"

	"github.com/AdrianNoss/RisiLANko/server/internal/gamemap"
)

func newLobby() *Lobby {
	return New(func() []gamemap.Summary {
		return []gamemap.Summary{{ID: "erde", Name: "Erde", MaxPlayers: 10}, {ID: "klein", Name: "Klein", MaxPlayers: 3}}
	}, "erde")
}

func joined(t *testing.T, l *Lobby, name string) Session {
	t.Helper()
	s := l.Connect("")
	if err := l.Join(s.PlayerID, name); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestTenSeats(t *testing.T) {
	l := newLobby()
	if n := len(l.State().Seats); n != 10 {
		t.Fatalf("10 Plätze erwartet, %d gefunden", n)
	}
	for i := range 10 {
		s := joined(t, l, string(rune('A'+i)))
		if err := l.TakeSeat(s.PlayerID, i); err != nil {
			t.Fatal(err)
		}
	}
	colors := map[string]bool{}
	for _, seat := range l.State().Seats {
		colors[seat.Color] = true
	}
	if len(colors) != 10 {
		t.Fatalf("jede Person braucht eine eigene Farbe: %v", colors)
	}
	extra := joined(t, l, "Elf")
	if err := l.TakeSeat(extra.PlayerID, 10); err == nil {
		t.Fatal("Platz 11 darf es nicht geben")
	}
}

func TestSeatTakenAndNameRequired(t *testing.T) {
	l := newLobby()
	anon := l.Connect("")
	if err := l.TakeSeat(anon.PlayerID, 0); err == nil {
		t.Fatal("ohne Namen kein Platz")
	}
	a := joined(t, l, "Anna")
	b := joined(t, l, "Ben")
	_ = l.TakeSeat(a.PlayerID, 0)
	if err := l.TakeSeat(b.PlayerID, 0); err == nil {
		t.Fatal("besetzter Platz darf nicht doppelt vergeben werden")
	}
}

func TestDuplicateNameRejected(t *testing.T) {
	l := newLobby()
	joined(t, l, "Anna")
	s := l.Connect("")
	if err := l.Join(s.PlayerID, "  anna "); err == nil {
		t.Fatal("Name darf nicht doppelt vorkommen (Groß/Klein egal)")
	}
}

func TestColorConflict(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	b := joined(t, l, "Ben")
	_ = l.TakeSeat(a.PlayerID, 0)
	_ = l.TakeSeat(b.PlayerID, 1)
	if err := l.SetColor(b.PlayerID, l.State().Seats[0].Color); err == nil {
		t.Fatal("Farbe ist schon vergeben")
	}
	if err := l.SetColor(b.PlayerID, "rosa"); err != nil {
		t.Fatal(err)
	}
}

func TestReconnectKeepsSeat(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	_ = l.TakeSeat(a.PlayerID, 3)
	l.Disconnect(a.PlayerID)
	if seat := l.State().Seats[3]; seat == nil || seat.Connected {
		t.Fatal("Platz soll bleiben und als getrennt gelten")
	}
	again := l.Connect(a.Token)
	if again.PlayerID != a.PlayerID || again.Name != "Anna" {
		t.Fatal("Wiedereinstieg mit Token soll denselben Spieler liefern")
	}
	if !l.State().Seats[3].Connected {
		t.Fatal("nach Wiedereinstieg verbunden")
	}
}

func TestSpectatorRemovedOnDisconnect(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	l.Disconnect(a.PlayerID)
	if len(l.State().Spectators) != 0 {
		t.Fatal("Zuschauer ohne Platz sollen verschwinden")
	}
}

func TestHostAndMapSelection(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	b := joined(t, l, "Ben")
	if l.State().HostID != a.PlayerID {
		t.Fatal("wer zuerst beitritt, ist Gastgeber")
	}
	if err := l.SelectMap(b.PlayerID, "klein"); err == nil {
		t.Fatal("nur der Gastgeber wählt die Karte")
	}
	_ = l.TakeSeat(b.PlayerID, 5)
	if err := l.SelectMap(a.PlayerID, "klein"); err == nil {
		t.Fatal("Platz 6 passt nicht auf eine 3er-Karte")
	}
	_ = l.TakeSeat(b.PlayerID, 1)
	if err := l.SelectMap(a.PlayerID, "klein"); err != nil {
		t.Fatal(err)
	}
	if n := len(l.State().Seats); n != 3 {
		t.Fatalf("3 Plätze erwartet, %d", n)
	}
	l.Disconnect(a.PlayerID)
	if l.State().HostID != b.PlayerID {
		t.Fatal("Gastgeberrolle geht an den nächsten verbundenen Spieler")
	}
}

func TestStartCheckAndLock(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	b := joined(t, l, "Ben")
	_ = l.TakeSeat(a.PlayerID, 4)
	if _, _, _, err := l.StartCheck(a.PlayerID); err == nil {
		t.Fatal("allein geht es nicht")
	}
	_ = l.TakeSeat(b.PlayerID, 1)
	if _, _, _, err := l.StartCheck(a.PlayerID); err == nil {
		t.Fatal("Ben ist nicht bereit")
	}
	// Anna ist Gastgeberin: ihr Start gilt als „bereit“, Ben muss selbst bestätigen.
	_ = l.SetReady(b.PlayerID, true)
	if _, _, _, err := l.StartCheck(b.PlayerID); err == nil {
		t.Fatal("nur der Gastgeber startet")
	}
	seats, mapID, _, err := l.StartCheck(a.PlayerID)
	if err != nil || len(seats) != 2 || seats[0].Name != "Ben" || mapID != "erde" {
		t.Fatalf("Start mit Ben (Platz 2) vor Anna (Platz 5) erwartet: %v %v %v", seats, mapID, err)
	}
	l.SetInGame(true)
	if err := l.LeaveSeat(b.PlayerID); err == nil {
		t.Fatal("während der Partie sind die Plätze gesperrt")
	}
	l.SetInGame(false)
	if l.State().Seats[1].Ready {
		t.Fatal("nach der Partie ist niemand mehr bereit")
	}
}

func TestVariantAndTeams(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	b := joined(t, l, "Ben")
	if err := l.SetVariant(b.PlayerID, Variant{Mode: "rounds", RoundLimit: 10}); err == nil {
		t.Fatal("nur der Gastgeber wählt die Variante")
	}
	if err := l.SetVariant(a.PlayerID, Variant{Mode: "mission", Teams: true}); err == nil {
		t.Fatal("Mission mit Teams müsste abgelehnt werden")
	}
	if err := l.SetVariant(a.PlayerID, Variant{Mode: "rounds", RoundLimit: 2}); err == nil {
		t.Fatal("zu kurzes Rundenlimit müsste abgelehnt werden")
	}
	must(t, l.SetVariant(a.PlayerID, Variant{Mode: "rounds", RoundLimit: 10, Teams: true}))
	must(t, l.TakeSeat(a.PlayerID, 0))
	must(t, l.TakeSeat(b.PlayerID, 1))
	must(t, l.SetTeam(b.PlayerID, 1))
	must(t, l.SetReady(a.PlayerID, true))
	must(t, l.SetReady(b.PlayerID, true))
	if _, _, _, err := l.StartCheck(a.PlayerID); err == nil {
		t.Fatal("beide im selben Team: Start müsste abgelehnt werden")
	}
	must(t, l.SetTeam(b.PlayerID, 3))
	must(t, l.SetReady(b.PlayerID, true))
	seats, _, v, err := l.StartCheck(a.PlayerID)
	if err != nil {
		t.Fatal(err)
	}
	if v.Mode != "rounds" || v.RoundLimit != 10 || !v.Teams || seats[0].Team != 1 || seats[1].Team != 3 {
		t.Fatalf("Variante %+v, Plätze %+v %+v", v, seats[0], seats[1])
	}
	l.SetAllowed(Allowed{Rounds: true})
	if st := l.State(); st.Variant.Teams || st.Variant.Mode != "world" {
		t.Fatalf("abgeschaltete Teams fallen zurück auf Weltherrschaft, %+v", st.Variant)
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestRoundLimitRange(t *testing.T) {
	l := New(func() []gamemap.Summary { return []gamemap.Summary{{ID: "erde", Name: "Erde", MaxPlayers: 10}} }, "erde")
	l.SetAllowed(Allowed{Rounds: true, RoundMin: 5, RoundMax: 10, RoundDefault: 7})
	if l.State().Variant.RoundLimit != 7 {
		t.Fatalf("Startwert 7 erwartet: %d", l.State().Variant.RoundLimit)
	}
	a := joined(t, l, "Anna").PlayerID
	_ = l.TakeSeat(a, 0)
	if err := l.SetVariant(a, Variant{Mode: "rounds", RoundLimit: 12}); err == nil {
		t.Fatal("12 Runden liegen außerhalb der Spanne")
	}
	if err := l.SetVariant(a, Variant{Mode: "rounds", RoundLimit: 9}); err != nil {
		t.Fatal(err)
	}
	l.SetAllowed(Allowed{Rounds: true, RoundMin: 3, RoundMax: 8, RoundDefault: 5})
	if l.State().Variant.RoundLimit != 8 {
		t.Fatalf("auf 8 begrenzt erwartet: %d", l.State().Variant.RoundLimit)
	}
}

func TestFogVariant(t *testing.T) {
	l := newLobby()
	a := joined(t, l, "Anna")
	must(t, l.SetVariant(a.PlayerID, Variant{Mode: "world", Fog: true}))
	if !l.State().Variant.Fog {
		t.Fatal("Nebel des Krieges müsste gewählt sein")
	}
	l.SetAllowed(Allowed{Rounds: true, Teams: true})
	if l.State().Variant.Fog {
		t.Fatal("abgeschalteter Nebel fällt weg")
	}
	if err := l.SetVariant(a.PlayerID, Variant{Mode: "world", Fog: true}); err == nil {
		t.Fatal("Nebel ist im Admin-Panel abgeschaltet und müsste abgelehnt werden")
	}
}
