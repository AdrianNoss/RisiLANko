package lobby

import "testing"

func TestHostRemovesPlayer(t *testing.T) {
	l := newLobby()
	anna, ben := joined(t, l, "Anna"), joined(t, l, "Ben")
	if err := l.TakeSeat(ben.PlayerID, 1); err != nil {
		t.Fatal(err)
	}
	if err := l.Kick(anna.PlayerID, ben.PlayerID); err != nil {
		t.Fatal(err)
	}
	st := l.State()
	if st.Seats[1] != nil || len(st.Spectators) != 1 {
		t.Fatalf("Ben muss ganz aus der Liste verschwinden: %+v", st)
	}
	// Das alte Token gilt nicht mehr, der Name ist aber wieder frei.
	back := l.Connect(ben.Token)
	if back.PlayerID == ben.PlayerID || back.Name != "" {
		t.Fatalf("altes Token darf Ben nicht zurückbringen: %+v", back)
	}
	if err := l.Join(back.PlayerID, "Ben"); err != nil {
		t.Fatalf("Ben muss neu beitreten können: %v", err)
	}
}

// Der Hauptfall am Spieleabend: Jemand ist weg, sein Platz blockiert den Start.
func TestHostRemovesDisconnectedPlayer(t *testing.T) {
	l := newLobby()
	anna, ben := joined(t, l, "Anna"), joined(t, l, "Ben")
	if err := l.TakeSeat(ben.PlayerID, 1); err != nil {
		t.Fatal(err)
	}
	l.Disconnect(ben.PlayerID)
	if err := l.Kick(anna.PlayerID, ben.PlayerID); err != nil {
		t.Fatal(err)
	}
	if l.State().Seats[1] != nil {
		t.Fatal("Platz muss frei sein")
	}
}

func TestKickRejected(t *testing.T) {
	l := newLobby()
	l.SetAllowed(Allowed{Bots: true})
	anna, ben := joined(t, l, "Anna"), joined(t, l, "Ben")
	if err := l.TakeSeat(ben.PlayerID, 1); err != nil {
		t.Fatal(err)
	}
	if err := l.Bot(anna.PlayerID, "add", 2, "", "", 0); err != nil {
		t.Fatal(err)
	}
	for name, c := range map[string][2]string{
		"nicht Gastgeber": {ben.PlayerID, anna.PlayerID},
		"sich selbst":     {anna.PlayerID, anna.PlayerID},
		"unbekannt":       {anna.PlayerID, "gibtsnicht"},
		"KI-Gegner":       {anna.PlayerID, l.State().Seats[2].PlayerID},
	} {
		if err := l.Kick(c[0], c[1]); err == nil {
			t.Errorf("%s: Fehler erwartet", name)
		}
	}
	l.SetInGame(true)
	if err := l.Kick(anna.PlayerID, ben.PlayerID); err == nil {
		t.Error("während der Partie: Fehler erwartet")
	}
	if l.State().Seats[1] == nil {
		t.Error("Ben muss sitzen bleiben")
	}
}
