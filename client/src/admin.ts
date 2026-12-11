import './style.css';
import { $, h } from './dom.ts';
import type { MapSummary } from './map.ts';
import type { LobbyState } from './protocol.ts';

interface Overview {
  maps: MapSummary[];
  rejectedMaps: { folder: string; problems: string[] }[];
  lobby: LobbyState;
  game: { phase: string; round: number; mapId: string } | null;
}

const PASSWORD_KEY = 'risilanko.admin';

async function fetchOverview(password: string): Promise<Overview> {
  const res = await fetch('/api/admin/overview', { headers: { 'X-Admin-Password': password } });
  if (res.status === 401) throw new Error('Falsches Admin-Passwort.');
  if (!res.ok) throw new Error(`Server antwortet mit ${res.status}.`);
  return (await res.json()) as Overview;
}

function renderLogin(error = ''): void {
  const input = h('input', { type: 'password', placeholder: 'Admin-Passwort', 'aria-label': 'Admin-Passwort', autofocus: true });
  $('#app').replaceChildren(
    h(
      'section',
      { class: 'join panel' },
      h('h2', {}, 'Admin-Panel'),
      h('p', { class: 'hint' }, 'Das Passwort wird beim Start des Containers über RISILANKO_ADMIN_PASSWORD gesetzt.'),
      h(
        'form',
        {
          onsubmit: (e: Event) => {
            e.preventDefault();
            void login(input.value);
          },
        },
        input,
        h('button', { type: 'submit' }, 'Anmelden'),
      ),
      error && h('p', { class: 'error' }, error),
    ),
  );
}

async function login(password: string): Promise<void> {
  try {
    const overview = await fetchOverview(password);
    sessionStorage.setItem(PASSWORD_KEY, password);
    renderOverview(overview);
  } catch (err) {
    sessionStorage.removeItem(PASSWORD_KEY);
    renderLogin((err as Error).message);
  }
}

function placeholder(title: string, text: string): HTMLElement {
  return h('section', { class: 'panel placeholder' }, h('h2', {}, title), h('p', { class: 'hint' }, text), h('p', { class: 'soon' }, 'Kommt in einer späteren Version.'));
}

function renderOverview(o: Overview): void {
  const seated = o.lobby.seats.filter((s) => s !== null);
  $('#app').replaceChildren(
    h(
      'div',
      { class: 'admin' },
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, 'Karten'),
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'id'), h('th', {}, 'Gebiete'), h('th', {}, 'Spieler'))),
          h('tbody', {}, ...o.maps.map((m) => h('tr', {}, h('td', {}, m.name), h('td', {}, h('code', {}, m.id)), h('td', {}, String(m.territoryCount)), h('td', {}, `bis ${m.maxPlayers}`)))),
        ),
        o.rejectedMaps.length > 0 &&
          h(
            'div',
            { class: 'rejected' },
            h('h3', {}, 'Abgelehnte Kartenordner'),
            ...o.rejectedMaps.map((r) => h('details', {}, h('summary', {}, r.folder), h('ul', {}, ...r.problems.map((p) => h('li', {}, p))))),
          ),
        h('p', { class: 'soon' }, 'Hochladen, Aktivieren und Karteneditor kommen in einer späteren Version.'),
      ),
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, 'Laufende Lobby'),
        h('p', {}, `${seated.length} von ${o.lobby.seats.length} Plätzen besetzt, ${o.lobby.spectators.length} Zuschauer.`),
        h('ul', {}, ...seated.map((s) => h('li', {}, `${s!.name}: ${s!.ready ? 'bereit' : 'nicht bereit'}${s!.connected ? '' : ', getrennt'}`))),
        o.game
          ? h(
              'div',
              {},
              h('p', {}, `Partie läuft: Runde ${o.game.round}, Karte ${o.game.mapId}.`),
              h(
                'button',
                {
                  onclick: async () => {
                    if (!window.confirm('Partie wirklich für alle beenden?')) return;
                    const password = sessionStorage.getItem(PASSWORD_KEY) ?? '';
                    await fetch('/api/admin/end-game', { method: 'POST', headers: { 'X-Admin-Password': password } });
                    await login(password);
                  },
                },
                'Partie beenden',
              ),
            )
          : h('p', {}, 'Keine Partie läuft.'),
        h('p', { class: 'soon' }, 'Pausieren und Plätze freigeben kommen in einer späteren Version.'),
      ),
      placeholder('Spielvarianten', 'Weltherrschaft, Rundenlimit, Mission und Team ein- und ausschalten, Missionsliste bearbeiten.'),
      placeholder('Regelwerte', 'Planungszeit, Startarmeen, Kartenwerte und Gebietsbonus, Rundenlimit, Wartezeit fürs automatische Würfeln, Grenze für schnelle kleine Kämpfe, Sprecher.'),
      placeholder('Voreinstellungen', 'Kombinationen als Preset speichern, zum Beispiel „Schnelle Runde“ oder „Langer Abend“.'),
    ),
  );
}

const saved = sessionStorage.getItem(PASSWORD_KEY);
if (saved) void login(saved);
else renderLogin();
