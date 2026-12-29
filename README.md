<p align="center">
  <img src="docs/banner-en.jpg" alt="RisiLANko – Lazarus sterb! Edition – Everybody needs a Rambo!" width="100%">
</p>

<p align="center">
  <i>Lazarus sterb! Edition</i><br><br>
  <b>Turn-based conquest game for LAN parties.</b><br>
  Everyone plays in the browser, one server in a Docker container runs the match.<br>
  Linux and Windows side by side, up to 10 generals per table, fully offline on your LAN.
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#your-first-match">First match</a> ·
  <a href="#rules">Rules</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#development">Development</a>
</p>

<p align="center">
  <a href="https://adriannoss.github.io/RisiLANko/">Project website</a> · <b>English</b> · <a href="README.de.md">Deutsch</a>
</p>

<p align="center">
  <img src="docs/screenshots/en/planung.jpg" alt="Planning phase on the parchment map Earth" width="90%">
</p>

## What RisiLANko does

- **Simultaneous turns instead of waiting:** Everyone plans at the same time and in secret, then the server resolves the round in four battle stages. Nobody sits around for half an hour.
- **Up to 10 generals** per match, any number of matches at once on one server
- **Four parchment maps:** "Earth" with 60 territories on 7 continents, plus as a bonus "Germany" with 64 territories in 9 regions, "Saarland" with 50 municipalities in 6 districts and "Mainzweiler and Surroundings" with 38 villages in 7 regions, each with region bonuses, its own secret missions, zoom and pan
- **Battle view for everyone:** a small 3D diorama with wooden figures, colour dice, a roll button and retreat
- **Game variants:** world domination, round limit with points, secret missions, teams, fog of war
- **AI opponents in three levels:** "Stroll", "Challenging" and "Rampage" fill empty seats, enabled in the admin panel
- **Match summary:** ranking and charts of territories, armies, reinforcements, losses and conquests for everyone
- **Save and continue matches:** The host pauses a long match and it continues the next night, even after a server restart
- **Tonight's leaderboard:** wins, conquests and titles like "Rambo of the night" across all matches, kept across restarts
- **Projector mode:** a spectator screen for the beamer with a big map, battles, announcements and a live ranking, without giving away any secrets
- **Hall of fame:** wins, Rambo titles and favourite maps across all nights
- **Field post:** chat to everyone, to your team or privately, as a slide-in panel
- **Alliances:** a ceasefire between two generals for a few rounds, public or secret; whoever breaks it is branded a pact breaker for all to see
- **Narrator and sound:** announcements by an English narrator (text also in German), battle noise and march music or your own music uploaded in the admin panel, all of it can be switched off
- **Sessions with passwords** and an **internal mode** in which only invited players can see the server
- **Admin panel** for sessions, presets, game variants, rules, dice table, maps (with upload and map editor) and music; everything survives restarts
- **German and English:** the interface follows the browser language and can be switched in the settings dialog
- **One container, no cloud:** fonts, graphics and sounds come from your own server

## Installation

### With Docker (recommended)

You need a computer on your LAN with Docker and Docker Compose, for example a Linux server, a NAS or a Windows PC with Docker Desktop. The players only need a current browser.

Every release comes as a ready-made image for `linux/amd64` and `linux/arm64` (for example a Raspberry Pi or an ARM NAS): `ghcr.io/adriannoss/risilanko`. You only need two files, no source code:

```sh
mkdir risilanko && cd risilanko
curl -fsSLO https://raw.githubusercontent.com/AdrianNoss/RisiLANko/main/docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/AdrianNoss/RisiLANko/main/.env.example -o .env
# set the admin password and any values you want in .env
docker compose up -d
```

On Windows, type `curl.exe` instead of `curl` in PowerShell.

Then everyone opens `http://<server-ip>:8080` in the browser. The "Admin panel" button at the top right opens the admin panel, or go straight to `http://<server-ip>:8080/admin`. The info button in the game shows the running version.

