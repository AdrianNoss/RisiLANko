import './style.css';
import { $, h } from './dom.ts';
import type { MapSummary } from './map.ts';
import type { LobbyState, SessionInfo } from './protocol.ts';
import { DICE_NAMES, defaultDice, diceClass, type DiceRules } from './dice.ts';

interface Overview {
  maps: MapSummary[];
  rejectedMaps: { folder: string; problems: string[] }[];
  sessions: AdminSession[];
  maxSessions: number;
  internal: boolean;
  settings: Settings;
}

interface AdminSession extends SessionInfo {
  lobby: LobbyState;
  game: { phase: string; round: number; mapId: string } | null;
}

interface Settings {
  planSeconds: number;
  placeSeconds: number;
  autoDiceSeconds: number;
  smallBattle: number;
  allowRounds: boolean;
  allowMission: boolean;
  allowTeams: boolean;
  dice?: DiceRules;
}

type NumberKey = 'planSeconds' | 'placeSeconds' | 'autoDiceSeconds' | 'smallBattle';
type FlagKey = 'allowRounds' | 'allowMission' | 'allowTeams';

const VARIANT_FIELDS: { key: FlagKey; label: string }[] = [
  { key: 'allowRounds', label: 'Rundenlimit mit Punktwertung' },
  { key: 'allowMission', label: 'Geheime Missionen' },
  { key: 'allowTeams', label: 'Teampartien' },
];

const SETTING_FIELDS: { key: NumberKey; label: string; hint: string; min: number; max: number }[] = [
  { key: 'planSeconds', label: 'Planungszeit (Sekunden)', hint: 'Zeit pro Runde zum Planen.', min: 10, max: 600 },
  { key: 'placeSeconds', label: 'Aufstellungszeit (Sekunden)', hint: 'Zeit zum Verteilen der Startarmeen.', min: 10, max: 600 },
  { key: 'autoDiceSeconds', label: 'Automatisch würfeln nach (Sekunden)', hint: '0 schaltet das automatische Würfeln ab. Getrennte Spieler würfeln immer automatisch.', min: 0, max: 120 },
  { key: 'smallBattle', label: 'Kleine Kämpfe automatisch unter (Armeen je Seite)', hint: '0 = aus. Sonst laufen Kämpfe, in denen beide Seiten weniger Armeen haben, ohne Würfeln-Knopf.', min: 0, max: 100 },
];

/** Tabelle der Farbwürfel: Seiten je Auge und Armeegrenzen. */
function diceEditor(start: DiceRules): { el: HTMLElement; read: () => DiceRules } {
  const faces: HTMLInputElement[][] = [];
  const attack: HTMLInputElement[] = [];
  const defense: HTMLInputElement[] = [];
  const damage: HTMLInputElement[] = [];
  const num = (v: number, min: number, max: number, label: string) =>
    h('input', { type: 'number', min: String(min), max: String(max), value: String(v), required: true, class: 'dice-num', 'aria-label': label });
  const body = h('tbody');
  const fill = (d: DiceRules) => {
    faces.length = attack.length = defense.length = damage.length = 0;
    body.replaceChildren(
      ...DICE_NAMES.map((name, c) => {
        faces[c] = d.faces[c]!.map((n, i) => num(n, 0, 20, `${name}: Seiten mit ${i + 1} Augen`));
        const cells = faces[c]!.map((input) => h('td', {}, input));
        let a: Node = document.createTextNode('immer');
        let df: Node = document.createTextNode('immer');
        if (c > 0) {
          attack[c - 1] = num(d.attack[c - 1] ?? 0, 0, 999, `${name}: Angreifer ab Armeen`);
          defense[c - 1] = num(d.defense[c - 1] ?? 0, 0, 999, `${name}: Verteidiger ab Armeen`);
          a = attack[c - 1]!;
          df = defense[c - 1]!;
        }
        damage[c] = num(d.damage?.[c] ?? c + 1, 1, 20, `${name}: Verluste pro Vergleich`);
        return h('tr', {}, h('th', {}, h('span', { class: diceClass(c) }, ''), ' ', name), ...cells, h('td', {}, a), h('td', {}, df), h('td', {}, damage[c]!));
      }),
    );
  };
  fill(start);
  const el = h(
    'fieldset',
    { class: 'setting dice-editor' },
    h('legend', {}, 'Farbwürfel (gilt ab der nächsten Partie)'),
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Farbe'), ...[1, 2, 3, 4, 5, 6].map((p) => h('th', {}, `${p}er`)), h('th', {}, 'Angriff ab'), h('th', {}, 'Verteidigung ab'), h('th', {}, 'Verlust'))),
        body,
      ),
    ),
    h('small', { class: 'hint' }, 'Zahlen unter 1er bis 6er = wie viele Seiten des Würfels dieses Auge zeigen (Standard: 12 Seiten). Jede Front würfelt einen Würfel nach ihrer Armeezahl gegen den Würfel des Verteidigers; Gleichstand gewinnt der Angreifer. Wer verliert, büßt so viele Armeen ein, wie „Verlust“ beim schwächsten Würfel des Wurfs angibt. 0 bei „ab“ = diese Farbe gibt es nicht.'),
    h('button', { type: 'button', onclick: () => fill(defaultDice()) }, 'Standardtabelle'),
  );
  const read = (): DiceRules => ({
    faces: faces.map((row) => row.map((i) => Number(i.value))),
    attack: attack.map((i) => Number(i.value)),
    defense: defense.map((i) => Number(i.value)),
    damage: damage.map((i) => Number(i.value)),
  });
  return { el, read };
}

