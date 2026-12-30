# Changelog

All notable changes to RisiLANko. Newest version first. Versions follow [Semantic Versioning](https://semver.org/);
every version is a [GitHub release](https://github.com/AdrianNoss/RisiLANko/releases) with a ready Docker image
`ghcr.io/adriannoss/risilanko`. German version: [CHANGELOG.de.md](https://github.com/AdrianNoss/RisiLANko/blob/main/CHANGELOG.de.md).

## Unreleased

## 0.7.0 – 2026-12-30

### Changed
- A team that holds a continent together now receives the continent bonus. It is split among the team members by territories held; until now the team got nothing.
- Team games: when team mates conquer a territory together, the larger attacker occupies it alone. The survivors of the others return to their starting territories instead of being added to the larger army.

### Fixed
- The “Submit orders” button in the orders bar at the top right is no longer cut off. When space is tight, the game first shortens the click hint and the announcement in the middle. On phones the bar wraps.
- With many generals, the small crests no longer show two labels on top of each other.
- Mainzweiler map: the title is no longer cut off on the left.
- All maps: the legend has enough space between its last row and the frame.
- Team games: if the strongest attacker of a team loses the battle for the spoils, their team mates fight on. Previously their armies vanished without a fight.

## 0.6.0 – 2026-12-28

### Added
- Alliances can be ended by mutual consent: "End" in the alliances panel proposes it to your partner, and the pact only ends if they agree, without anyone being branded a pact breaker.
- The host can remove a player from the lobby with ✕ next to their name, for example when someone has left and their seat blocks the start. Whoever was removed sees a notice and can join again.

### Changed
- The admin panel has its own button in the app bar at the top instead of the link at the bottom of the page. Inside a session it opens a new tab, so the game keeps running.
- The battle window is much larger: wider, with a taller battlefield, bigger figures and bigger text. It grows with the screen, on the projector too.

### Fixed
- Report and alliances: with many entries the window grew past the top of the screen and could no longer be closed with the mouse. It now stays in view at the bottom and scrolls.

## 0.5.0 – 2026-12-23

### Changed
- The admin panel now has a menu with the groups Game night, Game, Content and Server instead of one long page. It shows the active preset and marks every value that differs from it. A save bar appears only when something changed, and confirmations spell out the consequences. The hall of fame can only be deleted after typing a word. On phones the menu folds up.

### Fixed
- Card trade-in: the territory bonus (+2) is now included and shown, and the bonus armies can be placed freely instead of landing on the territory of the card. The bonus counts for every traded card that shows one of your territories; before, only one per set counted.
- The victory text names the map that was played instead of always "the world", for example "Anna has conquered Saarland."

## 0.4.0 – 2026-12-22

### Added
- Bonus map "Mainzweiler and Surroundings": 38 villages in 7 regions, with nine secret missions of its own.
- Projector mode: "Projector" in the app bar opens the match as a spectator screen for everyone in the room, with a big map, battles, announcements and a live ranking. Cards, planned attacks, secret pacts and missions stay hidden.
- Save and continue matches: the server keeps saving every match in its data folder. The host pauses it with ⏸ and continues it later from the lobby under "Saved games", even after a server restart. Players with the same name are back on their seats right away.
- Hall of fame: next to tonight's leaderboard, a tab with wins, "General/Rambo of the night" titles and favourite maps across all nights. "New night" no longer loses them.
- At the start of every round an overview shows all generals with territories held, continent bonus and reinforcements. Everyone closes it for themselves.
- Keyboard shortcuts: Shift-click on the target plans an attack, surge or move with all armies at once, Enter submits orders, M toggles sound, + and − change the master volume, ? lists all shortcuts in the settings dialog. The amount dialog selects the number for typing.
- Game variant "Fog of war": armies are only visible in your own and neighbouring territories. The host turns it on in the lobby, the admin panel allows it.

### Changed
- AI opponents stay ready when the host changes the map or game variant. Before, the match could no longer be started afterwards.
- Reinforce: Shift-click now places all remaining armies (was five), Ctrl-click places five, Shift-right-click takes back all armies of a territory.
- Phase times (placement, reinforcement, planning, movement) can be set to 0 in the admin panel: no time limit, the phase ends once everyone is done.
- The victory celebration at the end of a match stays 5 seconds longer before the evaluation opens (12 instead of 7 seconds).

## 0.3.0 – 2026-12-15

### Changed
- New battle order: border clashes, spoils of war, mass invasions, attacks, surges. If a surge hits a territory that is also under attack, both battles are fought as final battles at the end of the round, with their own announcement.
- Reinforcement cards can be traded in at any time; outside reinforcement the armies arrive in the next reinforcement phase. The cards tab blinks with ⇄ while a set is possible.
- The rolled number on the twelve-sided colour die now stands upright and faces the front.
- Clicking a territory you already attack again shows the planned attack; setting 0 armies cancels it.

## 0.2.0 – 2026-12-14

### Changed
- The Rambo title now needs at least five opponents.
- If a fighter does not roll within 10 seconds, the battle view calls “ROLL NOW!”.
- New versions are released with one click on GitHub (Actions → Release → Run workflow).

## 0.1.1 – 2026-12-14

### Changed
- The colour die is now a twelve-sided 3D die.

## 0.1.0 – 2026-12-14

First release.

### Added
- Go server, browser client and lobby, all in one Docker container. Several sessions at once, optionally with a password, and an internal mode that locks the whole server behind a password.
- Simultaneous turns for up to 10 generals: reinforce, plan attacks, watch the battles, move troops. Confirmations between the phases and a time limit per phase.
- Hand-drawn parchment map “Earth” with 60 territories, zoom and coloured continents, plus the bonus maps Germany and Saarland with secret missions of their own.
- Game variants: round limit, secret missions and teams.
- 3D battle view with colour dice, battle noise and music, all attack types announced, every front shown with arrows.
- Roll button with auto-roll, retreat and fight-through (can be switched off).
- Reinforcement cards in their own tab.
- Alliances and ceasefires, optionally secret.
- AI opponents in three levels: Stroll, Challenging and Rampage.
- Field post: chat overlay with team and private messages.
- Voiced announcer, victory music, confetti and fanfare at the end of a match.
- Evaluation with charts after the match and the leaderboard of the night with the Rambo title.
- Rejoin after a lost connection.
- English and German interface, settings for sound and subtitles.
- Admin panel: defaults, rules, variants, maps, own music upload and a map editor for SVG graphics.
- README in English and German, project page, licence AGPL-3.0-or-later.
- Versioning and a ready Docker image for every release.
