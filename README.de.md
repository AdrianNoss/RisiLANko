<p align="center">
  <img src="docs/banner.jpg" alt="RisiLANko – Lazarus sterb! Edition – Jeder braucht einen Rambo!" width="100%">
</p>

<p align="center">
  <i>Lazarus sterb! Edition</i><br><br>
  <b>Rundenbasiertes Eroberungsspiel für LAN-Partys.</b><br>
  Alle spielen im Browser, ein Server im Docker-Container führt die Partie.<br>
  Linux und Windows gemischt, bis zu 10 Feldherren je Tisch, komplett offline im LAN.
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#erste-partie">Erste Partie</a> ·
  <a href="#spielregeln">Spielregeln</a> ·
  <a href="#konfiguration">Konfiguration</a> ·
  <a href="#entwickeln">Entwickeln</a>
</p>

<p align="center">
  <a href="https://adriannoss.github.io/RisiLANko/de/">Projektseite</a> · <a href="README.md">English</a> · <b>Deutsch</b>
</p>

<p align="center">
  <img src="docs/screenshots/planung.jpg" alt="Planungsphase auf der Pergamentkarte Erde" width="90%">
</p>

## Was RisiLANko kann

- **Gleichzug statt Warten:** Alle planen gleichzeitig und verdeckt, dann löst der Server die Runde in vier Kampfstufen auf. Keiner sitzt eine halbe Stunde daneben.
- **Bis zu 10 Feldherren** pro Partie, beliebig viele Partien gleichzeitig auf einem Server
- **Vier Pergamentkarten:** „Erde“ mit 60 Gebieten in 7 Kontinenten, als Bonus „Deutschland“ mit 64 Gebieten in 9 Regionen, „Saarland“ mit 50 Gemeinden in 6 Kreisen und „Mainzweiler und Umgebung“ mit 38 Dörfern in 7 Regionen, jeweils mit Regionsbonus, eigenen geheimen Missionen, Zoom und Verschieben
- **Kampfansicht für alle:** ein kleines 3D-Diorama mit Holzfiguren, Farbwürfeln, Würfeln-Knopf und Rückzug
- **Spielvarianten:** Weltherrschaft, Rundenlimit mit Punkten, geheime Missionen, Teams, Nebel des Krieges
- **KI-Gegner in drei Stufen:** „Spaziergang“, „Herausfordernd“ und „Amok“ füllen freie Plätze, im Admin-Panel freizugeben
- **Auswertung nach der Partie:** Rangliste und Grafen über Gebiete, Armeen, Nachschub, Verluste und Eroberungen für alle
- **Partie speichern und fortsetzen:** Der Gastgeber unterbricht eine lange Partie, am nächsten Abend geht sie weiter, auch nach einem Neustart des Servers
- **Rangliste des Abends:** Siege, Eroberungen und Titel wie „Rambo des Abends“ über alle Partien, bleibt über Neustarts erhalten
- **Beamer-Modus:** Zuschauerbild für den Beamer mit großer Karte, Kämpfen, Ansagen und Live-Rangliste, ohne Geheimes zu verraten
- **Ewige Bestenliste:** Siege, Rambo-Titel und Lieblingskarten über alle Abende hinweg
- **Feldpost:** Chat an alle, ans Team oder privat, als einfahrbares Fenster
- **Bündnisse:** Waffenstillstand zwischen zwei Feldherren für ein paar Runden, öffentlich oder geheim; wer ihn bricht, steht für alle sichtbar als Paktbrecher da
- **Sprecher und Klang:** Ansagen eines englischen Sprechers (Text auch auf Deutsch), Kampflärm und Marschmusik oder eigene Musik per Upload im Admin-Panel, alles abschaltbar
- **Sessions mit Passwort** und ein **interner Modus**, in dem nur Eingeladene den Server sehen
- **Admin-Panel** für Sessions, Voreinstellungen, Spielvarianten, Spielregeln, Würfeltabelle, Landkarten (mit Hochladen und Karteneditor) und Musik; alles übersteht Neustarts
- **Deutsch und Englisch:** Die Oberfläche folgt der Browsersprache und lässt sich im Einstellungsdialog umstellen
- **Ein Container, keine Cloud:** Schriften, Grafiken und Töne kommen vom eigenen Server

## Installation

### Mit Docker (empfohlen)

Voraussetzung ist ein Rechner im LAN mit Docker und Docker Compose, zum Beispiel ein Linux-Server, ein NAS oder ein Windows-PC mit Docker Desktop. Die Mitspieler brauchen nur einen aktuellen Browser.

Jedes Release gibt es als fertiges Image für `linux/amd64` und `linux/arm64` (etwa Raspberry Pi oder ARM-NAS): `ghcr.io/adriannoss/risilanko`. Dafür reichen zwei Dateien, der Quellcode wird nicht gebraucht:

```sh
mkdir risilanko && cd risilanko
curl -fsSLO https://raw.githubusercontent.com/AdrianNoss/RisiLANko/main/docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/AdrianNoss/RisiLANko/main/.env.example -o .env
# Admin-Passwort und Wunschwerte in der .env eintragen
docker compose up -d
```

Unter Windows in der PowerShell `curl.exe` statt `curl` tippen.

Danach öffnen alle im Browser `http://<ip-des-servers>:8080`. Das Admin-Panel öffnet der Knopf „Admin-Panel“ oben rechts oder direkt `http://<ip-des-servers>:8080/admin`. Der Info-Knopf im Spiel zeigt die laufende Version.