function settingsPanel(current: Settings): HTMLElement {
  const dice = diceEditor(current.dice ?? defaultDice());
  const inputs = new Map<NumberKey, HTMLInputElement>();
  const flags = new Map<FlagKey, HTMLInputElement>();
  const status = h('p', { class: 'hint' });
  const form = h(
    'form',
    {
      class: 'settings',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const body: Record<string, number | boolean | DiceRules> = { dice: dice.read() };
        for (const [key, input] of inputs) body[key] = Number(input.value);
        for (const [key, input] of flags) body[key] = input.checked;
        const res = await fetch('/api/admin/settings', {
          method: 'POST',
          headers: { 'X-Admin-Password': sessionStorage.getItem(PASSWORD_KEY) ?? '', 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = (await res.json()) as { error?: string };
        status.className = res.ok ? 'hint' : 'error';
        status.textContent = res.ok ? 'Gespeichert. Gilt ab der nächsten Phase bzw. dem nächsten Wurf, bis zum Neustart des Servers.' : (data.error ?? 'Speichern fehlgeschlagen.');
      },
    },
    ...SETTING_FIELDS.map((f) => {
      const input = h('input', { type: 'number', min: String(f.min), max: String(f.max), value: String(current[f.key]), required: true });
      inputs.set(f.key, input);
      return h('label', { class: 'setting' }, h('span', {}, f.label), input, h('small', { class: 'hint' }, f.hint));
    }),
    h(
      'fieldset',
      { class: 'setting' },
      h('legend', {}, 'Spielvarianten, die der Gastgeber wählen darf'),
      ...VARIANT_FIELDS.map((f) => {
        const box = h('input', { type: 'checkbox' });
        box.checked = current[f.key];
        flags.set(f.key, box);
        return h('label', { class: 'flag' }, box, ' ', f.label);
      }),
      h('small', { class: 'hint' }, 'Weltherrschaft ist immer möglich. Das Rundenlimit stellt der Gastgeber in der Lobby ein.'),
    ),
    dice.el,
    h('button', { type: 'submit', class: 'primary' }, 'Speichern'),
    status,
  );
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Regelwerte'),
    form,
    h('p', { class: 'soon' }, 'Startarmeen und Kartenwerte kommen in einer späteren Version. Den Sprecher stellt jeder selbst in der Spielleiste ein.'),
  );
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

async function adminAction(method: string, url: string, question: string): Promise<void> {
  if (!window.confirm(question)) return;
  const password = sessionStorage.getItem(PASSWORD_KEY) ?? '';
  await fetch(url, { method, headers: { 'X-Admin-Password': password } });
  await login(password);
}

function sessionRow(s: AdminSession): HTMLElement {
  const seated = s.lobby.seats.filter((x) => x !== null);
  const base = `/api/admin/sessions/${encodeURIComponent(s.id)}`;
  return h(
    'li',
    { class: 'admin-session' },
    h('div', { class: 'admin-session-head' }, h('b', {}, s.locked ? '🔒 ' : '', s.name), ' ', h('a', { href: `/s/${s.id}` }, `/s/${s.id}`)),
    h('p', { class: 'hint' }, `${seated.length} von ${s.lobby.seats.length} Plätzen, ${s.lobby.spectators.length} Zuschauer. `, s.game ? `Partie läuft: Runde ${s.game.round}, Karte ${s.game.mapId}.` : 'Keine Partie läuft.'),
    seated.length > 0 ? h('p', {}, seated.map((x) => `${x!.name}${x!.connected ? '' : ' (getrennt)'}`).join(', ')) : '',
    h(
      'div',
      { class: 'row' },
      s.game ? h('button', { onclick: () => void adminAction('POST', `${base}/end-game`, `Partie in „${s.name}“ für alle beenden?`) }, 'Partie beenden') : '',
      h('button', { class: 'text', onclick: () => void adminAction('DELETE', base, `Session „${s.name}“ schließen? Alle Verbundenen fliegen raus.`) }, 'Session schließen'),
    ),
  );
}

/** Interner Modus: Server-Passwort setzen, ändern oder entfernen. */
function internalPanel(active: boolean): HTMLElement {
  const input = h('input', { type: 'password', maxlength: '64', placeholder: active ? 'Neues Server-Passwort' : 'Server-Passwort', 'aria-label': 'Server-Passwort', autocomplete: 'new-password' });
  const status = h('p', { class: 'hint' });
  const save = async (password: string) => {
    const pw = sessionStorage.getItem(PASSWORD_KEY) ?? '';
    const res = await fetch('/api/admin/server-password', { method: 'POST', headers: { 'X-Admin-Password': pw, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (!res.ok) {
      status.className = 'error';
      status.textContent = ((await res.json()) as { error?: string }).error ?? 'Speichern fehlgeschlagen.';
      return;
    }
    await login(pw);
  };
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, 'Interner Modus'),
    h('p', {}, active ? 'Aktiv: Startseite und Sessions nur mit Server-Passwort.' : 'Aus: Jeder im Netz sieht die Startseite.'),
    h('p', { class: 'hint' }, 'Wer das Passwort einmal eingibt, bleibt 30 Tage angemeldet. Ein neues Passwort meldet alle Geräte ab; wer gerade in einer Session ist, bleibt verbunden. Gilt bis zum Neustart, dauerhaft über RISILANKO_SERVER_PASSWORD.'),
    h(
      'form',
      {
        class: 'row',
        onsubmit: (e: Event) => {
          e.preventDefault();
          if (input.value) void save(input.value);
        },
      },
      input,
      h('button', { type: 'submit', class: 'primary' }, active ? 'Ändern' : 'Einschalten'),
      active ? h('button', { type: 'button', class: 'text', onclick: () => { if (window.confirm('Internen Modus ausschalten? Dann ist der Server für alle im Netz offen.')) void save(''); } }, 'Ausschalten') : '',
    ),
    status,
  );
}

function renderOverview(o: Overview): void {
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
        h('h2', {}, `Sessions (${o.sessions.length} von höchstens ${o.maxSessions})`),
        o.sessions.length === 0 ? h('p', { class: 'hint' }, 'Keine Session offen.') : h('ul', { class: 'admin-sessions' }, ...o.sessions.map(sessionRow)),
        h('p', { class: 'hint' }, 'Leere Sessions verschwinden nach einer Weile von selbst.'),
      ),
      internalPanel(o.internal),
      placeholder('Spielvarianten', 'Weltherrschaft, Rundenlimit, Mission und Team ein- und ausschalten, Missionsliste bearbeiten.'),
      settingsPanel(o.settings),
      placeholder('Voreinstellungen', 'Kombinationen als Preset speichern, zum Beispiel „Schnelle Runde“ oder „Langer Abend“.'),
    ),
  );
}

const saved = sessionStorage.getItem(PASSWORD_KEY);
if (saved) void login(saved);
else renderLogin();