- **Admin password:** set in `.env` as `RISILANKO_ADMIN_PASSWORD`. Without it, the server generates one at startup and writes it to the log: `docker compose logs risilanko`.
- **Different port:** change `RISILANKO_PORT` in `.env`.
- **Firewall:** open the port (default 8080, TCP) on the server, on Linux for example `sudo ufw allow 8080/tcp`, on Windows with an inbound rule in Windows Firewall.
- **Fixed version:** without anything set, `latest` is used. To stay on one version, set for example `RISILANKO_IMAGE_TAG=0.2.0` in `.env` (`0.2` follows the bug-fix releases of 0.2). All versions are listed under [Releases](https://github.com/AdrianNoss/RisiLANko/releases); what changed is in the [changelog](CHANGELOG.md).
- **Update:** `docker compose pull && docker compose up -d`. Rankings, admin settings, uploaded maps and music are kept in volumes.
- **Stop:** `docker compose down`

Just trying it out? `docker run -d -p 8080:8080 -e RISILANKO_ADMIN_PASSWORD=secret ghcr.io/adriannoss/risilanko` is enough, but without volumes nothing survives a restart.

You can mount your own maps without rebuilding the image: see the commented-out `volumes` in `docker-compose.yml`.

#### Building the image yourself

From a clone of the repository, `docker compose up -d --build` builds the image from the source code instead of downloading it. Update with `git pull && docker compose up -d --build`.

### Without Docker

With Go 1.26 and Node.js 22 you can also build RisiLANko directly, on Linux as well as on Windows:

```sh
cd client && npm ci && npm run build && cd ..
cd server && go build -o risilanko ./cmd/risilanko && cd ..
RISILANKO_MAPS_DIR=maps RISILANKO_CLIENT_DIR=client/dist RISILANKO_ADMIN_PASSWORD=secret ./server/risilanko
```

On Windows (PowerShell), set the variables first with `$env:RISILANKO_ADMIN_PASSWORD="secret"` and so on, and use `go build -o risilanko.exe ./cmd/risilanko`.

## Your first match

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/startseite.jpg" alt="Home page with sessions"></td>
    <td width="50%"><img src="docs/screenshots/en/lobby.jpg" alt="Lobby with seats, colours and game variant"></td>
  </tr>
  <tr>
    <td><b>Home page:</b> open sessions, a lock means password protection. Create a new one on the right.</td>
    <td><b>Lobby:</b> take a seat, pick a colour, click "Ready". The host picks map and variant and starts.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/kampf.jpg" alt="Battle view with wooden figures"></td>
    <td><img src="docs/screenshots/en/feldpost.jpg" alt="Field post as a slide-in panel"></td>
  </tr>
  <tr>
    <td><b>Battle:</b> everyone watches every battle. Attacker and defender roll with the button or the space bar.</td>
    <td><b>Field post:</b> messages to everyone, to your team or privately. The C key opens and closes it.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/verstaerkung.jpg" alt="Reinforcement phase with new armies and cards"></td>
    <td><img src="docs/screenshots/en/bestaetigen.jpg" alt="New armies flash, everyone confirms"></td>
  </tr>
  <tr>
    <td><b>Reinforcement:</b> every round starts with its own phase for new armies and trading in cards.</td>
    <td><b>Review the situation:</b> afterwards all new armies flash on the map, and the game only continues once everyone has confirmed.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/angriffe.jpg" alt="All planned attacks as arrows on the map, everyone confirms"></td>
    <td><img src="docs/screenshots/en/kampfansage.jpg" alt="Battle announcement, both opponents accept the fight"></td>
  </tr>
  <tr>
    <td><b>Attacks at a glance:</b> before the battle phase everyone sees all planned attacks and the panels fold away. The battles start once everyone has confirmed.</td>
    <td><b>Battle announcement:</b> the territories involved flash and the narrator names the type of attack. The battle view only opens when both opponents are ready. At the end the winner clicks OK.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/en/bewegung.jpg" alt="Movement phase: moving troops after the battles"></td>
    <td><img src="docs/screenshots/en/nachschub.jpg" alt="Reinforcement overview at the start of a round with every general's territories and reinforcements"></td>
  </tr>
  <tr>
    <td><b>Movement phase:</b> after all battles, everyone moves troops once across their own connected territories. Then the round ends.</td>
    <td><b>Reinforcement overview:</b> at the start of every round everyone sees how many territories each general holds and how many reinforcements that brings. Everyone closes it for themselves (or Esc).</td>
  </tr>
</table>

1. One player creates a session on the home page, with a password if they like. The app bar at the top shows the direct link `/s/<code>`; a click copies it.
2. Everyone else clicks the session in the list or opens the link, enters a name and takes a seat.
3. When everyone is ready, the host starts. Anyone who reloads the browser or briefly loses the connection lands back on their seat automatically (the browser keeps a token per session for that). Anyone returning without that token, for example from another device or a private window, first sees the match as a spectator and picks their own disconnected general with "Reclaim seat"; in the lobby the same name is enough. As long as a player is connected, nobody can take over their seat. If someone has left and blocks the start, the host removes them in the lobby with ✕ next to their name; the seat is free again, and they can still rejoin.

   <p align="center"><img src="docs/screenshots/en/wiedereinstieg.jpg" alt="A spectator reclaims the seat of a disconnected general" width="80%"></p>

4. A long match doesn't have to end on the same night. The server saves every match at the start of each phase and with every submitted order in its data folder (`spielstaende/`). The host pauses it with ⏸ next to the clock; everyone lands in the lobby, where the match is listed under "Saved games" with map, round, phase and generals. "Continue" picks it up in this or a new session, even after a server restart or after the session was closed in the meantime. Anyone in the lobby with the same name is back on their seat right away, the others reclaim their seat with their name as above; AI opponents take their seats by themselves. The current phase starts over with full time, orders from it are submitted again. If battles were running, the match continues with the planning of that round. A decided match deletes its saved game; the host can also delete old ones.

   <p align="center"><img src="docs/screenshots/en/spielstaende.jpg" alt="Lobby after pausing, with the list of saved games" width="80%"></p>

During the match the whole screen belongs to the map. In the strip above the map, the generals sit on the left and the orders on the right as fixed bars next to the round display; they don't cover any territories and don't need to be opened. During planning each general shows whether they are still planning (…) or ready (✓), and the bar counts how many are ready; territories, armies, reinforcements and cards are in the tooltip. With many players at the table the bar first shortens the names and, with up to 10 generals, shows only the crests with initials and a dot for readiness. On narrow screens (below 1400 px) the round display gets its own line above. The order bar shows what to do next, how many orders are planned (a click opens the list below) and the button to submit; the army picker for an attack appears just below it. At the bottom, next to the reinforcement cards (K key), are the round report (R key) and alliances (B key), both folded by default. The field post (C key) slides in from the right.

## Rules

1. Create or join a session on the home page. In the lobby everyone takes a seat and clicks "Ready". The host (whoever joined first) starts.
2. Territories are dealt at random. Everyone places their starting armies at the same time (click an own territory, Shift-click places all remaining armies, Ctrl-click five, right-click takes one back, Shift-right-click all of them). You have 3 minutes. Then all placed armies flash on the map, and the first round starts only when everyone has clicked "Continue".
3. Every round starts with an overview of all generals: territories held, continent bonus and the resulting reinforcements; everyone closes it for themselves. Then comes reinforcement: everyone places their new armies and trades in cards at the same time. At most 5 new armies may go on one territory; if your territories are not enough for that, the limit rises accordingly (about 7 per territory with 13 armies and 2 territories). Armies you don't place land on random own territories, also within that limit. Then the new armies flash for everyone, everyone confirms, and the orders phase begins: everyone plans attacks and surges at the same time and in secret. You give orders with a click sequence: first your own territory you attack from, then the target, then confirm the number of armies. Clicking a territory you are already attacking again shows the planned attack: you can change its armies there, and 0 cancels it. From that territory you can also plan a surge (click the target, pick armies; one army stays behind after the conquest). Every phase ends when everyone has submitted or time runs out (3 minutes each by default).
4. The server resolves the round: march out, border clashes, spoils of war, mass invasions, standard attacks, surges, final battles. Each battle opens the battle view for everyone: a small 3D diorama with wooden figures (foot soldier 1, rider 10, cannon 20), volleys, smoke, falling casualties, battle noise, screams and cheers. The dice are colour dice: every attacking army throws its own 12-sided die (a dodecahedron with pips 1 to 6, with different frequencies per colour; it tumbles in 3D around all axes and comes to rest with the rolled face straight to the front and the number upright) against the defender's one die, even when a player attacks from several territories (each starting territory is a separate army); ties go to the attacker. The bigger the army, the stronger the colour (white, yellow, orange, red, black). Whoever loses a comparison loses as many armies on that front as the weakest die of the throw shows; if the defender beats everyone, every attacking army loses (white 1 to black 5); when an army shrinks below a threshold it rolls the weaker colour from the next throw on. If several players attack the same territory, they fight the defender together, each army with its own die; if the territory falls, the surviving attackers roll among themselves for the spoils of war. The table can be changed in the admin panel. Attacker and defender press "Roll" (or the space bar) for every throw; the dice roll when both are ready. Anyone who doesn't press in time or is disconnected rolls automatically (after 8 seconds by default). Anyone who hasn't rolled for 10 seconds gets a big flashing "ROLL NOW!"; if auto-roll is set shorter, it flashes 3 seconds before. The attacker can choose "Fight it out" (can be switched off in the admin panel) or "Retreat" at any time; on retreat the remaining armies return to their starting territory.

   The resolution pauses between steps so that everyone can keep up: first everyone sees all planned attacks as arrows on the map, and the battles only start once everyone has confirmed. Then the narrator announces the battle stage, short pause. Before each battle the attacking and target territories flash, the narrator names the type of attack ("Standard attack!", "Border clash!", "Mass invasion!", "Spoils of war!", "Surge attack!"), and the battle view opens only after both opponents have clicked "To battle". In a mass invasion every attacking front stands in its colour with a name tag in a circle around the defender. After each throw a large arrow in the winner's colour flies to the loser, and the soldier only falls on impact; several fronts fire one after another. Announcements such as "Europe has fallen!" come only after the battle window has closed. For each of these overviews the panels (cards, report) fold away so that everyone sees the whole map; a click or the key opens them again. The dice spin for a good second before each result. Once a battle is decided, the window stays open until the winner clicks "OK". Disconnected players hold nothing up; after 60 seconds at most the game moves on by itself (`RISILANKO_CONFIRM_SECONDS`, can be changed in the admin panel).
5. Whoever conquered a territory draws a reinforcement card (see below). Whoever holds all territories wins.
6. After all battles comes the movement phase (3 minutes by default): everyone may move troops once from an own territory to an own territory connected through a chain of own territories. At least one army stays behind. Then the moved troops flash, everyone confirms, and the round is over.

<p align="center"><img src="docs/screenshots/en/roll-jetzt.jpg" alt="&quot;ROLL NOW!&quot; flashes for the player who hasn't rolled" width="80%"></p>

The rules live in `server/internal/game`. Resolution in short:

| Stage | When | What happens |
| --- | --- | --- |
| Border clash | two players attack each other across the same border | both attacking armies throw one colour die each, on a tie both lose; the winner moves on in a later stage against the defenders left behind |
| Spoils of war | several players attack the same territory | all attackers fight the defender together, each army with its own die; if the territory falls, the survivors roll for the spoils |
| Mass invasion | one player attacks the same target from several territories | all starting territories fight together, each with its own die |
| Attack | one attacker from one territory against one territory | colour die against colour die, ties go to the attacker; fought to the end or until retreat |
| Surge | follow-up attack from a territory you want to conquer this round | only runs after a successful conquest, with at most the armies that arrived there; hidden from others until then |
| Final battle | a territory is the target of a surge and also of an attack or mass invasion | both battles only run at the very end of the round, the attack first, then the surge |

Zoom the map with the mouse wheel or the buttons at the bottom right, and pan it by dragging with the mouse button held down.

Armies in an attack order no longer defend their starting territory. Attacks by one player from several territories on the same target fight together.

If team mates attack the same territory together and win, it is occupied by whoever entered the battle with the most armies (on a tie, whoever has more survivors). The survivors of the others return to their starting territories. If a starting territory has been lost in the meantime, they go to another starting territory of that attack; if none is left, they stay with the team mate in the conquered territory. Only different teams roll for the spoils, and they do so until just one of them has armies left.

### Reinforcement cards

The cards have their own tab "Cards" (K key) at the bottom centre. Each card shows a territory and a unit: soldier, rider or cannon. There are also two jokers that show all three units. Whoever conquers at least one territory in a round draws a card at the end of the round. To trade in, click three cards and choose "Trade in set". You can trade at any time: during reinforcement the armies are available right away, in any other phase they are credited at the next reinforcement (the cards tab shows them as "Already traded").

| Set | Armies |
| --- | --- |
| 3 soldiers | 4 |
| 3 riders | 6 |
| 3 cannons | 8 |
| one soldier, one rider and one cannon | 10 |

A joker stands in for any unit; the best possible set counts. For every traded card that shows one of your territories, you get 2 extra armies to place freely; the card then carries a green "+2". The trade button includes this bonus. Whoever starts a round with 5 or more cards automatically trades in the best set. Whoever eliminates an opponent takes over their cards. The panel header shows how many cards you have and whether a set is possible. As long as a set can be traded, the collapsed tab flashes and shows a ⇄ symbol so nobody misses it.

<p align="center"><img src="docs/screenshots/en/karten.jpg" alt="Cards tab with soldier, rider, cannon and joker" width="90%"></p>

<p align="center"><img src="docs/screenshots/en/karten-hinweis.jpg" alt="Collapsed cards tab flashing with the ⇄ symbol because a set can be traded" width="50%"></p>

### Game variants

The host picks the victory condition in the lobby and whether to play in teams. The admin panel decides which variants are available.

| Variant | Victory |
| --- | --- |
| World domination | whoever holds all territories (also applies in the other variants) |
| Round limit (3 to 50 rounds) | highest score after the last round: 1 point per territory, held continents count their bonus twice; armies break ties |
| Secret mission | whoever completes their secret goal first (hold territories, hold strong territories, rule two continents, defeat an opponent or complete a map mission such as "The Hanseatic League"); if several complete it in the same round, the one with more territories wins. If the target opponent is eliminated by someone else, there is a replacement goal. Goal sizes depend on the number of players. |
| Teams (in addition, up to 5 teams) | teams win together, don't attack each other and may move armies into team territory. If a team holds a continent together, the continent bonus for reinforcements is split by territories held: rounded down first, the remaining armies go to the largest remainders (ties go to whoever holds fewer territories); with a round limit the team scores are added up. Cannot be combined with secret missions. |

**Fog of war** (in addition, combines with every variant): everyone sees the armies only in their own territories and the neighbouring ones, in a team game also those of the team mates. Who owns a territory stays visible for everyone; hidden territories appear paler with a "?" instead of the army count, and the general bar shows "? A" for opponents. Battles are still shown to everyone, afterwards the fog closes again. The server only sends each player what they may see, so nobody can peek in the browser. Spectators and the beamer screen see no armies (so nobody can look it up on the big screen); when the match is over the fog lifts. AI opponents respect the fog as well.

<p align="center"><img src="docs/screenshots/en/nebel.jpg" alt="Fog of war: far territories are pale and show a question mark instead of their armies" width="90%"></p>

### Bonus maps: Germany, Saarland and Mainzweiler

Besides "Earth", the host can pick three more maps in the lobby. **Germany** splits the 16 states into 64 territories made of whole districts (Schleswig, Ruhr, Allgäu, …) and 9 regions with a bonus. **Saarland** is played on 50 territories, one per municipality (Ensdorf and Bous as well as Quierschied and Friedrichsthal are merged); its 6 districts are the regions. **Mainzweiler and Surroundings** zooms right in: 38 villages around Mainzweiler near Ottweiler, from Bliesen to Neunkirchen and from Eppelborn to Lautenbach, each with a dot at its village centre, in 7 regions such as Ill Valley, Mining Country or St. Wendel Country.

Each of the three maps brings 9 secret missions of its own: hold all named territories at the same time, e.g. "The Hanseatic League", "Along the Elbe" or "The wine regions" in Germany, "Along the Saar", "Coal and steel" or "The Saargau" in Saarland, "Around Mainzweiler", "Along the Ill" or "The Oster Valley" around Mainzweiler. Map missions come up twice as often as the other kinds and can be switched off in the admin panel. When you open your mission, the territories it asks for are outlined in gold on the map.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/karte-deutschland.jpg" alt="Germany map with an open map mission"></td>
    <td width="50%"><img src="docs/screenshots/en/karte-saarland.jpg" alt="Saarland map with an open map mission"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/karte-mainzweiler.jpg" alt="Mainzweiler and Surroundings map with an open map mission"></td>
    <td width="50%"></td>
  </tr>
</table>

### AI opponents

If players are missing, the host puts AI generals on free seats. First the admin panel has to allow them (switch "AI opponents" under "Variants", off by default). Then every free seat offers "+ AI" with three levels:

| Level | How it plays |
| --- | --- |
| Stroll | places reinforcements randomly on borders, attacks at most once per round and only with double superiority, sits out some rounds entirely and never moves troops |
| Challenging | builds fronts, takes continents, leaves defenders on threatened borders, trades in cards early and pulls armies forward from the hinterland |
| Rampage | concentrates reinforcements, attacks wherever it pays off, also jointly from several territories, uses surges, breaks up other players' continents and hunts weak generals |

AI opponents only see what everyone sees, plus their own cards. They submit their orders immediately, roll automatically and never hold up a confirmation. "Stroll" always accepts a ceasefire, "Challenging" only if the one offering is not the strongest, "Rampage" never; no AI breaks a pact it has made, and every AI agrees to end one by mutual consent. Level and team can be changed in the lobby, the ✕ clears the seat. At least one human has to play; one human against one or more AIs is enough. The host doesn't need to press "Ready" for that, "Start game" is enough. AI opponents don't appear in the tonight's leaderboard.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/ki-lobby.jpg" alt="Lobby with three AI opponents at the levels Rampage, Challenging and Stroll"></td>
    <td width="50%"><img src="docs/screenshots/en/ki-partie.jpg" alt="Planning phase against three AI opponents"></td>
  </tr>
</table>

### Alliances and ceasefire

Two generals can agree on a ceasefire. In the "Alliances" panel (B key, at the bottom next to the report) you pick an opponent and a duration of 1 to 10 rounds (3 by default) and click "Offer pact". The other player sees the offer in the same panel and as a notice in the round display and can accept or decline; you can withdraw your own offer. If two players offer each other a pact, it takes effect at once with the shorter duration. Only the two parties see offers; everyone sees agreed pacts: in the panel with their duration, and in the general bar as a chain link next to your partner.

A pact agreed during placement or reinforcement applies from that round, otherwise from the next. That way nobody can accept while the other has already planned an attack on them. Nothing is locked during a pact: whoever attacks their partner anyway (also with a surge) breaks the pact. The breach is revealed to everyone when the armies march out, for a hidden surge only when it starts: the bar "The attacks are set" names it, the narrator shouts "Treachery!", the report records it, and the pact breaker carries a broken chain link in the general bar for the rest of the match. All breaches are listed in the panel under "Broken pacts". Anyone planning an attack on a pact partner sees the targets with a red dashed outline and gets a warning. If both partners attack each other, both are pact breakers. In team matches pacts are only possible between different teams.

A pact can also be **ended by mutual consent**, which does not count as a breach. Next to your own pact, "End" proposes this to your partner. They see the proposal in the panel and as a notice in the round display; the pact only ends if they agree. If they decline, or you withdraw the proposal, the pact carries on. During placement and reinforcement it ends at once, from planning onwards only after the current round, so that an attack already planned isn't allowed after the fact. Only the two partners see the proposal.

In the admin panel alliances can be set to **secret** (Variants, "Secret pacts", applies from the next match). Then only the two partners see a pact: in the panel and as a chain link in the general bar. Everyone else notices nothing until one of them breaks the pact; the treachery is revealed just like with public alliances. At the end of the match all pacts are disclosed.

<p align="center"><img src="docs/screenshots/en/admin-varianten.jpg" alt="Admin panel, variants with the switch Secret pacts" width="80%"></p>

<p align="center"><img src="docs/screenshots/en/buendnisse.jpg" alt="Alliances panel with an offer, an active pact and the proposal to end it" width="90%"></p>

### Victory celebration

Once the winner is certain, confetti in the winners' colours and gold rains down the screen after the last battle. In the middle of the map a banner shows the name of the winner (or team) and the reason for the victory: the whole map conquered ("Has conquered Saarland."), ahead on points after the round limit, or the secret mission completed, including the mission text. A short fanfare of brass and timpani plays, made with Web Audio in the browser; it plays when battle noise or music is on, and the music gets quieter meanwhile. Then the victory music from the admin panel follows. A click closes the banner; after about seven seconds the summary opens. Anyone who has "reduce motion" set in their system gets the banner without confetti and animation.

<p align="center"><img src="docs/screenshots/en/siegesfeier.jpg" alt="Victory banner with confetti raining over the map" width="90%"></p>

### Summary

When the match is decided, the summary of the whole match opens for everyone, spectators included. At the top is the ranking with territories and armies at the end, the peak, destroyed and lost armies and conquered and lost territories. Below, lines show territories, armies and reinforcements round by round; hovering shows all generals' values for that round, and a click on a name highlights their lines. Bars compare destroyed and lost armies and conquered territories. "Show summary" in the victory window opens it again.

<p align="center"><img src="docs/screenshots/en/auswertung.jpg" alt="Summary after the match with ranking and charts" width="90%"></p>

**Rambos:** a Rambo is a single army that defeats at least five opponents before it falls. Counting starts the moment one side is down to one army: as a defender across several attacks and rounds, as long as nobody joins; as a lone attacker also beyond the conquest, if it then holds the territory alone. In joint attacks by several generals only the defender counts. The summary lists the match's Rambos with territory and round; the best one is the "Rambo of the game".

<p align="center"><img src="docs/screenshots/en/rambos.jpg" alt="Rambos of the match in the summary" width="80%"></p>

### Tonight's leaderboard

Every decided match from all sessions goes into the tonight's leaderboard: matches, wins, conquered territories, destroyed and lost armies, eliminated generals and Rambos. Generals are recognised by name (case doesn't matter), so it's best to keep the same name all night. Aborted matches don't count. There are titles too: **Rambo of the night** (the army that defeated the most opponents on its own), **General of the night** (most wins), **Conqueror of the night**, **Executioner of the night** (most eliminated generals) and **Hard luck of the night** (most lost armies). Ties share a title.

