# RisiLANko

Rundenbasiertes Eroberungsspiel für LAN-Partys. Alle spielen im Browser, ein zentraler Server im Docker-Container führt die Partie. Läuft unter Linux und Windows, komplett offline im LAN.

Stand: spielbar im Gleichzug. Lobby mit bis zu 10 Plätzen, Startarmeen verteilen, Planung mit Verstärken, Angriffen, Vorstößen, Verschieben und Kartentausch, Auflösung in vier Kampfstufen mit Rückblick für alle, Nachschubkarten, Ausscheiden und Sieg. Admin-Panel mit Kartenübersicht und „Partie beenden“.

## So läuft eine Partie

1. Alle nehmen in der Lobby einen Platz und klicken „Bereit“. Der Gastgeber (wer zuerst beigetreten ist) startet.
2. Die Gebiete werden zufällig verteilt. Alle setzen gleichzeitig ihre Startarmeen (Klick auf ein eigenes Gebiet, Umschalt-Klick setzt fünf, Rechtsklick nimmt eine zurück).
3. Jede Runde planen alle gleichzeitig und verdeckt: Verstärken, Angreifen, Vorstöße, einmal Verschieben, Karten eintauschen. Die Runde endet, wenn alle abgegeben haben oder die Zeit abläuft. Nicht gesetzte Armeen landen zufällig auf eigenen Gebieten.
4. Der Server löst die Runde auf: Verstärkungen, Ausmarsch, Grenzgefechte, Mehrfrontenangriffe, normale Angriffe, Vorstöße, Verschieben. Jeder Kampf öffnet bei allen die Kampfansicht: ein kleines 3D-Diorama mit Holzfiguren (Fußsoldat 1, Reiter 10, Kanone 20), Salven, Rauch, umfallenden Verlusten, Kampflärm, Schreien und Jubel. Gewürfelt wird mit Farbwürfeln: Jede angreifende Front wirft einen 12-seitigen Würfel (Augen 1 bis 6, je nach Farbe unterschiedlich oft) gegen einen Würfel des Verteidigers; Gleichstand gewinnt der Angreifer. Je größer die Armee, desto stärker die Farbe (Weiß, Gelb, Orange, Rot, Schwarz). Wer einen Vergleich verliert, büßt so viele Armeen ein, wie der schwächste Würfel des Wurfs angibt (Weiß 1 bis Schwarz 5); schrumpft ein Heer unter eine Schwelle, würfelt es ab dem nächsten Wurf mit der schwächeren Farbe. Greifen mehrere Spieler dasselbe Gebiet an, kämpfen sie gemeinsam gegen den Verteidiger (jede Front mit eigenem Würfel); fällt das Gebiet, würfeln die überlebenden Angreifer untereinander um die Kriegsbeute. Die Tabelle lässt sich im Admin-Panel ändern. Angreifer und Verteidiger drücken für jeden Wurf „Würfeln“ (oder die Leertaste); gewürfelt wird, wenn beide bereit sind. Wer nicht rechtzeitig drückt oder getrennt ist, würfelt automatisch (Standard nach 8 Sekunden). Der Angreifer kann jederzeit „Durchkämpfen“ oder „Rückzug“ wählen; beim Rückzug kehren die übrigen Armeen ins Startgebiet zurück.
5. Wer ein Gebiet erobert hat, zieht eine Nachschubkarte. Wer alle Gebiete hält, gewinnt.

Die Regeln stehen in `server/internal/game`. Kurzfassung der Auflösung:

| Stufe | Wann | Ablauf |
| --- | --- | --- |
| Grenzgefecht | zwei Spieler greifen sich an derselben Grenze gegenseitig an | beide Angriffsarmeen würfeln mit bis zu 3 Würfeln gegeneinander, Gleichstand kostet beide eine Armee; der Sieger zieht in einer späteren Stufe gegen die zurückgebliebenen Verteidiger weiter |
| Mehrfrontenangriff | mehrere Spieler greifen dasselbe Gebiet an | der stärkste Angreifer zuerst, wer erobert, verteidigt gegen die nächsten |
| Angriff | ein Angreifer gegen ein Gebiet | bis zu 3 gegen bis zu 2 Würfel, Gleichstand gewinnt der Verteidiger, gekämpft wird bis zum Ende |
| Vorstoß | Folgeangriff aus einem Gebiet, das man in dieser Runde erobern will | läuft nur nach erfolgreicher Eroberung, höchstens mit den dort angekommenen Armeen; vorher für andere unsichtbar |

Die Karte lässt sich mit dem Mausrad oder den Knöpfen oben rechts zoomen und mit gedrückter Maustaste verschieben.

### Spielvarianten

Der Gastgeber wählt in der Lobby die Siegbedingung und ob in Teams gespielt wird. Welche Varianten zur Wahl stehen, legt das Admin-Panel fest.

| Variante | Sieg |
| --- | --- |
| Weltherrschaft | wer alle Gebiete hält (gilt auch in den anderen Varianten) |
| Rundenlimit (3 bis 50 Runden) | nach der letzten Runde die höchste Punktzahl: 1 Punkt je Gebiet, gehaltene Kontinente zählen ihren Bonus doppelt; bei Gleichstand entscheiden die Armeen |
| Geheime Mission | wer sein geheimes Ziel zuerst erfüllt (Gebiete halten, starke Gebiete halten, zwei Kontinente beherrschen oder einen Gegner besiegen); erfüllen es mehrere in derselben Runde, gewinnt, wer mehr Gebiete hat. Fällt der Gegner durch andere, gibt es ein Ersatzziel. Die Zielgrößen richten sich nach der Spielerzahl. |
| Teams (zusätzlich, bis zu 5 Teams) | Teams gewinnen gemeinsam, greifen sich nicht an und dürfen Armeen ins Teamgebiet verschieben; beim Rundenlimit zählt die Summe der Teampunkte. Nicht mit geheimen Missionen kombinierbar. |

Die Feldpost (Chat) fährt per Klick auf den Reiter am rechten Rand oder mit der Taste C aus, ohne die Karte zu verdecken. Nachrichten gehen an alle, ans eigene Team oder an einen einzelnen Spieler; ein Klick auf den Absender antwortet direkt. Bei geschlossener Feldpost zählt ein Abzeichen die ungelesenen Nachrichten.

Ein Sprecher sagt Phasen, Kampfstufen, eroberte Kontinente, ausgeschiedene Spieler und den Sieg an. In der Spielleiste lässt er sich pro Browser ein- und ausschalten, auf Deutsch oder Englisch stellen und leiser drehen.

Daneben schaltet jeder Spieler für sich „Lärm“ (Kampfgeräusche) und „Musik“ (ein leiser Marsch für Pfeife und Trommeln, eigene Komposition) ein und aus und stellt die Lautstärke ein. Lärm, Musketen, Kanonen und Musik entstehen im Browser; Schreie und Jubel sind CC0-Aufnahmen von Freesound (Herkunft in `client/public/audio/sfx/CREDITS.md`, Werkzeug in `scripts/sfx/`).

Armeen in einem Angriffsbefehl verteidigen ihr Startgebiet nicht mehr. Angriffe eines Spielers aus mehreren Gebieten auf dasselbe Ziel kämpfen gemeinsam.

## Spielen auf der LAN-Party

```sh
cp .env.example .env      # Admin-Passwort eintragen
docker compose up -d --build
```

Danach öffnen alle im Browser `http://<server-ip>:8080`. Das Admin-Panel liegt unter `/admin`. Ohne gesetztes Passwort erzeugt der Server beim Start eins und schreibt es ins Log (`docker compose logs`).

