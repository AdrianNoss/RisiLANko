package lobby

import "testing"

// Nach einem WLAN-Aussetzer verbindet sich der Browser neu, bevor der Server
// die alte Verbindung aufgibt. Das späte Ende der alten Verbindung darf den
// Spieler nicht als getrennt markieren.
func TestOverlappingConnectionsStayConnected(t *testing.T) {
	l := newLobby()
	s := joined(t, l, "Anna")
	if err := l.TakeSeat(s.PlayerID, 0); err != nil {
		t.Fatal(err)
	}
	l.Connect(s.Token) // neue Verbindung, alte noch offen
	l.Disconnect(s.PlayerID)
	if !l.Connected(s.PlayerID) {
		t.Fatal("Spieler mit offener zweiter Verbindung gilt als getrennt")
	}
	l.Disconnect(s.PlayerID)
	if l.Connected(s.PlayerID) {
		t.Fatal("ohne Verbindung muss der Spieler getrennt sein")
	}
	if l.State().Seats[0] == nil {
		t.Fatal("Platz muss beim Trennen erhalten bleiben")
	}
}

// Ohne Token (anderes Gerät, gelöschter Speicher) holt der gleiche Name den
// Platz eines getrennten Spielers zurück, samt seinem Token.
func TestReclaimByName(t *testing.T) {
	l := newLobby()
	anna := joined(t, l, "Anna")
	if err := l.TakeSeat(anna.PlayerID, 3); err != nil {
		t.Fatal(err)
	}
	l.SetInGame(true)

	fresh := l.Connect("")
	if _, ok, err := l.Reclaim(fresh.PlayerID, "", "anna"); err == nil || ok {
		t.Fatalf("solange Anna verbunden ist, darf niemand ihren Platz nehmen: ok=%v err=%v", ok, err)
	}
	l.Disconnect(anna.PlayerID)

	sess, ok, err := l.Reclaim(fresh.PlayerID, "", "  ANNA ")
	if err != nil || !ok {
		t.Fatalf("Rückkehr per Name fehlgeschlagen: ok=%v err=%v", ok, err)
	}
	if sess.PlayerID != anna.PlayerID || sess.Token != anna.Token || sess.Name != "Anna" {
		t.Fatalf("falscher Spieler: %+v", sess)
	}
	if !l.Connected(anna.PlayerID) {
		t.Fatal("Anna muss wieder verbunden sein")
	}
	if len(l.State().Spectators) != 0 {
		t.Fatalf("vorläufiger Zuschauer muss verschwinden: %+v", l.State().Spectators)
	}
	// Das Ende der übernommenen Verbindung trennt Anna wieder.
	l.Disconnect(anna.PlayerID)
	if l.Connected(anna.PlayerID) {
		t.Fatal("Anna muss nach dem Schließen getrennt sein")
	}
}

func TestReclaimByIDAndUnknownName(t *testing.T) {
	l := newLobby()
	ben := joined(t, l, "Ben")
	if err := l.TakeSeat(ben.PlayerID, 1); err != nil {
		t.Fatal(err)
	}
	l.Disconnect(ben.PlayerID)

	fresh := l.Connect("")
	if _, ok, err := l.Reclaim(fresh.PlayerID, "", "Carla"); err != nil || ok {
		t.Fatalf("unbekannter Name ist ein neuer Spieler: ok=%v err=%v", ok, err)
	}
	if _, _, err := l.Reclaim(fresh.PlayerID, "gibtsnicht", ""); err == nil {
		t.Fatal("unbekannte ID muss abgelehnt werden")
	}
	sess, ok, err := l.Reclaim(fresh.PlayerID, ben.PlayerID, "")
	if err != nil || !ok || sess.PlayerID != ben.PlayerID {
		t.Fatalf("Rückkehr per Platz fehlgeschlagen: %+v ok=%v err=%v", sess, ok, err)
	}
}