The leaderboard is on the home page and opens after each match via "Tonight's leaderboard" in the summary; that match's players are highlighted. It lives in the server's data folder (`RISILANKO_DATA_DIR`, in the container the volume `data` at `/app/data`) and survives restarts. In the admin panel "New night: clear leaderboard" starts over.

<p align="center"><img src="docs/screenshots/en/rangliste.jpg" alt="Tonight's leaderboard with titles such as Rambo of the night" width="90%"></p>

### Hall of fame

Next to "Tonight" the leaderboard has a **Hall of fame** tab. It counts every decided match just like tonight's leaderboard, but "New night" doesn't clear it: nights, matches, wins and win rate, Rambos and the best Rambo, how often someone was **General of the night** and **Rambo of the night**, and their **favourite map** (the map with the most matches). Titles of the current night already count; they are credited for good when a new night starts in the admin panel. At the top there are honours: **Record winner**, **Eternal Rambo** (most "Rambo of the night" titles), **Best Rambo of all time**, **Regular** (most nights) and the group's **favourite map**.

The list is stored as `bestenliste.json` in the data folder next to the leaderboard. The first start with this version takes over a night already in progress. In the admin panel "Delete hall of fame" removes it after asking.

<p align="center"><img src="docs/screenshots/en/bestenliste.jpg" alt="Hall of fame with record winner, eternal Rambo and favourite map" width="90%"></p>