- **Admin-Passwort:** steht in der `.env` unter `RISILANKO_ADMIN_PASSWORD`. Ohne Eintrag erzeugt der Server beim Start eins und schreibt es ins Log: `docker compose logs risilanko`.
- **Anderer Port:** `RISILANKO_PORT` in der `.env` ändern.
- **Firewall:** Den Port (Standard 8080, TCP) auf dem Server freigeben, unter Linux etwa `sudo ufw allow 8080/tcp`, unter Windows in der Windows-Firewall eine eingehende Regel anlegen.
- **Feste Version:** Ohne Angabe gilt `latest`. Wer auf einer Version bleiben will, trägt in der `.env` etwa `RISILANKO_IMAGE_TAG=0.2.0` ein (`0.2` folgt den Fehlerbehebungen von 0.2). Alle Versionen stehen unter [Releases](https://github.com/AdrianNoss/RisiLANko/releases), was sich geändert hat, im [Änderungsprotokoll](CHANGELOG.de.md).
- **Aktualisieren:** `docker compose pull && docker compose up -d`. Rangliste, Admin-Einstellungen, hochgeladene Karten und Musik bleiben in den Volumes erhalten.
- **Stoppen:** `docker compose down`

Nur mal ausprobieren? `docker run -d -p 8080:8080 -e RISILANKO_ADMIN_PASSWORD=geheim ghcr.io/adriannoss/risilanko` reicht, dann übersteht aber nichts einen Neustart.

Eigene Karten lassen sich einhängen, ohne das Image neu zu bauen: siehe die auskommentierten `volumes` in `docker-compose.yml`.

#### Image selbst bauen

Aus einem Klon des Repositorys baut `docker compose up -d --build` das Image aus dem Quellcode, statt es herunterzuladen. Aktualisieren mit `git pull && docker compose up -d --build`.

### Ohne Docker

Mit Go 1.26 und Node.js 22 lässt sich RisiLANko auch direkt bauen, unter Linux wie unter Windows:

```sh
cd client && npm ci && npm run build && cd ..
cd server && go build -o risilanko ./cmd/risilanko && cd ..
RISILANKO_MAPS_DIR=maps RISILANKO_CLIENT_DIR=client/dist RISILANKO_ADMIN_PASSWORD=geheim ./server/risilanko
```

Unter Windows (PowerShell) die Variablen vorher mit `$env:RISILANKO_ADMIN_PASSWORD="geheim"` usw. setzen und `go build -o risilanko.exe ./cmd/risilanko` verwenden.

## Erste Partie

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/startseite.jpg" alt="Startseite mit Sessions"></td>
    <td width="50%"><img src="docs/screenshots/lobby.jpg" alt="Lobby mit Plätzen, Farben und Spielvariante"></td>
  </tr>
  <tr>
    <td><b>Startseite:</b> offene Sessions, ein Schloss zeigt Passwortschutz. Rechts legt man eine neue an.</td>
    <td><b>Lobby:</b> Platz nehmen, Farbe wählen, „Bereit“. Der Gastgeber wählt Karte und Variante und startet.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/kampf.jpg" alt="Kampfansicht mit Holzfiguren"></td>
    <td><img src="docs/screenshots/feldpost.jpg" alt="Feldpost als einfahrbares Fenster"></td>
  </tr>
  <tr>
    <td><b>Kampf:</b> Alle sehen jeden Kampf. Angreifer und Verteidiger würfeln per Knopf oder Leertaste.</td>
    <td><b>Feldpost:</b> Nachrichten an alle, ans Team oder privat. Taste C klappt sie ein und aus.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/verstaerkung.jpg" alt="Verstärkungsphase mit Nachschub und Karten"></td>
    <td><img src="docs/screenshots/bestaetigen.jpg" alt="Neue Armeen blinken, alle bestätigen"></td>
  </tr>
  <tr>
    <td><b>Verstärkung:</b> Jede Runde beginnt mit einer eigenen Phase für Nachschub und Kartentausch.</td>
    <td><b>Lage ansehen:</b> Danach blinken alle neuen Armeen auf der Karte, und es geht erst weiter, wenn alle bestätigt haben.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/angriffe.jpg" alt="Alle geplanten Angriffe als Pfeile auf der Karte, alle bestätigen"></td>
    <td><img src="docs/screenshots/kampfansage.jpg" alt="Kampfansage, beide Kontrahenten nehmen den Kampf an"></td>
  </tr>
  <tr>
    <td><b>Angriffe im Überblick:</b> Vor der Kampfphase sehen alle sämtliche geplanten Angriffe, die Fenster klappen ein. Die Kämpfe beginnen, wenn jeder bestätigt hat.</td>
    <td><b>Kampfansage:</b> Die beteiligten Gebiete blinken, der Sprecher nennt die Angriffsart. Die Kampfansicht öffnet sich erst, wenn beide Kontrahenten bereit sind. Am Ende klickt der Sieger OK.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/bewegung.jpg" alt="Bewegungsphase: Truppen verschieben nach den Kämpfen"></td>
    <td><img src="docs/screenshots/nachschub.jpg" alt="Nachschub-Übersicht zu Rundenbeginn mit Gebieten und Nachschub aller Feldherren"></td>
  </tr>
  <tr>
    <td><b>Bewegungsphase:</b> Nach allen Kämpfen verschiebt jeder einmal Truppen über eigene, verbundene Gebiete. Danach endet die Runde.</td>
    <td><b>Nachschub-Übersicht:</b> Zu Beginn jeder Runde sieht jeder, wie viele Gebiete die Feldherren halten und wie viel Nachschub das bringt. Jeder klickt sie für sich weg (oder Esc).</td>
  </tr>
</table>

1. Einer legt auf der Startseite eine Session an, auf Wunsch mit Passwort. Den Direktlink `/s/<code>` zeigt die App-Leiste oben, ein Klick kopiert ihn.
2. Alle anderen klicken die Session in der Liste an oder öffnen den Link, geben einen Namen ein und nehmen einen Platz.
3. Sind alle bereit, startet der Gastgeber. Wer zwischendurch den Browser neu lädt oder kurz die Verbindung verliert, landet automatisch wieder auf seinem Platz (der Browser merkt sich dafür je Session ein Token). Wer ohne dieses Token zurückkommt, etwa von einem anderen Gerät oder aus einem privaten Fenster, sieht die Partie zunächst als Zuschauer und wählt über „Platz zurückholen“ den eigenen getrennten Feldherrn; in der Lobby reicht dafür derselbe Name. Solange ein Spieler verbunden ist, kann niemand seinen Platz übernehmen. Ist jemand gegangen und blockiert den Start, entfernt ihn der Gastgeber in der Lobby mit ✕ neben dem Namen; der Platz ist dann frei, und ein neuer Beitritt bleibt möglich.

   <p align="center"><img src="docs/screenshots/wiedereinstieg.jpg" alt="Zuschauer holt den Platz eines getrennten Feldherrn zurück" width="80%"></p>

4. Eine lange Partie muss nicht an einem Abend fertig werden. Der Server speichert jede Partie zu Beginn jeder Phase und bei jedem abgegebenen Befehl im Datenordner (`spielstaende/`). Der Gastgeber unterbricht sie mit ⏸ neben der Uhr; alle landen in der Lobby, und die Partie steht dort unter „Gespeicherte Partien“ mit Karte, Runde, Phase und Feldherren. Mit „Fortsetzen“ geht sie in dieser oder einer neuen Session weiter, auch nach einem Neustart des Servers oder wenn die Session inzwischen geschlossen wurde. Wer dabei mit demselben Namen in der Lobby ist, sitzt sofort wieder auf seinem Platz, die anderen holen sich ihren Platz wie oben mit ihrem Namen zurück; KI-Gegner sitzen von selbst wieder. Die laufende Phase beginnt mit voller Zeit von vorn, Befehle daraus werden neu abgegeben. Wird gerade gekämpft, geht es mit der Planung dieser Runde weiter. Eine entschiedene Partie löscht ihren Spielstand; der Gastgeber kann alte Stände auch selbst löschen.

   <p align="center"><img src="docs/screenshots/spielstaende.jpg" alt="Lobby nach dem Unterbrechen mit der Liste der gespeicherten Partien" width="80%"></p>

Während der Partie gehört der ganze Bildschirm der Karte. Im Streifen über der Karte stehen links die Feldherren und rechts die Befehle als feste Leisten neben der Rundenanzeige; sie verdecken keine Gebiete und müssen nicht aufgeklappt werden. Bei jedem Feldherrn steht während der Planung, ob er noch plant (…) oder bereit ist (✓), vorne zählt die Leiste mit, wie viele schon bereit sind; Gebiete, Armeen, Nachschub und Karten zeigt der Tooltip. Sitzen viele am Tisch, kürzt die Leiste zuerst die Namen und zeigt bei bis zu 10 Feldherren nur noch die Wappen mit den Anfangsbuchstaben und einem Punkt für die Bereitschaft. Auf schmalen Bildschirmen (unter 1400 px) steht die Rundenanzeige in einer eigenen Zeile darüber. Die Befehlsleiste zeigt, was als Nächstes zu tun ist, wie viele Befehle geplant sind (Klick klappt die Liste darunter auf) und den Knopf zum Abgeben; die Armeenwahl für einen Angriff erscheint kurz darunter. Unten neben den Nachschubkarten (Taste K) liegen der Bericht der Runde (Taste R) und die Bündnisse (Taste B), beide standardmäßig zugeklappt. Die Feldpost (Taste C) fährt rechts ein.

## Spielregeln

1. Auf der Startseite eine Session anlegen oder einer beitreten. In der Lobby nehmen alle einen Platz und klicken „Bereit“. Der Gastgeber (wer zuerst beigetreten ist) startet.
2. Die Gebiete werden zufällig verteilt. Alle setzen gleichzeitig ihre Startarmeen (Klick auf ein eigenes Gebiet, Umschalt-Klick setzt alle übrigen Armeen, Strg-Klick fünf, Rechtsklick nimmt eine zurück, Umschalt-Rechtsklick alle). Dafür gibt es 3 Minuten. Danach blinken alle gesetzten Armeen auf der Karte auf, und erst wenn alle „Weiter“ geklickt haben, beginnt die erste Runde.
3. Jede Runde beginnt mit einer Übersicht aller Feldherren: gehaltene Gebiete, Kontinentbonus und der daraus folgende Nachschub; jeder klickt sie für sich weg. Dann folgt die Verstärkung: Alle setzen gleichzeitig ihren Nachschub und tauschen Karten ein. Pro Gebiet dürfen dabei höchstens 5 neue Armeen stehen; reichen die eigenen Gebiete dafür nicht, steigt die Grenze entsprechend (etwa 7 pro Gebiet bei 13 Armeen und 2 Gebieten). Nicht gesetzte Armeen landen zufällig auf eigenen Gebieten, ebenfalls innerhalb dieser Grenze. Danach blinken die neuen Armeen bei allen auf, alle bestätigen, und die Befehlsphase beginnt: Alle planen gleichzeitig und verdeckt ihre Angriffe und Vorstöße. Gesteuert wird per Klickfolge: erst das eigene Gebiet, aus dem man angreift, dann das Ziel, dann die Zahl der Armeen bestätigen. Ein erneuter Klick auf ein schon angegriffenes Gebiet zeigt den geplanten Angriff: Dort lassen sich die Armeen ändern, 0 bricht ihn ab. Von dort plant man auch einen Vorstoß (Ziel anklicken, Armeen wählen; eine Armee bleibt nach der Eroberung stehen). Jede Phase endet, wenn alle abgegeben haben oder die Zeit abläuft (Standard je 3 Minuten).
4. Der Server löst die Runde auf: Ausmarsch, Grenzgefechte, Kriegsbeute, Masseninvasionen, normale Angriffe, Vorstöße, Schlussgefechte. Jeder Kampf öffnet bei allen die Kampfansicht: ein kleines 3D-Diorama mit Holzfiguren (Fußsoldat 1, Reiter 10, Kanone 20), Salven, Rauch, umfallenden Verlusten, Kampflärm, Schreien und Jubel. Gewürfelt wird mit Farbwürfeln: Jede angreifende Armee wirft einen eigenen 12-seitigen Würfel (ein Dodekaeder mit den Augen 1 bis 6, je nach Farbe unterschiedlich oft; er taumelt beim Wurf in 3D über alle Achsen und bleibt mit dem gewürfelten Auge gerade nach vorn stehen, die Zahl aufrecht) gegen den einen Würfel des Verteidigers, auch wenn ein Spieler aus mehreren Gebieten angreift (jedes Startgebiet ist eine eigene Armee); Gleichstand gewinnt der Angreifer. Je größer die Armee, desto stärker die Farbe (Weiß, Gelb, Orange, Rot, Schwarz). Wer einen Vergleich verliert, büßt an dieser Front so viele Armeen ein, wie der schwächste Würfel des Wurfs angibt; gewinnt der Verteidiger gegen alle, verliert jede angreifende Armee (Weiß 1 bis Schwarz 5); schrumpft ein Heer unter eine Schwelle, würfelt es ab dem nächsten Wurf mit der schwächeren Farbe. Greifen mehrere Spieler dasselbe Gebiet an, kämpfen sie gemeinsam gegen den Verteidiger, jede Armee mit eigenem Würfel; fällt das Gebiet, würfeln die überlebenden Angreifer untereinander um die Kriegsbeute. Die Tabelle lässt sich im Admin-Panel ändern. Angreifer und Verteidiger drücken für jeden Wurf „Würfeln“ (oder die Leertaste); gewürfelt wird, wenn beide bereit sind. Wer nicht rechtzeitig drückt oder getrennt ist, würfelt automatisch (Standard nach 8 Sekunden). Wer 10 Sekunden lang nicht würfelt, bei dem blinkt groß „ROLL JETZT!“; ist das automatische Würfeln kürzer eingestellt, blinkt es 3 Sekunden vorher. Der Angreifer kann jederzeit „Durchkämpfen“ (im Admin-Panel abschaltbar) oder „Rückzug“ wählen; beim Rückzug kehren die übrigen Armeen ins Startgebiet zurück.

   Zwischen den Schritten hält die Auflösung an, damit alle mitkommen: Zuerst sehen alle sämtliche geplanten Angriffe als Pfeile auf der Karte, und die Kämpfe beginnen erst, wenn jeder bestätigt hat. Dann sagt der Sprecher die Kampfstufe an, kurze Pause. Vor jedem Kampf blinken Angreifer- und Zielgebiet, der Sprecher nennt die Art des Angriffs wie im Vorbild („Standard attack!“, „Border clash!“, „Mass invasion!“, „Spoils of war!“, „Surge attack!“), und erst wenn beide Kontrahenten „Zum Kampf“ geklickt haben, öffnet sich die Kampfansicht. Bei einer Masseninvasion steht jede angreifende Front in ihrer Farbe mit Namensschild im Kreis um den Verteidiger. Nach jedem Wurf fliegt ein großer Pfeil in der Farbe des Gewinners zum Verlierer, erst beim Einschlag fällt der Soldat; mehrere Fronten schießen nacheinander. Ansagen wie „Europe has fallen!“ kommen erst, wenn das Kampffenster zu ist. Bei jedem dieser Überblicke klappen die Fenster (Karten, Bericht) ein, damit alle die ganze Karte sehen; ein Klick oder die Taste öffnet sie wieder. Die Würfel drehen vor jedem Ergebnis gut eine Sekunde. Ist der Kampf entschieden, bleibt das Fenster offen, bis der Sieger „OK“ klickt. Wer getrennt ist, hält nichts auf; nach spätestens 60 Sekunden geht es von selbst weiter (`RISILANKO_CONFIRM_SECONDS`, im Admin-Panel änderbar).
5. Wer ein Gebiet erobert hat, zieht eine Nachschubkarte (siehe unten). Wer alle Gebiete hält, gewinnt.
6. Nach allen Kämpfen kommt die Bewegungsphase (Standard 3 Minuten): Jeder darf einmal Truppen von einem eigenen Gebiet in ein eigenes Gebiet verschieben, das über eine Kette eigener Gebiete verbunden ist. Im Ausgangsgebiet bleibt mindestens eine Armee. Danach blinken die verschobenen Truppen, alle bestätigen, und die Runde ist zu Ende.

<p align="center"><img src="docs/screenshots/roll-jetzt.jpg" alt="„ROLL JETZT!“ blinkt bei dem, der nicht würfelt" width="80%"></p>

Die Regeln stehen in `server/internal/game`. Kurzfassung der Auflösung:

| Stufe | Wann | Ablauf |
| --- | --- | --- |
| Grenzgefecht | zwei Spieler greifen sich an derselben Grenze gegenseitig an | beide Angriffsarmeen werfen je einen Farbwürfel, bei Gleichstand verlieren beide; der Sieger zieht in einer späteren Stufe gegen die zurückgebliebenen Verteidiger weiter |
| Kriegsbeute | mehrere Spieler greifen dasselbe Gebiet an | alle Angreifer kämpfen gemeinsam gegen den Verteidiger, jede Armee mit eigenem Würfel; fällt das Gebiet, würfeln die Überlebenden um die Beute |
| Masseninvasion | ein Spieler greift aus mehreren Gebieten dasselbe Ziel an | alle Startgebiete kämpfen gemeinsam, jedes mit eigenem Würfel |
| Angriff | ein Angreifer aus einem Gebiet gegen ein Gebiet | Farbwürfel gegen Farbwürfel, Gleichstand gewinnt der Angreifer; gekämpft wird bis zum Ende oder bis zum Rückzug |
| Vorstoß | Folgeangriff aus einem Gebiet, das man in dieser Runde erobern will | läuft nur nach erfolgreicher Eroberung, höchstens mit den dort angekommenen Armeen; vorher für andere unsichtbar |
| Schlussgefecht | ein Gebiet ist Ziel eines Vorstoßes und zugleich eines Angriffs oder einer Masseninvasion | beide Kämpfe laufen erst ganz am Ende der Runde, zuerst der Angriff, dann der Vorstoß |

Die Karte lässt sich mit dem Mausrad oder den Knöpfen unten rechts zoomen und mit gedrückter Maustaste verschieben.

Armeen in einem Angriffsbefehl verteidigen ihr Startgebiet nicht mehr. Angriffe eines Spielers aus mehreren Gebieten auf dasselbe Ziel kämpfen gemeinsam.

Greifen Mitspieler eines Teams dasselbe Gebiet gemeinsam an und siegen, besetzt es, wer mit den meisten Armeen in den Kampf ging (bei Gleichstand, wer mehr Überlebende hat). Die Überlebenden der anderen kehren in ihre Startgebiete zurück. Ist ein Startgebiet inzwischen verloren, gehen sie in ein anderes Startgebiet dieses Angriffs; gibt es keins mehr, bleiben sie beim Mitspieler im eroberten Gebiet. Um die Beute würfeln nur verschiedene Teams, und zwar so lange, bis nur noch eines Armeen hat.

### Nachschubkarten

Die Karten haben ihren eigenen Reiter „Karten“ (Taste K) unten in der Mitte. Jede Karte zeigt ein Gebiet und eine Einheit: Soldat, Reiter oder Kanone. Dazu kommen zwei Joker, die alle drei Einheiten zeigen. Wer in einer Runde mindestens ein Gebiet erobert, zieht am Ende der Runde eine Karte. Eingetauscht wird, indem man drei Karten anklickt und „Satz eintauschen“ wählt. Das geht jederzeit: In der Verstärkung stehen die Armeen sofort bereit, in jeder anderen Phase werden sie erst in der nächsten Verstärkung gutgeschrieben (der Reiter zeigt sie bis dahin als „Schon eingetauscht“).

| Satz | Armeen |
| --- | --- |
| 3 Soldaten | 4 |
| 3 Reiter | 6 |
| 3 Kanonen | 8 |
| je ein Soldat, Reiter und eine Kanone | 10 |

Ein Joker ersetzt jede Einheit, es zählt der beste mögliche Satz. Für jede eingetauschte Karte, die ein eigenes Gebiet zeigt, gibt es 2 Armeen mehr, die man frei setzen darf; die Karte trägt dann ein grünes „+2“. Der Tauschknopf rechnet diesen Bonus mit. Wer eine Runde mit 5 oder mehr Karten beginnt, tauscht automatisch den besten Satz ein. Wer einen Gegner ausschaltet, übernimmt dessen Karten. Der Fensterkopf zeigt, wie viele Karten man hat und ob ein Satz möglich ist. Solange ein Satz eingetauscht werden kann, blinkt der eingeklappte Reiter und zeigt das Symbol ⇄, damit niemand ihn übersieht.

<p align="center"><img src="docs/screenshots/karten.jpg" alt="Reiter Karten mit Soldat, Reiter, Kanone und Joker" width="90%"></p>

<p align="center"><img src="docs/screenshots/karten-hinweis.jpg" alt="Eingeklappter Karten-Reiter blinkt mit dem Symbol ⇄, weil ein Satz eingetauscht werden kann" width="50%"></p>

### Spielvarianten

Der Gastgeber wählt in der Lobby die Siegbedingung und ob in Teams gespielt wird. Welche Varianten zur Wahl stehen, legt das Admin-Panel fest.

| Variante | Sieg |
| --- | --- |
| Weltherrschaft | wer alle Gebiete hält (gilt auch in den anderen Varianten) |
| Rundenlimit (3 bis 50 Runden) | nach der letzten Runde die höchste Punktzahl: 1 Punkt je Gebiet, gehaltene Kontinente zählen ihren Bonus doppelt; bei Gleichstand entscheiden die Armeen |
| Geheime Mission | wer sein geheimes Ziel zuerst erfüllt (Gebiete halten, starke Gebiete halten, zwei Kontinente beherrschen, einen Gegner besiegen oder eine Kartenmission wie „Die Hanse“ erfüllen); erfüllen es mehrere in derselben Runde, gewinnt, wer mehr Gebiete hat. Fällt der Gegner durch andere, gibt es ein Ersatzziel. Die Zielgrößen richten sich nach der Spielerzahl. |
| Teams (zusätzlich, bis zu 5 Teams) | Teams gewinnen gemeinsam, greifen sich nicht an und dürfen Armeen ins Teamgebiet verschieben. Hält ein Team einen Kontinent gemeinsam, wird der Kontinentbonus beim Nachschub nach gehaltenen Gebieten aufgeteilt: erst abgerundet, die übrigen Armeen gehen an die größten Reste (bei Gleichstand an den mit weniger Gebieten); beim Rundenlimit zählt die Summe der Teampunkte. Nicht mit geheimen Missionen kombinierbar. |

**Nebel des Krieges** (zusätzlich, mit jeder Variante kombinierbar): Jeder sieht die Armeen nur in eigenen Gebieten und deren Nachbargebieten, in Teampartien auch in denen der Mitspieler. Wem ein Gebiet gehört, sehen alle; verborgene Gebiete sind blasser und zeigen „?“ statt der Armeezahl, in der Feldherrenleiste steht bei Gegnern „? A“. Kämpfe sehen weiterhin alle, danach schließt sich der Nebel wieder. Der Server schickt jedem nur, was er sehen darf, im Browser lässt sich also nichts nachschauen. Zuschauer und der Beamer-Bildschirm sehen keine Armeen (damit niemand auf der Leinwand nachschaut); nach Partieende lichtet sich der Nebel. Auch KI-Gegner halten sich an den Nebel.

<p align="center"><img src="docs/screenshots/nebel.jpg" alt="Nebel des Krieges: ferne Gebiete sind blass und zeigen ein Fragezeichen statt ihrer Armeen" width="90%"></p>

### Karten Deutschland, Saarland und Mainzweiler

Neben der „Erde“ wählt der Gastgeber in der Lobby drei weitere Karten. **Deutschland** teilt die 16 Länder in 64 Gebiete aus ganzen Landkreisen (Schleswig, Ruhrgebiet, Allgäu, …) und 9 Regionen mit Bonus. Das **Saarland** spielt sich auf 50 Gebieten, eines je Gemeinde (Ensdorf und Bous sowie Quierschied und Friedrichsthal sind zusammengelegt), die 6 Kreise sind die Regionen. **Mainzweiler und Umgebung** zoomt ganz nah heran: 38 Dörfer rund um Mainzweiler bei Ottweiler, von Bliesen bis Neunkirchen und von Eppelborn bis Lautenbach, jedes mit einem Punkt an seinem Ortskern, in 7 Regionen wie Illtal, Grubenland oder St. Wendeler Land.

Jede der drei Karten bringt 9 eigene geheime Missionen mit: alle genannten Gebiete gleichzeitig halten, etwa „Die Hanse“, „Entlang der Elbe“ oder „Die Weinbaugebiete“ in Deutschland, „Entlang der Saar“, „Kohle und Stahl“ oder „Der Saargau“ im Saarland, „Rund um Mainzweiler“, „Entlang der Ill“ oder „Das Ostertal“ rund um Mainzweiler. Kartenmissionen kommen doppelt so oft wie die anderen Arten und lassen sich im Admin-Panel abschalten. Wer seine Mission aufklappt, sieht die geforderten Gebiete auf der Karte golden umrandet.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/karte-deutschland.jpg" alt="Karte Deutschland mit aufgeklappter Kartenmission"></td>
    <td width="50%"><img src="docs/screenshots/karte-saarland.jpg" alt="Karte Saarland mit aufgeklappter Kartenmission"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/karte-mainzweiler.jpg" alt="Karte Mainzweiler und Umgebung mit aufgeklappter Kartenmission"></td>
    <td width="50%"></td>
  </tr>
</table>

### KI-Gegner

Fehlen Mitspieler, setzt der Gastgeber KI-Feldherren auf freie Plätze. Erst muss das Admin-Panel sie freigeben (Schalter „KI-Gegner“ unter „Varianten“, Standard aus). Dann steht bei jedem freien Platz die Auswahl „+ KI“ mit drei Stufen:

| Stufe | So spielt sie |
| --- | --- |
| Spaziergang | setzt ihren Nachschub zufällig an die Grenzen, greift höchstens einmal pro Runde und nur mit doppelter Übermacht an, setzt manche Runde ganz aus und verschiebt nie |
| Herausfordernd | baut Fronten auf, holt sich Kontinente, lässt an gefährdeten Grenzen Verteidiger stehen, tauscht Karten früh ein und zieht Armeen aus dem Hinterland nach |
| Amok | ballt den Nachschub, greift überall an, wo es sich lohnt, auch gemeinsam aus mehreren Gebieten, nutzt Vorstöße, bricht fremde Kontinente auf und jagt schwache Feldherren |

KI-Gegner sehen nur, was alle sehen, plus ihre eigenen Karten. Sie geben ihre Befehle sofort ab, würfeln automatisch und halten keine Bestätigung auf. Einen Waffenstillstand nimmt „Spaziergang“ immer an, „Herausfordernd“ nur, wenn der Anbieter nicht der Stärkste ist, „Amok“ nie; einen geschlossenen Pakt bricht keine KI, und seinem einvernehmlichen Ende stimmt jede zu. Stufe und Team lassen sich in der Lobby ändern, das ✕ räumt den Platz. Mindestens ein Mensch muss mitspielen, allein gegen eine oder mehrere KI reicht. Der Gastgeber muss dafür nicht eigens „Bereit“ drücken, „Partie starten“ genügt. In die Rangliste des Abends kommen KI-Gegner nicht.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/ki-lobby.jpg" alt="Lobby mit drei KI-Gegnern in den Stufen Amok, Herausfordernd und Spaziergang"></td>
    <td width="50%"><img src="docs/screenshots/ki-partie.jpg" alt="Planungsphase gegen drei KI-Gegner"></td>
  </tr>
</table>

### Bündnisse und Waffenstillstand

Zwei Feldherren können einen Waffenstillstand schließen. Im Fenster „Bündnisse“ (Taste B, unten neben dem Bericht) wählt man einen Gegner und eine Laufzeit von 1 bis 10 Runden (Standard 3) und klickt „Pakt anbieten“. Der andere sieht das Angebot im selben Fenster und als Hinweis in der Rundenanzeige und kann annehmen oder ablehnen; ein eigenes Angebot lässt sich zurückziehen. Bieten sich zwei gegenseitig einen Pakt an, gilt er sofort mit der kürzeren Laufzeit. Angebote sehen nur die beiden Beteiligten, geschlossene Pakte sehen alle: im Fenster mit ihrer Laufzeit, in der Feldherrenleiste als Kettenglied beim eigenen Partner.

Ein Pakt, der in der Aufstellung oder Verstärkung geschlossen wird, gilt ab dieser Runde, sonst ab der nächsten. So kann niemand annehmen, während der andere schon einen Angriff auf ihn geplant hat. Gesperrt ist im Pakt nichts: Wer seinen Partner trotzdem angreift (auch per Vorstoß), bricht den Pakt. Der Bruch wird beim Ausmarsch für alle aufgedeckt, bei einem verdeckten Vorstoß erst, wenn er losläuft: Die Leiste „Die Angriffe stehen fest“ nennt ihn, der Sprecher ruft „Verrat!“, der Bericht vermerkt ihn, und der Paktbrecher trägt für den Rest der Partie ein gesprengtes Kettenglied in der Feldherrenleiste. Alle Brüche stehen im Fenster unter „Gebrochene Pakte“. Wer beim Planen einen Paktpartner angreifen will, sieht die Ziele rot gestrichelt und bekommt eine Warnung. Greifen sich beide Partner an, sind beide Paktbrecher. In Teampartien gibt es Pakte nur zwischen verschiedenen Teams.

Ein Pakt lässt sich auch **einvernehmlich beenden**, das zählt nicht als Bruch. Neben dem eigenen Pakt schlägt „Beenden“ dem Partner das Ende vor. Er sieht den Vorschlag im Fenster und als Hinweis in der Rundenanzeige; nur wenn er zustimmt, endet der Pakt. Lehnt er ab oder zieht man den Vorschlag zurück, läuft der Pakt weiter. In der Aufstellung und Verstärkung endet er sofort, ab der Planung erst nach der laufenden Runde, damit kein schon geplanter Angriff nachträglich erlaubt wird. Den Vorschlag sehen nur die beiden Partner.

Im Admin-Panel lassen sich die Bündnisse auf **geheim** stellen (Varianten, „Bündnisse geheim“, gilt ab der nächsten Partie). Dann sehen einen Pakt nur die beiden Partner: im Fenster und als Kettenglied in der Feldherrenleiste. Alle anderen merken nichts davon, bis einer der beiden den Pakt bricht; der Verrat wird genauso aufgedeckt wie bei öffentlichen Bündnissen. Zum Partieende werden alle Pakte offengelegt.

<p align="center"><img src="docs/screenshots/admin-varianten.jpg" alt="Admin-Panel, Varianten mit dem Schalter Bündnisse geheim" width="80%"></p>

<p align="center"><img src="docs/screenshots/buendnisse.jpg" alt="Fenster Bündnisse mit einem Angebot, einem laufenden Pakt und dem Vorschlag, ihn zu beenden" width="90%"></p>

### Siegesfeier

Steht der Sieger fest, regnet nach dem letzten Kampf Konfetti in den Farben der Sieger und in Gold über den Bildschirm. Mitten über der Karte erscheint ein Banner mit dem Namen des Siegers (oder des Teams) und dem Grund für den Sieg: die ganze Karte erobert („Hat das Saarland erobert.“), nach dem Rundenlimit mit den meisten Punkten vorn oder die geheime Mission erfüllt, samt Missionstext. Dazu spielt eine kurze eigene Fanfare aus Blechbläsern und Pauken, die mit Web Audio im Browser entsteht; sie läuft, wenn Schlachtlärm oder Musik eingeschaltet ist, und die Musik wird währenddessen leiser. Danach folgt die Siegesmusik aus dem Admin-Panel. Ein Klick schließt das Banner, nach etwa sieben Sekunden geht die Auswertung auf. Wer im System „Bewegung reduzieren“ eingestellt hat, bekommt das Banner ohne Konfetti und Animation.

<p align="center"><img src="docs/screenshots/siegesfeier.jpg" alt="Siegesbanner mit Konfettiregen über der Karte" width="90%"></p>

### Auswertung

Ist die Partie entschieden, öffnet sich bei allen die Auswertung über die gesamte Partie, auch bei Zuschauern. Oben steht die Rangliste mit Gebieten und Armeen am Ende, dem Höchststand, vernichteten und verlorenen Armeen sowie eroberten und verlorenen Gebieten. Darunter zeigen Linien den Verlauf von Gebieten, Armeen und Nachschub Runde für Runde; beim Überfahren erscheinen die Werte aller Feldherren für diese Runde, ein Klick auf einen Namen hebt dessen Linien hervor. Balken vergleichen vernichtete und verlorene Armeen und eroberte Gebiete. Über „Auswertung anzeigen“ im Siegfenster lässt sie sich erneut öffnen.

<p align="center"><img src="docs/screenshots/auswertung.jpg" alt="Auswertung nach Partieende mit Rangliste und Verlaufsgrafen" width="90%"></p>

**Rambos:** Ein Rambo ist eine einzelne Armee, die mindestens fünf Gegner besiegt, bevor sie selbst fällt. Gezählt wird ab dem Moment, in dem eine Seite nur noch eine Armee hat: als Verteidiger über mehrere Angriffe und Runden hinweg, solange niemand dazukommt, als einzelner Angreifer auch über die Eroberung hinaus, wenn er das Gebiet danach allein hält. In gemeinsamen Angriffen mehrerer Feldherren zählt nur der Verteidiger. Die Auswertung listet die Rambos der Partie mit Gebiet und Runde, der beste ist der „Rambo der Partie“.

<p align="center"><img src="docs/screenshots/rambos.jpg" alt="Rambos der Partie in der Auswertung" width="80%"></p>

### Rangliste des Abends

Jede entschiedene Partie aus allen Sessions landet in der Rangliste des Abends: Partien, Siege, eroberte Gebiete, vernichtete und verlorene Armeen, ausgeschaltete Feldherren und Rambos. Feldherren werden am Namen erkannt (Groß- und Kleinschreibung egal), also am besten den ganzen Abend denselben Namen nehmen. Abgebrochene Partien zählen nicht. Dazu gibt es Titel: **Rambo des Abends** (die Armee, die allein die meisten Gegner besiegt hat), **Feldherr des Abends** (meiste Siege), **Eroberer des Abends**, **Scharfrichter des Abends** (meiste ausgeschaltete Feldherren) und **Pechvogel des Abends** (meiste verlorene Armeen). Bei Gleichstand teilen sich mehrere einen Titel.

Die Rangliste steht auf der Startseite und öffnet sich nach jeder Partie über „Rangliste des Abends“ in der Auswertung; die Mitspieler der Partie sind darin hervorgehoben. Sie liegt im Datenordner des Servers (`RISILANKO_DATA_DIR`, im Container das Volume `data` unter `/app/data`) und übersteht Neustarts. Im Admin-Panel beginnt „Neuer Abend: Rangliste leeren“ von vorn.

<p align="center"><img src="docs/screenshots/rangliste.jpg" alt="Rangliste des Abends mit Titeln wie Rambo des Abends" width="90%"></p>

### Ewige Bestenliste

Neben „Heute Abend“ zeigt die Rangliste den Reiter **Ewige Bestenliste**. Sie zählt jede entschiedene Partie wie die Rangliste des Abends, wird aber bei „Neuer Abend“ nicht geleert: Abende, Partien, Siege und Siegquote, Rambos und der beste Rambo, dazu wie oft jemand **Feldherr des Abends** und **Rambo des Abends** war und seine **Lieblingskarte** (die Karte mit den meisten Partien). Die Titel des laufenden Abends zählen schon mit; endgültig gutgeschrieben werden sie, wenn im Admin-Panel ein neuer Abend beginnt. Oben stehen Ehrentitel: **Rekordsieger**, **Ewiger Rambo** (die meisten Titel „Rambo des Abends“), **Bester Rambo aller Zeiten**, **Stammgast** (die meisten Abende) und die **Lieblingskarte** der Runde.

Die Liste liegt als `bestenliste.json` im Datenordner neben der Rangliste. Beim ersten Start mit dieser Version wird ein schon laufender Abend übernommen. Im Admin-Panel löscht „Ewige Bestenliste löschen“ sie nach einer Rückfrage.

<p align="center"><img src="docs/screenshots/bestenliste.jpg" alt="Ewige Bestenliste mit Rekordsieger, Ewigem Rambo und Lieblingskarte" width="90%"></p>

### Beamer-Modus

Für den Beamer oder einen großen Fernseher im Raum: „Beamer“ in der App-Leiste neben dem Session-Link öffnet die Session in einem neuen Fenster als Zuschauerbild (Adresse `/s/<code>?beamer`). Ein Klick auf „Vollbild mit Ton starten“ schaltet auf Vollbild und erlaubt Sprecher und Kampflärm (Browser spielen Ton erst nach einem Klick); F schaltet das Vollbild um.

Vor der Partie zeigt der Beamer den Link zum Mitspielen, die Feldherren auf ihren Plätzen und die Karte. Während der Partie füllt die Karte das Bild. Rechts steht eine große Live-Rangliste: Platz, Gebiete und Armeen (beim Rundenlimit auch Punkte), die Gebiete seit Rundenbeginn als Pfeil, gehaltene Kontinente, öffentliche Pakte und während der Planung, wer fertig ist. Wer auf- oder absteigt, gleitet an den neuen Platz. Jeder Kampf öffnet die Kampfansicht, der Sprecher sagt Phasen und Kämpfe an, die Nachschub-Übersicht schließt sich nach 15 Sekunden von selbst, und am Ende kommen Siegesfeier und Auswertung.

Der Beamer zeigt nur, was alle sehen: keine Karten, keine geplanten Angriffe oder Vorstöße vor dem Losschlagen, keine geheimen Pakte und keine Missionen. Er nimmt nie einen Platz ein, auch wenn dafür der Browser eines Feldherrn benutzt wird, und kann nichts senden. Unter den Zuschauern taucht er nicht auf.

<p align="center"><img src="docs/screenshots/beamer.jpg" alt="Beamer-Ansicht in der Planung: große Karte ohne die geplanten Angriffe, rechts die Live-Rangliste" width="90%"></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/beamer-lobby.jpg" alt="Beamer vor der Partie mit Link zum Mitspielen, Plätzen und Karte"></td>
    <td width="50%"><img src="docs/screenshots/beamer-kampf.jpg" alt="Beamer während eines Kampfs mit Kampfansicht und Live-Rangliste"></td>
  </tr>
</table>

### Feldpost, Sprecher und Klang

Die Feldpost (Chat) fährt per Klick auf den Reiter am rechten Rand oder mit der Taste C aus, ohne die Karte zu verdecken. Nachrichten gehen an alle, ans eigene Team oder an einen einzelnen Spieler; ein Klick auf den Absender antwortet direkt. Bei geschlossener Feldpost zählt ein Abzeichen die ungelesenen Nachrichten.

Ein Sprecher sagt Phasen, Kampfstufen, eroberte Kontinente, ausgeschiedene Spieler und den Sieg an.

Dazu kommen Schlachtlärm (Schwertklirren, vereinzelte Musketen und ab und zu eine Kanone, kein Dauerrauschen) und Musik (ein leiser Marsch für Pfeife und Trommeln, eigene Komposition). Alles zum Ton steckt im Einstellungsdialog hinter dem Zahnrad oben rechts: ein Gesamtschalter „Ton“ mit Gesamtlautstärke, dazu Sprecher, Schlachtlärm und Musik, je mit eigenem Schalter und eigener Lautstärke. Die Einstellungen gelten pro Browser und bleiben gespeichert.

<p align="center"><img src="docs/screenshots/einstellungen.jpg" alt="Einstellungsdialog für Ton, Sprecher, Schlachtlärm und Musik" width="70%"></p>

Die Tasten **M** (Ton an/aus) und **+ / −** (Gesamtlautstärke) wirken überall, auch bei geschlossenem Dialog.

Gleich daneben zeigt der Info-Knopf (ⓘ) die Version, den Autor und einen Link zur Projektseite auf GitHub. Die Versionsnummer kommt aus `client/package.json`.

<p align="center"><img src="docs/screenshots/info.jpg" alt="Info-Dialog mit Version, Autor und Link zu GitHub" width="70%"></p>

**Eigene Musik:** Im Admin-Panel unter „Musik“ lädt der Admin eigene Stücke hoch (MP3, OGG, Opus, M4A, AAC, FLAC, WAV oder WebM, bis 100 MB je Datei, per Dateiauswahl oder Ziehen und Ablegen). Dort lassen sie sich anhören, umbenennen und löschen. Ein Stück lässt sich als **Siegesmusik** wählen: Es läuft einmal am Ende der Partie, sobald der Sieger feststeht, und nicht in der normalen Wiedergabeliste. Während der Partie spielt jeder Browser die Stücke in zufälliger Reihenfolge, auf Wunsch abwechselnd mit dem eingebauten Marsch; im Einstellungsdialog steht, was gerade läuft, und ein Knopf springt zum nächsten Stück. Die Dateien liegen im Musikordner des Servers (`RISILANKO_MUSIC_DIR`, im Container das Volume `music` unter `/app/music`) und überstehen Neustarts und Updates. Dateien, die man von Hand in den Ordner legt, nimmt der Server beim nächsten Start auf.

<p align="center"><img src="docs/screenshots/admin-musik.jpg" alt="Admin-Panel mit hochgeladenen Musikstücken" width="80%"></p>

### Tastenkürzel

Der Einstellungsdialog listet auch alle Tastenkürzel; die Taste **?** (oder F1) öffnet ihn direkt dort.

| Taste | Wirkung |
|---|---|
| Umschalt-Klick | Verstärken: alle übrigen Armeen aufs Gebiet setzen |
| Strg-Klick | Verstärken: fünf Armeen setzen |
| Rechtsklick / Umschalt-Rechtsklick | Verstärken: eine / alle Armeen zurücknehmen |
| Umschalt-Klick aufs Ziel | Angriff, Vorstoß oder Verschieben mit allen verfügbaren Armeen, ohne Mengen-Dialog |
| Enter | Befehle abgeben (im Mengen-Dialog: Zahl übernehmen, sie ist zum Eintippen schon markiert) |
| Esc | Auswahl aufheben, Mengen-Dialog oder Nachschub-Übersicht schließen |
| Leertaste | Würfeln oder Weiter |
| K / R / B | Karten, Bericht, Bündnisse |
| C | Feldpost |
| M | Ton an oder aus |
| + / − | Gesamtlautstärke um 10 % lauter oder leiser |
| ? | Übersicht der Tastenkürzel |

<p align="center"><img src="docs/screenshots/tastenkuerzel.jpg" alt="Tastenkürzel im Einstellungsdialog" width="70%"></p>

### Sprache

Die Oberfläche gibt es auf Deutsch und Englisch, samt Gebiets- und Kontinentnamen auf der Karte, Meldungen des Servers und geheimen Missionen. Beim ersten Besuch entscheidet die Browsersprache: Deutsch für deutsche Browser, sonst Englisch. Im Einstellungsdialog unter „Sprache“ lässt sie sich umstellen; die Wahl gilt pro Browser. Mitspieler mit verschiedenen Sprachen können am selben Tisch sitzen. Der Sprecher spricht immer Englisch; sein eingeblendeter Text folgt der Oberfläche.

<p align="center"><img src="docs/screenshots/englisch.jpg" alt="Planungsphase mit englischer Oberfläche" width="90%"></p>

Schlachtlärm, Musketen, Kanonen und Musik entstehen im Browser; Schreie und Jubel sind CC0-Aufnahmen von Freesound (Herkunft in `client/public/audio/sfx/CREDITS.md`, Werkzeug in `scripts/sfx/`).

## Sessions und Zugang

- **Sessions:** Jede Session ist eine eigene Partie mit eigener Lobby und eigener Feldpost, so laufen mehrere Tische gleichzeitig. Ist niemand mehr in der Lobby, schließt der Server die Session nach einer Minute. Läuft gerade eine Partie, wartet er 30 Minuten, damit getrennte Spieler wieder einsteigen können. Das Admin-Panel kann Sessions schließen und Partien beenden.
- **Session-Passwort:** Wer eine Session anlegt, kann ein Passwort vergeben. Die Seite fragt es vor dem Betreten ab, auch für Zuschauer. Der Server speichert nur einen Hash.
- **Interner Modus:** Mit einem Server-Passwort (`RISILANKO_SERVER_PASSWORD` oder im Admin-Panel) ist schon die Startseite gesperrt. Wer es nicht kennt, sieht keine Sessions und kommt auch per Direktlink nicht hinein. Angemeldete Browser bleiben 30 Tage angemeldet, ein neues Passwort meldet alle Geräte ab.
- **Admin-Panel:** geschützt mit `RISILANKO_ADMIN_PASSWORD`. Falsche Server-, Session- und Admin-Passwörter werden gebremst.
- **Internet:** RisiLANko ist fürs LAN gebaut. Wer es ins Internet stellt, sollte einen Reverse-Proxy mit HTTPS davorsetzen, sonst gehen Passwörter im Klartext über die Leitung.

## Admin-Panel

Unter `/admin` stellt der Admin alles für den Abend ein. Links steht das Menü mit vier Gruppen, rechts immer nur eine Seite. Oben auf jeder Seite steht, ab wann Änderungen gelten; „?“ neben einem Feld erklärt mehr. Geänderte Werte übernimmt erst die Speichern-Leiste unten, beim Verlassen der Seite wird vor ungespeicherten Änderungen gewarnt. Karten und Musik wirken sofort. Am Handy klappt das Menü ein. Alles Gespeicherte liegt in `einstellungen.json` im Datenordner (`RISILANKO_DATA_DIR`) und übersteht Neustarts.

- **Sessions, Rangliste, Bestenliste:** Partien beenden, Sessions schließen, einen neuen Abend beginnen, die ewige Bestenliste löschen. Die Sessions aktualisieren sich von selbst.
- **Voreinstellungen:** eingebaut sind „Standard“, „Schnelle Runde“ (90 s je Phase, Auto-Würfeln nach 5 s, kleine Kämpfe unter 5 Armeen ohne Knopf, Rundenlimit 8) und „Langer Abend“ (300 s je Phase, keine Grenze für Bestätigungen, Rundenlimit 20). Den aktuellen Stand kann man als eigene Voreinstellung speichern, später laden, überschreiben, umbenennen oder löschen. Vor dem Laden zeigt das Panel, welche Werte sich ändern. Weicht ein Wert später von der aktiven Voreinstellung ab, ist er markiert und lässt sich einzeln zurücksetzen.
- **Varianten:** Rundenlimit, Geheime Missionen, Teams, Nebel des Krieges, KI-Gegner und Bündnisse an oder aus, Bündnisse öffentlich oder geheim; Spanne und Startwert des Rundenlimits.
- **Missionen:** welche Missionsarten verteilt werden (auch die Kartenmissionen von Deutschland, Saarland und Mainzweiler) und wie groß die Ziele sind.
- **Regeln:** Armeen je Kartensatz, Gebietsbonus, Zwangstausch, Mindestnachschub, Verstärkungsgrenze, Vorstöße pro Runde und Startarmeen je Spielerzahl. Gilt ab der nächsten Partie.
- **Zeiten:** Phasenzeiten, Auto-Würfeln, kleine Kämpfe, Bestätigungen, Durchkämpfen; unter „Anzeige und Pausen“ Rückblick, Blinkzeit und Pause nach Kampfansagen.
- **Würfel:** Seiten je Auge, Armeegrenzen und Verluste je Farbe.
- **Karten:** Karten freigeben oder sperren, die Standardkarte für neue Sessions wählen und neue Karten als ZIP mit `map.json` und `map.svg` hochladen (höchstens 10 MB). Der Server prüft die Karte und lehnt Grafiken mit Skripten ab. Hochgeladene Karten liegen in `data/maps/` und lassen sich wieder löschen, eingebaute nur sperren. Neue Karten entstehen auch im Karteneditor (siehe unten).
- **Musik:** eigene Stücke hochladen und die Siegesmusik wählen (siehe oben).
- **Zugang:** Passwortschutz für den ganzen Server (interner Modus).
- **Grenzen:** Höchstzahl der Sessions und wie lange leere Sessions und Lobbys offen bleiben.

<p align="center"><img src="docs/screenshots/admin.jpg" alt="Admin-Panel mit Menü und offenen Sessions" width="80%"></p>

<p align="center"><img src="docs/screenshots/admin-zeiten.jpg" alt="Zeiten mit geändertem Wert, Abweichung von der Voreinstellung und Speichern-Leiste" width="80%"></p>

<p align="center"><img src="docs/screenshots/admin-regeln.jpg" alt="Regeln im Admin-Panel" width="48%"> <img src="docs/screenshots/admin-karten.jpg" alt="Karten im Admin-Panel mit Vorschau und Hochladen" width="48%"></p>

### Karteneditor

Unter „Karten“ öffnet „Karteneditor öffnen“ (oder „Bearbeiten“ bei einer Karte) den Editor unter `/admin/editor`. Die Grafik zeichnet man in einem Grafikprogramm wie Inkscape: jedes Gebiet ein eigener Pfad oder eine Gruppe mit eigener id. Der Editor macht daraus die Karte:

- **Auswählen:** Klick auf ein Element legt es als Gebiet an oder öffnet es. „Alle freien Elemente als Gebiete anlegen“ erledigt das für die ganze Grafik. Noch freie Elemente haben einen gestrichelten Rand.
- **Gebiet:** Name, englischer Name, id und Kontinent.
- **Kontinente:** Name, Bonus und Farbe. Die Farbe färbt die Gebiete in der Grafik.
- **Nachbarn:** Gebiet wählen, dann angrenzende Gebiete anklicken, als Landgrenze oder Seeweg. Seewege kann der Editor als gestrichelte Linien in die Grafik zeichnen.
- **Beschriftung:** Klick setzt die Stelle für Armeezahl und Namen.
- **Prüfen und speichern:** Der Server prüft die Karte (alle Gebiete erreichbar, jede id vorhanden). Gespeichert wird als neue Karte oder als Ersatz für eine hochgeladene; eingebaute Karten öffnet der Editor als Kopie. Der Entwurf bleibt im Browser, bis man neu beginnt.

<p align="center"><img src="docs/screenshots/karteneditor.jpg" alt="Karteneditor mit der Erde als Vorlage, Skandinavien und seine Nachbarn gewählt" width="80%"></p>


## Konfiguration

Alle Einstellungen kommen als Umgebungsvariablen, mit Docker Compose aus der `.env`. Die Regel- und Zeitwerte sind nur Startwerte: Sobald im Admin-Panel etwas gespeichert ist, gilt `einstellungen.json` im Datenordner.

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `RISILANKO_ADDR` | `:8080` | Adresse und Port |
| `RISILANKO_MAPS_DIR` | `maps` | Kartenordner |
| `RISILANKO_CLIENT_DIR` | `client/dist` | Gebauter Browser-Client |
| `RISILANKO_ADMIN_PASSWORD` | zufällig | Passwort fürs Admin-Panel |
| `RISILANKO_DEV_ORIGINS` | leer | Zusätzlich erlaubte WebSocket-Origins, kommagetrennt |
| `RISILANKO_PLAN_SECONDS` | `180` | Planungszeit pro Runde; `0` = ohne Zeitlimit (weiter, sobald alle fertig sind), gilt für alle vier Phasenzeiten |
| `RISILANKO_PLACE_SECONDS` | `180` | Zeit zum Verteilen der Startarmeen |
| `RISILANKO_REINFORCE_SECONDS` | `180` | Zeit für die Verstärkungsphase jeder Runde (Nachschub setzen, Karten tauschen) |
| `RISILANKO_MOVE_SECONDS` | `180` | Zeit für die Bewegungsphase am Ende jeder Runde (einmal Truppen verschieben) |
| `RISILANKO_DICE_SECONDS` | `8` | Wartezeit auf den Würfeln-Knopf, danach wird automatisch gewürfelt; `0` = kein Auto-Würfeln |
| `RISILANKO_SMALL_BATTLE` | `0` | Kämpfe, in denen beide Seiten weniger Armeen haben, laufen ohne Knopf; `0` = aus |
| `RISILANKO_ALLOW_BLITZ` | `1` | `0` schaltet „Durchkämpfen“ in der Kampfansicht ab; dann braucht jeder Wurf den Würfeln-Knopf. Im Admin-Panel änderbar |
| `RISILANKO_CONFIRM_SECONDS` | `60` | Höchste Wartezeit auf Bestätigungen zwischen den Phasen und vor und nach jedem Kampf, danach geht es von selbst weiter; `0` = ohne Grenze |
| `RISILANKO_MAX_SESSIONS` | `20` | Höchstzahl gleichzeitiger Sessions (Partien) |
| `RISILANKO_SESSION_IDLE` | `30` | Minuten, nach denen eine leere Session verschwindet, wenn eine Partie läuft (Zeit für den Wiedereinstieg) oder noch niemand drin war |
| `RISILANKO_LOBBY_GRACE` | `60` | Sekunden, nach denen eine Session geschlossen wird, wenn niemand mehr in der Lobby ist und keine Partie läuft |
| `RISILANKO_MUSIC_DIR` | `music` | Ordner für eigene Musik aus dem Admin-Panel (im Container `/app/music`); `-` schaltet eigene Musik ab |
| `RISILANKO_DATA_DIR` | `data` | Datenordner für Rangliste, ewige Bestenliste, Spielstände, Admin-Einstellungen und hochgeladene Karten (im Container `/app/data`); `-` hält alles nur im Speicher bis zum Neustart |
| `RISILANKO_SERVER_PASSWORD` | leer | Interner Modus: Startseite und Sessions nur mit diesem Passwort; leer = offen. Im Admin-Panel änderbar (gilt bis zum Neustart) |

Zeiten, Varianten, Regeln und Session-Grenzen lassen sich außerdem im Admin-Panel ändern (siehe oben). Nur das Server-Passwort aus dem Admin-Panel gilt weiterhin bis zum Neustart.

## Entwickeln

Voraussetzungen: Go 1.26 und Node.js 22.

```sh
# Server (Port 8080)
cd server && RISILANKO_MAPS_DIR=../maps RISILANKO_ADMIN_PASSWORD=test go run ./cmd/risilanko

# Client mit Hot Reload (Port 5173, leitet /ws, /api und /maps an den Server weiter)
cd client && npm install && npm run dev
```

Tests und Prüfungen:

```sh
cd server && go vet ./... && go test ./...
cd client && npm run build
```

### Aufbau

| Ordner | Inhalt |
| --- | --- |
| `server/` | Autoritativer Spielserver in Go: HTTP, WebSocket (`/ws`), Lobby, Kartenprüfung |
| `client/` | Browser-Client in TypeScript mit Vite, ohne Framework |
| `maps/` | Karten, je Ordner eine `map.json` (Spiellogik) und `map.svg` (Grafik) |
| `website/` | Projektseite (Hugo), siehe `website/README.md` |

Alle Schriften, Skripte und Grafiken kommen vom Server, es gibt keine Abhängigkeit zu einem CDN.

Texte stehen auf Deutsch direkt im Code und laufen durch `t()` aus `client/src/i18n.ts`; die englische Fassung steht in `client/src/i18n-en.ts`, Schlüssel ist der deutsche Text. Der Server meldet Fehler auf Deutsch, der Client übersetzt sie über dieselbe Tabelle (`{}` steht dort für einen eingesetzten Wert).

### Kartenformat

Eine Karte ist ein Ordner mit `map.json` und `map.svg`. Jedes Gebiet in `map.json` verweist mit `svgId` auf ein Element der Grafik:

```json
{
  "id": "erde",
  "name": "Erde",
  "names": { "en": "Earth" },
  "maxPlayers": 10,
  "continents": [{ "id": "europa", "name": "Europa", "names": { "en": "Europe" }, "bonus": 5 }],
  "territories": [
    { "id": "island", "name": "Island", "names": { "en": "Iceland" }, "continent": "europa", "svgId": "t-island", "labelPos": [894, 94] }
  ],
  "links": [{ "a": "island", "b": "britische-inseln", "type": "sea" }]
}
```

`names` ist freiwillig und enthält Übersetzungen je Sprachcode; die Oberfläche zeigt sie statt `name` an und ersetzt auch die Beschriftung in der Grafik.

Beim Start prüft der Server jede Karte: Pflichtfelder, eindeutige ids, jede Verbindung gilt beidseitig und kommt nur einmal vor, jeder Kontinent hat Gebiete, jedes Gebiet ist erreichbar, jede `svgId` steht in der Grafik. Fehlerhafte Karten werden mit Begründung im Log und im Admin-Panel gezeigt und nicht geladen.

Die Standardkarte „Erde“ hat 60 Gebiete in 7 Kontinenten. Ihre `map.svg` ist eine Pergamentkarte, die `scripts/map/build_erde.py` aus den gemeinfreien Küsten- und Grenzdaten von [Natural Earth](https://www.naturalearthdata.com) zeichnet. Welche Länder und Provinzen zu welchem Gebiet gehören, steht oben im Skript. Es prüft auch, dass Gebiete mit gemeinsamer Grenze in `map.json` verbunden sind, zeichnet Verbindungen ohne gemeinsame Grenze als gestrichelte Seewege und setzt `labelPos` (Position der Armee-Marke) ins Innere des Gebiets:

```sh
pip install shapely numpy pillow
python3 scripts/map/build_erde.py
```

„Deutschland“, „Saarland“ und „Mainzweiler und Umgebung“ zeichnet `scripts/map/build_regional.py`. Die Einteilung (welche Landkreise, Gemeinden oder Ortsteile ein Gebiet bilden, Regionen, Missionen) steht in `scripts/map/regional_data.py`. Das Skript berechnet Nachbarschaften aus den gemeinsamen Grenzen, den Regionsbonus aus Größe und Zahl der Grenzgebiete und schreibt `map.json` samt Missionen und die Grafik. Kreis-, Gemeinde- und Ortsteilgrenzen, Ortsmittelpunkte, Flüsse und Seen im Saarland stammen aus den [Overture Maps](https://overturemaps.org) (Daten von OpenStreetMap, © OpenStreetMap-Mitwirkende, [ODbL](https://opendatacommons.org/licenses/odbl/)), Nachbarländer, Flüsse und Seen rund um Deutschland von Natural Earth:

```sh
pip install shapely numpy pillow pyarrow fsspec aiohttp
python3 scripts/map/build_regional.py            # alle drei Karten, oder nur: deutschland / saarland / mainzweiler
```

Kartenmissionen stehen optional in `map.json`; `text` ist der Auftrag auf Deutsch, `texts` enthält Übersetzungen:

```json
"missions": [{ "id": "hanse", "name": "Die Hanse", "names": { "en": "The Hanseatic League" },
  "territories": ["hamburg", "bremen", "holstein"], "text": "Die Hanse: Halte …", "texts": { "en": "The Hanseatic League: hold …" } }]
```

Beschriftungen in der Grafik, die keinen Eintrag in `map.json` haben (Nachbarländer, Meere, Titel), tragen ihre englische Fassung im Attribut `data-en`; `|` trennt Zeilen.

Für eigene Karten erzeugt `cd server && go run ./cmd/mapsvg ../maps/<id>` eine schematische Platzhaltergrafik aus `map.json` (Kreise statt Flächen), mit der sich eine Karte schon spielen lässt, bevor sie gezeichnet ist.

### Sprecher

Die Ansagetexte stehen in `client/src/narrator-lines.json`: pro Sprache und Moment mehrere Varianten. `text` ist der angezeigte Text, `speak` (optional) der gesprochene, falls der Anzeigetext Spielernamen enthält. Die Audiodateien liegen fertig in `client/public/audio/narrator/` und werden mit eingecheckt, damit der Docker-Build keine Sprachsynthese braucht. Nach einer Textänderung neu erzeugen.

Einmalig einrichten (Python 3.11 und ffmpeg nötig; beim ersten Lauf werden die Modelle von Hugging Face geladen, danach läuft alles offline):

```sh
sudo apt install ffmpeg
python3.11 -m venv .venv-narrator
.venv-narrator/bin/pip install -r scripts/narrator/requirements.txt
.venv-narrator/bin/python scripts/narrator/generate.py            # alle Ansagen
.venv-narrator/bin/python scripts/narrator/generate.py --only stage3-1.mp3  # einzelne Ansage neu
```

Gesprochen wird nur Englisch, auch bei deutscher Oberfläche; die deutschen Texte in `narrator-lines.json` sind reine Anzeigetexte und werden nicht vertont.

Stimme: [Chatterbox Multilingual](https://github.com/resemble-ai/chatterbox) (MIT-Lizenz). Als Klangvorlage dient `scripts/narrator/ref-onyx.flac`, selbst eine Synthesestimme (Kokoro, Stimme `am_onyx`, Apache 2.0). Chatterbox würfelt etwas, deshalb erzeugt der Generator jede englische Ansage bis zu dreimal und behält per Spracherkennung (faster-whisper) den saubersten Take. Ohne Grafikkarte dauert das etwa 10 bis 30 Sekunden pro Ansage. Chatterbox legt ein unhörbares Wasserzeichen in die Aufnahmen.

Das ist eine generische, frei lizenzierte Synthesestimme und ahmt weder bekannte Sprecher noch das Originalspiel nach.

### Banner

Das Banner oben ist eine HTML-Seite aus einem Ausschnitt der eigenen Karte und wird mit Playwright gerendert: `node scripts/banner/render.cjs` schreibt `docs/banner.jpg` (Deutsch) und `docs/banner-en.jpg` (Englisch).

Das Logo (Säbel und Muskete auf dem Sechseck) liegt als `docs/logo.png` (512 px, transparent) bei. Kopfzeile, Favicon (`favicon.ico`, `favicon-32.png`) und `apple-touch-icon.png` liegen in `client/public/` und werden mit dem Client ausgeliefert.

### Screenshots

Die Bilder in dieser README entstehen mit `node scripts/screenshots/take.cjs` gegen einen frisch gestarteten Server (Admin-Passwort `test`, `RISILANKO_DICE_SECONDS=4`). `SHOT_LANG=en node scripts/screenshots/take.cjs` erzeugt den englischen Satz in `docs/screenshots/en/` für die englische README und die Projektseite. Der GitHub-Workflow **Screenshots** erzeugt beide Sätze nach jedem Release neu und committet sie auf `main`; zwischendurch geht das über **Actions → Screenshots → Run workflow**. Pull Requests lassen vorhandene Bilder deshalb in Ruhe und fügen nur Bilder mit neuem Dateinamen hinzu, so entstehen keine Merge-Konflikte.

### Releases und Versionen

Die Versionsnummern folgen [Semantic Versioning](https://semver.org/lang/de/) (`MAJOR.MINOR.PATCH`). Einzige Quelle ist `version` in `client/package.json`; der Info-Knopf zeigt sie, der Server schreibt sie beim Start ins Log und gibt sie mit `risilanko --version` aus. Was sich ändert, steht in [CHANGELOG.de.md](CHANGELOG.de.md) (Deutsch) und [CHANGELOG.md](CHANGELOG.md) (Englisch); die Projektseite zeigt beide unter „Änderungen“. Pull Requests ändern diese beiden Dateien nicht, so entstehen keine Merge-Konflikte: Jede nennenswerte Änderung legt zwei kleine eigene Dateien in [`changelog.d/`](changelog.d/README.md) an (Deutsch und Englisch), der Release-Workflow sammelt sie ein.

Ein neues Release ist ein Klick auf GitHub, lokal muss nichts laufen:

1. Auf GitHub **Actions → Release → Run workflow** öffnen und die Art der Version wählen: `patch` für Fehlerbehebungen, `minor` für neue Funktionen, `major` für einen großen Umbruch. Auf „Run workflow“ klicken.
2. Der Workflow erhöht die Version in `client/package.json`, committet sie auf `main`, macht in beiden Changelogs aus „Unveröffentlicht“ die neue Version, setzt das Tag (etwa `v0.2.0`), veröffentlicht das Release mit den englischen Changelog-Einträgen plus der automatisch erzeugten Liste der Pull Requests als Release-Notes, baut die Projektseite neu und baut danach das Image für `linux/amd64` und `linux/arm64`. Es landet unter `ghcr.io/adriannoss/risilanko` als `0.2.0`, `0.2` und `latest`.

Ein von Hand veröffentlichtes Release bekommt ebenfalls ein Image, sofern sein Tag zur Version in `client/package.json` passt. Ein vorhandenes Release lässt sich neu bauen, indem man beim Starten des Workflows sein Tag (etwa `v0.1.0`) ins Feld „tag“ einträgt.

Builds ohne Versionsangabe (lokales `docker compose up --build`, `go build`) melden im Server-Log `dev`.

## Eigenständigkeit

RisiLANko ist ein eigenständiges Spiel. Namen, Karte, Gebietsaufteilung, Grafiken, Banner und Töne sind eigene Entwürfe oder frei lizenziert (Küstendaten von Natural Earth, gemeinfrei; Kreis-, Gemeinde- und Ortsteilgrenzen der Karten Deutschland, Saarland und Mainzweiler © OpenStreetMap-Mitwirkende, ODbL; Schreie und Jubel CC0, siehe `client/public/audio/sfx/CREDITS.md`). Aus anderen Spielen wird nichts übernommen.

## Lizenz

RisiLANko ist freie Software unter der [GNU Affero General Public License v3.0 oder später](LICENSE) (AGPL-3.0-or-later). Du darfst das Spiel benutzen, verändern und weitergeben. Wer eine veränderte Fassung weitergibt oder als Server für andere betreibt, muss den Quelltext seiner Änderungen unter derselben Lizenz zugänglich machen.

Mitgelieferte Fremdbestandteile behalten ihre eigene Lizenz: Küstendaten von Natural Earth (gemeinfrei), Schreie und Jubel von Freesound (CC0 1.0), three.js (MIT).