Die Startseite listet alle Sessions. Jede Session ist eine eigene Partie mit eigener Lobby und eigener Feldpost, so laufen mehrere Tische gleichzeitig auf einem Server. Wer eine Session anlegt, kann ein Passwort vergeben; dann fragt die Seite es vor dem Betreten ab, auch für Zuschauer. Der Server speichert nur einen Hash davon. Jede Session hat einen Direktlink `/s/<code>`, den die App-Leiste zum Kopieren anbietet. Leere Sessions verschwinden nach 30 Minuten, das Admin-Panel kann Sessions schließen. Im Internet Passwörter nur über HTTPS nutzen.

Im **internen Modus** ist schon die Startseite gesperrt: Wer das Server-Passwort nicht kennt, sieht keine Sessions und kommt auch per Direktlink nicht hinein. Der Admin vergibt das Passwort per `RISILANKO_SERVER_PASSWORD` oder im Admin-Panel; ein neues Passwort meldet alle Geräte ab. Angemeldete Browser bleiben 30 Tage angemeldet (Cookie). Falsche Server-, Session- und Admin-Passwörter werden gebremst.

Wer einen Browser neu lädt, bekommt seinen Platz zurück: der Browser merkt sich je Session ein Token und den Zugang.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `server/` | Autoritativer Spielserver in Go: HTTP, WebSocket (`/ws`), Lobby, Kartenprüfung |
| `client/` | Browser-Client in TypeScript mit Vite, ohne Framework |
| `maps/` | Karten, je Ordner eine `map.json` (Spiellogik) und `map.svg` (Grafik) |

Alle Schriften, Skripte und Grafiken kommen vom Server, es gibt keine Abhängigkeit zu einem CDN.

### Kartenformat

Eine Karte ist ein Ordner mit `map.json` und `map.svg`. Jedes Gebiet in `map.json` verweist mit `svgId` auf ein Element der Grafik:

```json
{
  "id": "erde",
  "name": "Erde",
  "maxPlayers": 10,
  "continents": [{ "id": "europa", "name": "Europa", "bonus": 5 }],
  "territories": [
    { "id": "island", "name": "Island", "continent": "europa", "svgId": "t-island", "labelPos": [894, 94] }
  ],
  "links": [{ "a": "island", "b": "britische-inseln", "type": "sea" }]
}
```

Beim Start prüft der Server jede Karte: Pflichtfelder, eindeutige ids, jede Verbindung gilt beidseitig und kommt nur einmal vor, jeder Kontinent hat Gebiete, jedes Gebiet ist erreichbar, jede `svgId` steht in der Grafik. Fehlerhafte Karten werden mit Begründung im Log und im Admin-Panel gezeigt und nicht geladen.