### Projector mode

For the beamer or a big TV in the room: "Projector" in the app bar next to the session link opens the session in a new window as a spectator screen (address `/s/<code>?beamer`). One click on "Start full screen with sound" switches to full screen and allows the narrator and battle noise (browsers only play sound after a click); F toggles full screen.

Before the match the projector shows the link to join, the generals who have taken a seat and the map. During the match the map fills the screen. On the right is a large live ranking: rank, territories and armies (and points with a round limit), the change in territories since the start of the round, held continents, public pacts and, while orders are being planned, who is ready. Whoever moves up or down slides to their new place. Every battle opens the battle view, the narrator announces phases and battles, the reinforcement overview closes by itself after 15 seconds, and at the end come the victory celebration and the summary.

The projector shows only what everyone sees: no cards, no planned attacks or surges before they strike, no secret pacts and no missions. It never takes a seat, even if a general's browser is used for it, and it cannot send anything. It does not appear among the spectators.

<p align="center"><img src="docs/screenshots/en/beamer.jpg" alt="Projector view during planning: big map without the planned attacks, live ranking on the right" width="90%"></p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/en/beamer-lobby.jpg" alt="Projector before the match with the link to join, seats and map"></td>
    <td width="50%"><img src="docs/screenshots/en/beamer-kampf.jpg" alt="Projector during a battle with the battle view and live ranking"></td>
  </tr>
