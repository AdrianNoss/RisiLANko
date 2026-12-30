# Änderungen

Alle wichtigen Änderungen an RisiLANko, neueste Version zuerst. Die Versionen folgen der
[semantischen Versionierung](https://semver.org/lang/de/); jede Version ist ein
[GitHub-Release](https://github.com/AdrianNoss/RisiLANko/releases) mit fertigem Docker-Image
`ghcr.io/adriannoss/risilanko`. Englische Fassung: [CHANGELOG.md](https://github.com/AdrianNoss/RisiLANko/blob/main/CHANGELOG.md).

## Unveröffentlicht

## 0.7.0 – 2026-12-30

### Geändert
- Hält ein Team einen Kontinent gemeinsam, bekommt es jetzt den Kontinentbonus. Er wird nach gehaltenen Gebieten auf die Teammitglieder aufgeteilt; bisher ging das Team leer aus.
- Teampartien: Erobern Mitspieler ein Gebiet gemeinsam, besetzt es der größere Angreifer allein. Die Überlebenden der anderen kehren in ihre Startgebiete zurück, statt dem Größeren zugeschlagen zu werden.

### Behoben
- Der Knopf „Befehle abgeben“ wird in der Befehlsleiste oben rechts nicht mehr abgeschnitten. Wird es eng, kürzt das Spiel zuerst den Klickhinweis und die Ansage in der Mitte. Auf dem Handy bricht die Leiste um.
- Bei vielen Feldherren stehen in den kleinen Wappen nicht mehr zwei Beschriftungen übereinander.
- Karte Mainzweiler: Der Titel wird links nicht mehr abgeschnitten.
- Alle Karten: Die Legende hat unter der letzten Zeile genug Abstand zum Rahmen.
- Teampartien: Verliert der stärkste Angreifer eines Teams den Kampf um die Beute, kämpfen seine Mitspieler weiter. Bisher verschwanden ihre Armeen kampflos.

## 0.6.0 – 2026-12-28

### Neu
- Bündnisse lassen sich einvernehmlich beenden: „Beenden“ im Bündnisfenster schlägt es dem Partner vor, und nur wenn er zustimmt, endet der Pakt, ohne dass jemand als Paktbrecher dasteht.
- Der Gastgeber kann Mitspieler in der Lobby mit ✕ neben dem Namen entfernen, etwa wenn jemand gegangen ist und sein Platz den Start blockiert. Wer entfernt wurde, sieht einen Hinweis und kann neu beitreten.

### Geändert
- Das Admin-Panel hat einen eigenen Knopf oben in der App-Leiste statt des Links am Seitenende. In einer Session öffnet er einen neuen Tab, die Partie läuft weiter.
- Das Kampffenster ist deutlich größer: breiter, mit höherem Schlachtfeld, größeren Figuren und größerer Schrift. Es wächst mit dem Bildschirm mit, auch auf dem Beamer.

### Behoben
- Bericht und Bündnisse: Bei vielen Einträgen wuchs das Fenster über den oberen Bildschirmrand und ließ sich nicht mehr mit der Maus schließen. Jetzt bleibt es unten im Bild und lässt sich scrollen.

## 0.5.0 – 2026-12-23

### Geändert
- Das Admin-Panel hat jetzt ein Menü mit den Gruppen Spielabend, Spiel, Inhalte und Server statt einer langen Seite. Es zeigt die aktive Voreinstellung und markiert jeden Wert, der davon abweicht. Eine Speichern-Leiste erscheint nur bei Änderungen, und Rückfragen nennen die Folgen. Die ewige Bestenliste lässt sich nur noch nach Eintippen eines Worts löschen. Am Handy klappt das Menü ein.

### Behoben
- Kartentausch: Der Gebietsbonus (+2) wird jetzt mitgerechnet und angezeigt, und die Bonusarmeen lassen sich frei setzen statt fest auf dem Gebiet der Karte zu landen. Der Bonus zählt für jede eingetauschte Karte mit einem eigenen Gebiet, bisher nur für eine pro Satz.
- Der Siegestext nennt die gespielte Karte statt immer „die Welt“, zum Beispiel „Anna hat das Saarland erobert.“

## 0.4.0 – 2026-12-22

### Neu
- Bonuskarte „Mainzweiler und Umgebung“: 38 Dörfer in 7 Regionen, mit neun eigenen geheimen Missionen.
- Beamer-Modus: „Beamer“ in der App-Leiste öffnet die Partie als Zuschauerbild für alle im Raum, mit großer Karte, Kämpfen, Ansagen und Live-Rangliste. Karten, geplante Angriffe, geheime Pakte und Missionen bleiben verborgen.
- Partien speichern und fortsetzen: Der Server speichert jede Partie laufend im Datenordner. Der Gastgeber unterbricht sie mit ⏸ und setzt sie später in der Lobby unter „Gespeicherte Partien“ fort, auch nach einem Neustart des Servers. Spieler mit gleichem Namen sitzen sofort wieder auf ihren Plätzen.
- Ewige Bestenliste: neben der Rangliste des Abends ein Reiter mit Siegen, Titeln „Feldherr/Rambo des Abends“ und Lieblingskarten über alle Abende. „Neuer Abend“ löscht sie nicht mehr mit.
- Zu Beginn jeder Runde zeigt eine Übersicht alle Feldherren mit gehaltenen Gebieten, Kontinentbonus und Nachschub. Jeder klickt sie für sich weg.
- Tastenkürzel: Umschalt-Klick aufs Ziel plant Angriff, Vorstoß oder Verschieben gleich mit allen Armeen, Enter gibt die Befehle ab, M schaltet den Ton, + und − ändern die Gesamtlautstärke, ? zeigt alle Kürzel im Einstellungsdialog. Im Mengen-Dialog ist die Zahl zum Eintippen markiert.
- Spielvariante „Nebel des Krieges“: Armeen sieht man nur in eigenen und benachbarten Gebieten. Der Gastgeber schaltet sie in der Lobby zu, das Admin-Panel gibt sie frei.

### Geändert
- KI-Gegner bleiben bereit, wenn der Gastgeber Karte oder Spielvariante ändert. Bisher ließ sich die Partie danach nicht mehr starten.
- Verstärken: Umschalt-Klick setzt jetzt alle übrigen Armeen (bisher fünf), Strg-Klick setzt fünf, Umschalt-Rechtsklick nimmt alle eines Gebiets zurück.
- Phasenzeiten (Aufstellung, Verstärkung, Planung, Bewegung) lassen sich im Admin-Panel auf 0 stellen: ohne Zeitlimit, die Phase endet, sobald alle fertig sind.
- Die Siegesfeier bleibt am Partieende 5 Sekunden länger stehen, bevor die Auswertung aufgeht (12 statt 7 Sekunden).

## 0.3.0 – 2026-12-15

### Geändert
- Neue Kampfreihenfolge: Grenzgefechte, Kriegsbeute, Masseninvasionen, Angriffe, Vorstöße. Trifft ein Vorstoß ein Gebiet, das auch angegriffen wird, laufen beide Kämpfe als Schlussgefechte am Ende der Runde, mit eigener Ansage.
- Nachschubkarten lassen sich jederzeit eintauschen; außerhalb der Verstärkung kommen die Armeen in der nächsten Verstärkungsphase dazu. Der Karten-Reiter blinkt mit ⇄, solange ein Satz möglich ist.
- Beim zwölfseitigen Farbwürfel steht die gewürfelte Zahl jetzt gerade und zeigt nach vorn.
- Ein erneuter Klick auf ein schon angegriffenes Gebiet zeigt den geplanten Angriff; mit 0 Armeen bricht man ihn ab.

## 0.2.0 – 2026-12-14

### Geändert
- Den Rambo-Titel gibt es erst ab fünf Gegnern.
- Würfelt ein Kämpfer 10 Sekunden lang nicht, ruft die Kampfansicht „ROLL JETZT!“.
- Neue Versionen erscheinen per Klick auf GitHub (Actions → Release → Run workflow).

## 0.1.1 – 2026-12-14

### Geändert
- Der Farbwürfel ist jetzt ein zwölfseitiger 3D-Würfel.

## 0.1.0 – 2026-12-14

Erste Version.

### Neu
- Go-Server, Browser-Client und Lobby, alles in einem Docker-Container. Mehrere Sessions gleichzeitig, wahlweise mit Passwort, und ein interner Modus, der den ganzen Server hinter ein Passwort legt.
- Gleichzug für bis zu 10 Feldherren: verstärken, Angriffe planen, Kämpfe ansehen, Truppen bewegen. Bestätigungen zwischen den Phasen und ein Zeitlimit je Phase.
- Gezeichnete Pergamentkarte „Erde“ mit 60 Gebieten, Zoom und farbigen Kontinenten, dazu die Bonuskarten Deutschland und Saarland mit eigenen geheimen Missionen.
- Spielvarianten: Rundenlimit, geheime Missionen und Teams.
- Kampfansicht in 3D mit Farbwürfeln, Kampflärm und Musik, Ansage aller Angriffsarten, alle Fronten mit Pfeilen.
- Würfeln-Knopf mit Auto-Würfeln, Rückzug und Durchkämpfen (abschaltbar).
- Nachschubkarten im eigenen Reiter.
- Bündnisse und Waffenstillstand, wahlweise geheim.
- KI-Gegner in drei Stufen: Spaziergang, Herausfordernd und Amok.
- Feldpost: Chat-Overlay mit Team- und Privatnachrichten.
- Vertonter Sprecher, Siegesmusik, Konfetti und Fanfare am Partieende.
- Auswertung mit Grafen nach der Partie und Rangliste des Abends mit Rambo-Titel.
- Wiedereinstieg nach Verbindungsabbruch.
- Oberfläche auf Englisch und Deutsch, Einstellungen für Ton und Untertitel.
- Admin-Panel: Voreinstellungen, Spielregeln, Varianten, Landkarten, eigene Musik und Karteneditor für SVG-Grafiken.
- README auf Englisch und Deutsch, Projektseite, Lizenz AGPL-3.0-or-later.
- Versionierung und fertiges Docker-Image bei jedem Release.
