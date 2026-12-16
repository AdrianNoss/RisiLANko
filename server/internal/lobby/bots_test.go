package lobby

import "testing"

func TestBots(t *testing.T) {
	l := newLobby()
	host := joined(t, l, "Anna")
	guest := joined(t, l, "Ben")
	if err := l.Bot(host.PlayerID, "add", 1, "", "amok", 0); err == nil {
		t.Fatal("ohne Freigabe im Admin-Panel keine KI")
	}
	l.SetAllowed(Allowed{Bots: true})
	if err := l.Bot(guest.PlayerID, "add", 1, "", "amok", 0); err == nil {
		t.Fatal("nur der Gastgeber setzt KI-Gegner")
	}
	if err := l.Bot(host.PlayerID, "add", 1, "", "wahnsinn", 0); err == nil {
		t.Fatal("unbekannte Stufe")
	}
	if err := l.Bot(host.PlayerID, "add", 1, "", "amok", 0); err != nil {
		t.Fatal(err)
	}
	if err := l.Bot(host.PlayerID, "add", 2, "", "", 0); err != nil {
		t.Fatal(err)
	}
	st := l.State()
	bot, bot2 := st.Seats[1], st.Seats[2]
	if bot == nil || bot.Bot != "amok" || !bot.Ready || !bot.Connected || bot2.Bot != "herausfordernd" || bot.Name == bot2.Name {
		t.Fatalf("KI-Plätze falsch: %+v %+v", bot, bot2)
	}
	if l.Connected(bot.PlayerID) {
		t.Fatal("KI gilt im Spielablauf nicht als verbunden")
	}
	if st.HostID != host.PlayerID {
		t.Fatal("KI wird nie Gastgeber")
	}
	// Nur KI auf den Plätzen: keine Partie.
	if _, _, _, err := l.StartCheck(host.PlayerID); err == nil {
		t.Fatal("ohne Menschen keine Partie")
	}
	_ = l.TakeSeat(host.PlayerID, 0)
	// Allein gegen KI: der Gastgeber startet, ohne eigens „Bereit“ zu drücken.
	seats, _, _, err := l.StartCheck(host.PlayerID)
	if err != nil || len(seats) != 3 || seats[1].Bot != "amok" {
		t.Fatalf("Partie mit KI: %v %+v", err, seats)
	}
	// Den Namen einer KI kann niemand übernehmen.
	other := l.Connect("")
	if _, ok, _ := l.Reclaim(other.PlayerID, "", bot.Name); ok {
		t.Fatal("KI-Platz darf niemand zurückholen")
	}
	if err := l.Bot(host.PlayerID, "level", 0, bot.PlayerID, "spaziergang", 0); err != nil || l.BotLevel(bot.PlayerID) != "spaziergang" {
		t.Fatalf("Stufe ändern: %v", err)
	}
	// Nach der Partie bleiben KI-Gegner bereit.
	l.SetInGame(true)
	l.SetInGame(false)
	if !l.State().Seats[1].Ready {
		t.Fatal("KI bleibt bereit")
	}
	if err := l.Bot(host.PlayerID, "remove", 0, bot.PlayerID, "", 0); err != nil || l.State().Seats[1] != nil {
		t.Fatalf("KI entfernen: %v", err)
	}
	// Abschalten im Admin-Panel räumt die übrigen KI-Plätze.
	l.SetAllowed(Allowed{})
	if l.State().Seats[2] != nil {
		t.Fatal("abgeschaltete KI muss den Platz räumen")
	}
}

// Nach einer Änderung an Variante oder Karte bleiben KI-Gegner bereit,
// sonst ließe sich die Partie nicht mehr starten.
func TestBotsStayReadyAfterVariantChange(t *testing.T) {
	l := newLobby()
	host := joined(t, l, "Gustav")
	l.SetAllowed(Allowed{Rounds: true, Bots: true, RoundMin: MinRoundLimit, RoundMax: MaxRoundLimit, RoundDefault: DefaultRoundLimit})
	if err := l.TakeSeat(host.PlayerID, 0); err != nil {
		t.Fatal(err)
	}
	if err := l.Bot(host.PlayerID, "add", 1, "", "amok", 0); err != nil {
		t.Fatal(err)
	}
	if err := l.SetVariant(host.PlayerID, Variant{Mode: "rounds", RoundLimit: 3}); err != nil {
		t.Fatal(err)
	}
	if bot := l.State().Seats[1]; bot == nil || !bot.Ready {
		t.Fatalf("KI-Gegner muss bereit bleiben: %+v", bot)
	}
	if _, _, _, err := l.StartCheck(host.PlayerID); err != nil {
		t.Fatalf("Partie muss startbar sein: %v", err)
	}
}