</table>

### Field post, narrator and sound

The field post (chat) slides out with a click on the tab at the right edge or with the C key, without covering the map. Messages go to everyone, to your own team or to a single player; a click on the sender replies directly. While the field post is closed, a badge counts unread messages.

A narrator announces phases, battle stages, conquered continents, eliminated players and the victory.

On top of that there is battle noise (clashing swords, occasional muskets and now and then a cannon, no constant hiss) and music (a quiet march for fife and drums, an original composition). All sound settings are in the settings dialog behind the gear at the top right: a master "Sound" switch with master volume, plus narrator, battle noise and music, each with its own switch and volume. The settings apply per browser and are saved.

<p align="center"><img src="docs/screenshots/en/einstellungen.jpg" alt="Settings dialog for sound, narrator, battle noise and music" width="70%"></p>

Keys **M** (sound on/off) and **+ / −** (master volume) work everywhere, even with the dialog closed.

Right next to it, the info button (ⓘ) shows the version, the author and a link to the project page on GitHub. The version number comes from `client/package.json`.

<p align="center"><img src="docs/screenshots/en/info.jpg" alt="Info dialog with version, author and link to GitHub" width="70%"></p>

**Your own music:** in the admin panel under "Music" the admin uploads their own tracks (MP3, OGG, Opus, M4A, AAC, FLAC, WAV or WebM, up to 100 MB per file, by file picker or drag and drop). There they can be played, renamed and deleted. One track can be chosen as **victory music**: it plays once at the end of the match as soon as the winner is certain, and not in the normal playlist. During the match each browser plays the tracks in random order, optionally alternating with the built-in march; the settings dialog shows what is playing and a button skips to the next track. The files live in the server's music folder (`RISILANKO_MUSIC_DIR`, in the container the volume `music` at `/app/music`) and survive restarts and updates. Files you put into the folder by hand are picked up at the next start.