Die Standardkarte „Erde“ hat 60 Gebiete in 7 Kontinenten. Ihre `map.svg` ist eine Pergamentkarte, die `scripts/map/build_erde.py` aus den gemeinfreien Küsten- und Grenzdaten von [Natural Earth](https://www.naturalearthdata.com) zeichnet. Welche Länder und Provinzen zu welchem Gebiet gehören, steht oben im Skript. Es prüft auch, dass Gebiete mit gemeinsamer Grenze in `map.json` verbunden sind, zeichnet Verbindungen ohne gemeinsame Grenze als gestrichelte Seewege und setzt `labelPos` (Position der Armee-Marke) ins Innere des Gebiets:

```sh
pip install shapely numpy pillow
python3 scripts/map/build_erde.py
```

Für eigene Karten erzeugt `cd server && go run ./cmd/mapsvg ../maps/<id>` eine schematische Platzhaltergrafik aus `map.json` (Kreise statt Flächen), mit der sich eine Karte schon spielen lässt, bevor sie gezeichnet ist.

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

### Umgebungsvariablen des Servers

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `RISILANKO_ADDR` | `:8080` | Adresse und Port |
| `RISILANKO_MAPS_DIR` | `maps` | Kartenordner |
| `RISILANKO_CLIENT_DIR` | `client/dist` | Gebauter Browser-Client |
| `RISILANKO_ADMIN_PASSWORD` | zufällig | Passwort fürs Admin-Panel |
| `RISILANKO_DEV_ORIGINS` | leer | Zusätzlich erlaubte WebSocket-Origins, kommagetrennt |
| `RISILANKO_PLAN_SECONDS` | `60` | Planungszeit pro Runde |
| `RISILANKO_PLACE_SECONDS` | `60` | Zeit zum Verteilen der Startarmeen |
| `RISILANKO_DICE_SECONDS` | `8` | Wartezeit auf den Würfeln-Knopf, danach wird automatisch gewürfelt; `0` = kein Auto-Würfeln |
| `RISILANKO_SMALL_BATTLE` | `0` | Kämpfe, in denen beide Seiten weniger Armeen haben, laufen ohne Knopf; `0` = aus |
| `RISILANKO_MAX_SESSIONS` | `20` | Höchstzahl gleichzeitiger Sessions (Partien) |
| `RISILANKO_SESSION_IDLE` | `30` | Minuten, nach denen eine leere Session verschwindet |
| `RISILANKO_SERVER_PASSWORD` | leer | Interner Modus: Startseite und Sessions nur mit diesem Passwort; leer = offen. Im Admin-Panel änderbar (gilt bis zum Neustart) |

Planungszeit, Aufstellungszeit, Würfel-Wartezeit und die Grenze für kleine Kämpfe lassen sich zusätzlich im Admin-Panel unter „Regelwerte“ ändern. Diese Änderungen gelten bis zum Neustart des Servers.

## Sprecher

Die Ansagetexte stehen in `client/src/narrator-lines.json`: pro Sprache und Moment mehrere Varianten. `text` ist der angezeigte Text, `speak` (optional) der gesprochene, falls der Anzeigetext Spielernamen enthält. Die Audiodateien liegen fertig in `client/public/audio/narrator/` und werden mit eingecheckt, damit der Docker-Build keine Sprachsynthese braucht. Nach einer Textänderung neu erzeugen.

Einmalig einrichten (Python 3.11 und ffmpeg nötig; beim ersten Lauf werden die Modelle von Hugging Face geladen, danach läuft alles offline):

```sh
sudo apt install ffmpeg
python3.11 -m venv .venv-narrator
.venv-narrator/bin/pip install -r scripts/narrator/requirements.txt
.venv-narrator/bin/python scripts/narrator/generate.py            # alle Ansagen
.venv-narrator/bin/python scripts/narrator/generate.py --lang en  # nur Englisch
```

Stimmen:

- **Deutsch:** [Piper](https://github.com/OHF-Voice/piper1-gpl) mit der Stimme `de_DE-karlsson-low` (trainiert auf dem gemeinfreien M-AILABS-Hörbuchdatensatz). Schnell, läuft auf jedem Rechner.
- **Englisch:** [Chatterbox Multilingual](https://github.com/resemble-ai/chatterbox) (MIT-Lizenz). Als Klangvorlage dient `scripts/narrator/ref-onyx.flac`, selbst eine Synthesestimme (Kokoro, Stimme `am_onyx`, Apache 2.0). Chatterbox würfelt etwas, deshalb erzeugt der Generator jede englische Ansage bis zu dreimal und behält per Spracherkennung (faster-whisper) den saubersten Take. Ohne Grafikkarte dauert das etwa 10 bis 30 Sekunden pro Ansage. Chatterbox legt ein unhörbares Wasserzeichen in die Aufnahmen.

Beide sind generische, frei lizenzierte Synthesestimmen und ahmen weder bekannte Sprecher noch das Originalspiel nach.

## Eigenständigkeit

RisiLANko ist ein eigenständiges Spiel. Namen, Karte, Gebietsaufteilung, Grafiken und Töne sind eigene Entwürfe; aus anderen Spielen wird nichts übernommen.