<p align="center"><img src="docs/screenshots/en/admin-musik.jpg" alt="Admin panel with uploaded music tracks" width="80%"></p>

### Keyboard shortcuts

The settings dialog also lists all keyboard shortcuts; the **?** key (or F1) opens it right there.

| Key | Action |
|---|---|
| Shift-click | Reinforce: place all remaining armies on the territory |
| Ctrl-click | Reinforce: place five armies |
| Right-click / Shift-right-click | Reinforce: take one / all armies back |
| Shift-click on the target | Attack, surge or move with all available armies, without the amount dialog |
| Enter | Submit orders (in the amount dialog: confirm the number, which is already selected for typing) |
| Esc | Clear selection, close the amount dialog or the supply overview |
| Space | Roll dice or continue |
| K / R / B | Cards, report, alliances |
| C | Field post |
| M | Sound on or off |
| + / − | Master volume up or down by 10 % |
| ? | Shortcut overview |

<p align="center"><img src="docs/screenshots/en/tastenkuerzel.jpg" alt="Keyboard shortcuts in the settings dialog" width="70%"></p>

### Language

The interface is available in German and English, including territory and continent names on the map, server messages and secret missions. On the first visit the browser language decides: German for German browsers, English otherwise. It can be switched in the settings dialog under "Language"; the choice applies per browser. Players with different languages can sit at the same table. The narrator always speaks English; his on-screen text follows the interface.

<p align="center"><img src="docs/screenshots/en/englisch.jpg" alt="Planning phase with the German interface" width="90%"></p>

Battle noise, muskets, cannons and music are generated in the browser; screams and cheers are CC0 recordings from Freesound (sources in `client/public/audio/sfx/CREDITS.md`, tooling in `scripts/sfx/`).

## Sessions and access

- **Sessions:** each session is a separate match with its own lobby and field post, so several tables can play at once. When nobody is left in the lobby, the server closes the session after one minute. While a match is running it waits 30 minutes so that disconnected players can rejoin. The admin panel can close sessions and end matches.
- **Session password:** whoever creates a session can set a password. The page asks for it before entering, spectators included. The server only stores a hash.
- **Internal mode:** with a server password (`RISILANKO_SERVER_PASSWORD` or in the admin panel) even the home page is locked. Anyone who doesn't know it sees no sessions and can't get in through a direct link either. Signed-in browsers stay signed in for 30 days; a new password signs out all devices.
- **Admin panel:** protected with `RISILANKO_ADMIN_PASSWORD`. Wrong server, session and admin passwords are throttled.
- **Internet:** RisiLANko is built for the LAN. If you put it on the internet, put a reverse proxy with HTTPS in front of it, otherwise passwords travel in plain text.

## Admin panel

At `/admin` the admin sets up everything for the night. The menu on the left has four groups, the right side always shows one page. The top of each page says when changes apply; "?" next to a field explains more. Changed values only take effect with the save bar at the bottom, and leaving a page warns about unsaved changes. Maps and music apply right away. On phones the menu folds up. Everything saved goes into `einstellungen.json` in the data folder (`RISILANKO_DATA_DIR`) and survives restarts.

- **Sessions, Leaderboard, Hall of fame:** end games, close sessions, start a new night, delete the hall of fame. The sessions update by themselves.
- **Presets:** built in are "Standard", "Quick game" (90 s per phase, auto-roll after 5 s, small battles under 5 armies without a button, round limit 8) and "Long evening" (300 s per phase, no limit for confirmations, round limit 20). You can save the current state as your own preset, then load, overwrite, rename or delete it. Before loading, the panel shows which values change. If a value later differs from the active preset, it is marked and can be reset on its own.
- **Variants:** round limit, secret missions, teams, fog of war, AI opponents and alliances on or off, alliances public or secret; range and default of the round limit.
- **Missions:** which mission types are dealt (including the map missions of Germany, Saarland and Mainzweiler) and how big the goals are.
- **Rules:** armies per card set, territory bonus, forced trade-in, minimum reinforcements, reinforcement limit, surges per round and starting armies per number of players. Applies from the next match.
- **Times:** phase times, auto-roll, small battles, confirmations, fight it out; under "Display and pauses" replay, flash time and pause after battle announcements.
- **Dice:** sides per pip, army thresholds and losses per colour.
- **Maps:** enable or lock maps, choose the default map for new sessions and upload new maps as a ZIP with `map.json` and `map.svg` (10 MB at most). The server checks the map and rejects graphics with scripts. Uploaded maps live in `data/maps/` and can be deleted again; built-in ones can only be locked. New maps can also be made in the map editor (see below).
- **Music:** upload your own tracks and pick the victory music (see above).
- **Access:** password protection for the whole server (internal mode).
- **Limits:** maximum number of sessions and how long empty sessions and lobbies stay open.

<p align="center"><img src="docs/screenshots/en/admin.jpg" alt="Admin panel with menu and open sessions" width="80%"></p>

<p align="center"><img src="docs/screenshots/en/admin-zeiten.jpg" alt="Times with a changed value, difference from the preset and save bar" width="80%"></p>

<p align="center"><img src="docs/screenshots/en/admin-regeln.jpg" alt="Rules in the admin panel" width="48%"> <img src="docs/screenshots/en/admin-karten.jpg" alt="Maps in the admin panel with preview and upload" width="48%"></p>

### Map editor

Under "Maps", "Open map editor" (or "Edit" on a map) opens the editor at `/admin/editor`. You draw the graphic in a drawing program such as Inkscape: each territory its own path or group with its own id. The editor turns it into a map:

- **Select:** a click on an element creates it as a territory or opens it. "Create territories from all unassigned elements" does that for the whole graphic. Elements still free have a dashed outline.
- **Territory:** name, English name, id and continent.
- **Continents:** name, bonus and colour. The colour fills the territories in the graphic.
- **Neighbours:** pick a territory, then click adjacent territories, as a land border or sea route. The editor can draw sea routes as dashed lines into the graphic.
- **Label:** a click sets the position for the army count and name.
- **Check and save:** the server checks the map (all territories reachable, every id present). It is saved as a new map or as a replacement for an uploaded one; the editor opens built-in maps as a copy. The draft stays in the browser until you start over.

<p align="center"><img src="docs/screenshots/en/karteneditor.jpg" alt="Map editor with Earth as a template, Scandinavia and its neighbours selected" width="80%"></p>

## Configuration

All settings come as environment variables, with Docker Compose from `.env`. The rule and time values are only starting values: as soon as something is saved in the admin panel, `einstellungen.json` in the data folder applies.

| Variable | Default | Meaning |
| --- | --- | --- |
| `RISILANKO_ADDR` | `:8080` | Address and port |
| `RISILANKO_MAPS_DIR` | `maps` | Map folder |
| `RISILANKO_CLIENT_DIR` | `client/dist` | Built browser client |
| `RISILANKO_ADMIN_PASSWORD` | random | Password for the admin panel |
| `RISILANKO_DEV_ORIGINS` | empty | Additional allowed WebSocket origins, comma-separated |
| `RISILANKO_PLAN_SECONDS` | `180` | Planning time per round; `0` = no time limit (continues once everyone is done), works for all four phase times |
| `RISILANKO_PLACE_SECONDS` | `180` | Time to place the starting armies |
| `RISILANKO_REINFORCE_SECONDS` | `180` | Time for the reinforcement phase of each round (place armies, trade cards) |
| `RISILANKO_MOVE_SECONDS` | `180` | Time for the movement phase at the end of each round (move troops once) |
| `RISILANKO_DICE_SECONDS` | `8` | Wait for the roll button, then the dice roll automatically; `0` = no auto-roll |
| `RISILANKO_SMALL_BATTLE` | `0` | Battles in which both sides have fewer armies than this run without a button; `0` = off |
| `RISILANKO_ALLOW_BLITZ` | `1` | `0` switches off "Fight it out" in the battle view; then every throw needs the roll button. Can be changed in the admin panel |
| `RISILANKO_CONFIRM_SECONDS` | `60` | Longest wait for confirmations between phases and before and after each battle, then the game moves on by itself; `0` = no limit |
| `RISILANKO_MAX_SESSIONS` | `20` | Maximum number of simultaneous sessions (matches) |
| `RISILANKO_SESSION_IDLE` | `30` | Minutes after which an empty session disappears if a match is running (time to rejoin) or nobody has entered yet |
| `RISILANKO_LOBBY_GRACE` | `60` | Seconds after which a session closes when nobody is left in the lobby and no match is running |
| `RISILANKO_MUSIC_DIR` | `music` | Folder for your own music from the admin panel (in the container `/app/music`); `-` switches own music off |
| `RISILANKO_DATA_DIR` | `data` | Data folder for leaderboard, hall of fame, saved games, admin settings and uploaded maps (in the container `/app/data`); `-` keeps everything in memory until restart |
| `RISILANKO_SERVER_PASSWORD` | empty | Internal mode: home page and sessions only with this password; empty = open. Can be changed in the admin panel (applies until restart) |

Times, variants, rules and session limits can also be changed in the admin panel (see above). Only the server password from the admin panel still applies just until restart.

## Development

Requirements: Go 1.26 and Node.js 22.

```sh
# Server (port 8080)
cd server && RISILANKO_MAPS_DIR=../maps RISILANKO_ADMIN_PASSWORD=test go run ./cmd/risilanko

# Client with hot reload (port 5173, forwards /ws, /api and /maps to the server)
cd client && npm install && npm run dev
```

Tests and checks:

```sh
cd server && go vet ./... && go test ./...
cd client && npm run build
```

### Layout

| Folder | Contents |
| --- | --- |
| `server/` | Authoritative game server in Go: HTTP, WebSocket (`/ws`), lobby, map validation |
| `client/` | Browser client in TypeScript with Vite, no framework |
| `maps/` | Maps, one folder each with `map.json` (game logic) and `map.svg` (graphic) |
| `website/` | Project website (Hugo), see `website/README.md` |

All fonts, scripts and graphics come from the server; there is no dependency on a CDN.

UI texts are written in German directly in the code and go through `t()` from `client/src/i18n.ts`; the English version is in `client/src/i18n-en.ts`, keyed by the German text. The server reports errors in German, and the client translates them through the same table (`{}` stands for an inserted value there).

### Map format

A map is a folder with `map.json` and `map.svg`. Each territory in `map.json` points to an element of the graphic with `svgId`:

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

`names` is optional and holds translations per language code; the interface shows them instead of `name` and also replaces the label in the graphic.

At startup the server checks every map: required fields, unique ids, every link applies both ways and appears only once, every continent has territories, every territory is reachable, every `svgId` exists in the graphic. Broken maps are shown with the reason in the log and in the admin panel and are not loaded.

The default map "Earth" has 60 territories on 7 continents. Its `map.svg` is a parchment map that `scripts/map/build_erde.py` draws from the public-domain coastline and border data of [Natural Earth](https://www.naturalearthdata.com). Which countries and provinces belong to which territory is listed at the top of the script. It also checks that territories sharing a border are linked in `map.json`, draws links without a shared border as dashed sea routes and puts `labelPos` (position of the army marker) inside the territory:

```sh
pip install shapely numpy pillow
python3 scripts/map/build_erde.py
```

"Germany", "Saarland" and "Mainzweiler and Surroundings" are drawn by `scripts/map/build_regional.py`. The layout (which districts, municipalities or villages form a territory, regions, missions) lives in `scripts/map/regional_data.py`. The script derives adjacency from shared borders and the region bonus from size and number of border territories, and writes `map.json` with missions plus the graphic. District, municipal and village borders, village centres, and rivers and lakes in Saarland come from [Overture Maps](https://overturemaps.org) (OpenStreetMap data, © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/)); neighbouring countries, rivers and lakes around Germany from Natural Earth:

```sh
pip install shapely numpy pillow pyarrow fsspec aiohttp
python3 scripts/map/build_regional.py            # all three maps, or only: deutschland / saarland / mainzweiler
```

Map missions are optional in `map.json`; `text` is the German order, `texts` holds translations:

```json
"missions": [{ "id": "hanse", "name": "Die Hanse", "names": { "en": "The Hanseatic League" },
  "territories": ["hamburg", "bremen", "holstein"], "text": "Die Hanse: Halte …", "texts": { "en": "The Hanseatic League: hold …" } }]
```

Labels in the graphic that have no entry in `map.json` (neighbouring countries, seas, title) carry their English version in the `data-en` attribute; `|` separates lines.

For your own maps, `cd server && go run ./cmd/mapsvg ../maps/<id>` creates a schematic placeholder graphic from `map.json` (circles instead of areas), so a map can be played before it is drawn.

### Narrator

The announcement texts are in `client/src/narrator-lines.json`: several variants per language and moment. `text` is the displayed text, `speak` (optional) the spoken one, in case the displayed text contains player names. The audio files are ready-made in `client/public/audio/narrator/` and are checked in so the Docker build needs no speech synthesis. Regenerate them after changing a text.

One-time setup (Python 3.11 and ffmpeg required; the first run downloads the models from Hugging Face, after that everything runs offline):

```sh
sudo apt install ffmpeg
python3.11 -m venv .venv-narrator
.venv-narrator/bin/pip install -r scripts/narrator/requirements.txt
.venv-narrator/bin/python scripts/narrator/generate.py            # all announcements
.venv-narrator/bin/python scripts/narrator/generate.py --only stage3-1.mp3  # regenerate a single one
```

Only English is spoken, also with the German interface; the German texts in `narrator-lines.json` are display texts only and are not voiced.

Voice: [Chatterbox Multilingual](https://github.com/resemble-ai/chatterbox) (MIT licence). The reference sound is `scripts/narrator/ref-onyx.flac`, itself a synthetic voice (Kokoro, voice `am_onyx`, Apache 2.0). Chatterbox is a bit random, so the generator creates each English announcement up to three times and keeps the cleanest take using speech recognition (faster-whisper). Without a graphics card that takes about 10 to 30 seconds per announcement. Chatterbox adds an inaudible watermark to the recordings.

This is a generic, freely licensed synthetic voice and imitates neither well-known voice actors nor any other game.

### Banner

The banner at the top is an HTML page built from a section of our own map and rendered with Playwright: `node scripts/banner/render.cjs` writes `docs/banner.jpg` (German) and `docs/banner-en.jpg` (English).

The logo (sabre and musket on the hexagon) is included as `docs/logo.png` (512 px, transparent). Header, favicon (`favicon.ico`, `favicon-32.png`) and `apple-touch-icon.png` live in `client/public/` and are served with the client.

### Screenshots

The images in this README are made with `node scripts/screenshots/take.cjs` against a freshly started server (admin password `test`, `RISILANKO_DICE_SECONDS=4`). `SHOT_LANG=en node scripts/screenshots/take.cjs` makes the English set in `docs/screenshots/en/`. The GitHub workflow **Screenshots** regenerates both sets after every release and commits them to `main`; to refresh them in between, use **Actions → Screenshots → Run workflow**. Pull requests therefore leave existing images alone and only add images with new file names, which avoids merge conflicts.

### Releases and versions

Version numbers follow [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`). The one source is `version` in `client/package.json`; the info button shows it, the server logs it at startup and prints it with `risilanko --version`. What changed is recorded in [CHANGELOG.md](CHANGELOG.md) (English) and [CHANGELOG.de.md](CHANGELOG.de.md) (German); the project page shows both under "Changelog". Pull requests do not edit these two files, which avoids merge conflicts: every change worth mentioning adds two small files of its own in [`changelog.d/`](changelog.d/README.md) (English and German), and the release workflow collects them.

A new release takes one click on GitHub, nothing needs to run locally:

1. On GitHub, open **Actions → Release → Run workflow** and choose the kind of version: `patch` for bug fixes, `minor` for new features, `major` for a big change. Click "Run workflow".
2. The workflow raises the version in `client/package.json`, commits it to `main`, turns "Unreleased" in both changelogs into the new version, sets the tag (for example `v0.2.0`), publishes the release with the English changelog entries plus the automatically generated list of pull requests as release notes, rebuilds the project page and then builds the image for `linux/amd64` and `linux/arm64`. It is pushed to `ghcr.io/adriannoss/risilanko` as `0.2.0`, `0.2` and `latest`.

A release published by hand also gets an image, as long as its tag matches the version in `client/package.json`. To rebuild an existing release, enter its tag (for example `v0.1.0`) in the "tag" field when running the workflow.

Builds without a version (a local `docker compose up --build`, `go build`) report `dev` in the server log.

## Originality

RisiLANko is a game of its own. Names, map, territory layout, graphics, banner and sounds are original designs or freely licensed (coastline data from Natural Earth, public domain; district, municipal and village borders of the Germany, Saarland and Mainzweiler maps © OpenStreetMap contributors, ODbL; screams and cheers CC0, see `client/public/audio/sfx/CREDITS.md`). Nothing is taken from other games.

## License

RisiLANko is free software under the [GNU Affero General Public License v3.0 or later](LICENSE) (AGPL-3.0-or-later). You may use, change and share the game. If you share a modified version or run it as a server for others, you have to make the source code of your changes available under the same licence.

Bundled third-party parts keep their own licences: coastline data from Natural Earth (public domain), screams and cheers from Freesound (CC0 1.0), three.js (MIT).
