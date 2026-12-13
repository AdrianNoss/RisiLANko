import { t, tServer } from './i18n.ts';
import './style.css';
import { $, h } from './dom.ts';
import type { MapSummary } from './map.ts';
import type { Leaderboard, LobbyState, SessionInfo } from './protocol.ts';
import { leaderboardContent } from './leaderboard.ts';
import { DICE_NAMES, defaultDice, diceClass, type DiceRules } from './dice.ts';

interface Overview {
  maps: MapSummary[];
  rejectedMaps: { folder: string; problems: string[] }[];
  sessions: AdminSession[];
  maxSessions: number;
  internal: boolean;
  settings: Settings;
  music: MusicAdmin;
  leaderboard: Leaderboard;
}

interface MusicTrack {
  id: string;
  title: string;
  size: number;
  added: string;
}

interface MusicAdmin {
  enabled: boolean;
  builtin: boolean;
  /** ID der Siegesmusik, leer = keine */
  victory: string;
  tracks: MusicTrack[];
  maxTrackMB: number;
  usedBytes: number;
  limitBytes: number;
}

interface AdminSession extends SessionInfo {
  lobby: LobbyState;
  game: { phase: string; round: number; mapId: string } | null;
}

interface Settings {
  planSeconds: number;
  placeSeconds: number;
  reinforceSeconds: number;
  moveSeconds: number;
  autoDiceSeconds: number;
  smallBattle: number;
  confirmSeconds: number;
  allowBlitz: boolean;
  allowRounds: boolean;
  allowMission: boolean;
  allowTeams: boolean;
  allowBots: boolean;
  dice?: DiceRules;
}

type NumberKey = 'planSeconds' | 'placeSeconds' | 'reinforceSeconds' | 'moveSeconds' | 'autoDiceSeconds' | 'smallBattle' | 'confirmSeconds';
type FlagKey = 'allowRounds' | 'allowMission' | 'allowTeams' | 'allowBots' | 'allowBlitz';

const VARIANT_FIELDS: { key: FlagKey; label: string }[] = [
  { key: 'allowRounds', label: t('Rundenlimit mit Punktwertung') },
  { key: 'allowMission', label: t('Geheime Missionen') },
  { key: 'allowTeams', label: t('Teampartien') },
  { key: 'allowBots', label: t('KI-Gegner (Spaziergang, Herausfordernd, Amok)') },
];

const SETTING_FIELDS: { key: NumberKey; label: string; hint: string; min: number; max: number }[] = [
  { key: 'planSeconds', label: t('Planungszeit (Sekunden)'), hint: t('Zeit pro Runde zum Planen.'), min: 10, max: 600 },
  { key: 'placeSeconds', label: t('Aufstellungszeit (Sekunden)'), hint: t('Zeit zum Verteilen der Startarmeen.'), min: 10, max: 600 },
  { key: 'reinforceSeconds', label: t('Verstärkungszeit (Sekunden)'), hint: t('Zeit pro Runde zum Setzen des Nachschubs und Eintauschen von Karten.'), min: 10, max: 600 },
  { key: 'moveSeconds', label: t('Bewegungszeit (Sekunden)'), hint: t('Zeit pro Runde zum Verschieben nach den Kämpfen.'), min: 10, max: 600 },
  { key: 'autoDiceSeconds', label: t('Automatisch würfeln nach (Sekunden)'), hint: t('0 schaltet das automatische Würfeln ab. Getrennte Spieler würfeln immer automatisch.'), min: 0, max: 120 },
  { key: 'smallBattle', label: t('Kleine Kämpfe automatisch unter (Armeen je Seite)'), hint: t('0 = aus. Sonst laufen Kämpfe, in denen beide Seiten weniger Armeen haben, ohne Würfeln-Knopf.'), min: 0, max: 100 },
  { key: 'confirmSeconds', label: t('Weiter ohne Bestätigung nach (Sekunden)'), hint: t('Zwischen den Phasen und vor und nach jedem Kampf wird auf Bestätigungen gewartet, höchstens so lange. 0 = ohne Grenze.'), min: 0, max: 600 },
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
        faces[c] = d.faces[c]!.map((n, i) => num(n, 0, 20, t('{die}: Seiten mit {n} Augen', { die: name, n: i + 1 })));
        const cells = faces[c]!.map((input) => h('td', {}, input));
        let a: Node = document.createTextNode(t('immer'));
        let df: Node = document.createTextNode(t('immer'));
        if (c > 0) {
          attack[c - 1] = num(d.attack[c - 1] ?? 0, 0, 999, t('{die}: Angreifer ab Armeen', { die: name }));
          defense[c - 1] = num(d.defense[c - 1] ?? 0, 0, 999, t('{die}: Verteidiger ab Armeen', { die: name }));
          a = attack[c - 1]!;
          df = defense[c - 1]!;
        }
        damage[c] = num(d.damage?.[c] ?? c + 1, 1, 20, t('{die}: Verluste pro Vergleich', { die: name }));
        return h('tr', {}, h('th', {}, h('span', { class: diceClass(c) }, ''), ' ', name), ...cells, h('td', {}, a), h('td', {}, df), h('td', {}, damage[c]!));
      }),
    );
  };
  fill(start);
  const el = h(
    'fieldset',
    { class: 'setting dice-editor' },
    h('legend', {}, t('Farbwürfel (gilt ab der nächsten Partie)')),
    h(
      'div',
      { class: 'scroll' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, h('th', {}, t('Farbe')), ...[1, 2, 3, 4, 5, 6].map((p) => h('th', {}, t('{n}er', { n: p }))), h('th', {}, t('Angriff ab')), h('th', {}, t('Verteidigung ab')), h('th', {}, t('Verlust')))),
        body,
      ),
    ),
    h('small', { class: 'hint' }, t('Zahlen unter 1er bis 6er = wie viele Seiten des Würfels dieses Auge zeigen (Standard: 12 Seiten). Jede angreifende Armee (jedes Startgebiet) würfelt einen eigenen Würfel nach ihrer Armeezahl gegen den Würfel des Verteidigers; Gleichstand gewinnt der Angreifer. Wer einen Vergleich verliert, büßt so viele Armeen ein, wie „Verlust“ beim schwächsten Würfel des Wurfs angibt. 0 bei „ab“ = diese Farbe gibt es nicht.')),
    h('button', { type: 'button', onclick: () => fill(defaultDice()) }, t('Standardtabelle')),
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
        status.textContent = res.ok ? t('Gespeichert. Gilt ab der nächsten Phase bzw. dem nächsten Wurf, bis zum Neustart des Servers.') : (data.error ? tServer(data.error) : t('Speichern fehlgeschlagen.'));
      },
    },
    ...SETTING_FIELDS.map((f) => {
      const input = h('input', { type: 'number', min: String(f.min), max: String(f.max), value: String(current[f.key]), required: true });
      inputs.set(f.key, input);
      return h('label', { class: 'setting' }, h('span', {}, f.label), input, h('small', { class: 'hint' }, f.hint));
    }),
    (() => {
      const box = h('input', { type: 'checkbox' });
      box.checked = current.allowBlitz ?? true;
      flags.set('allowBlitz', box);
      return h('label', { class: 'setting flag' }, h('span', {}, box, ' ', t('„Durchkämpfen“ erlauben')), h('small', { class: 'hint' }, t('Aus: Der Angreifer kann einen Kampf nicht mehr in einem Zug auswürfeln, jeder Wurf braucht den Würfeln-Knopf (oder das automatische Würfeln).')));
    })(),
    h(
      'fieldset',
      { class: 'setting' },
      h('legend', {}, t('Spielvarianten, die der Gastgeber wählen darf')),
      ...VARIANT_FIELDS.map((f) => {
        const box = h('input', { type: 'checkbox' });
        box.checked = current[f.key];
        flags.set(f.key, box);
        return h('label', { class: 'flag' }, box, ' ', f.label);
      }),
      h('small', { class: 'hint' }, t('Weltherrschaft ist immer möglich. Das Rundenlimit stellt der Gastgeber in der Lobby ein. KI-Gegner setzt der Gastgeber auf freie Plätze.')),
    ),
    dice.el,
    h('button', { type: 'submit', class: 'primary' }, t('Speichern')),
    status,
  );
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, t('Regelwerte')),
    form,
    h('p', { class: 'soon' }, t('Startarmeen und Kartenwerte kommen in einer späteren Version. Ton und Sprecher stellt jeder selbst im Einstellungsdialog ein.')),
  );
}

const PASSWORD_KEY = 'risilanko.admin';
const adminHeaders = (extra: Record<string, string> = {}) => ({ 'X-Admin-Password': sessionStorage.getItem(PASSWORD_KEY) ?? '', ...extra });
const AUDIO_ACCEPT = 'audio/*,.mp3,.ogg,.opus,.m4a,.aac,.flac,.wav,.webm';

function megabytes(n: number): string {
  if (n < 1 << 20) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1 << 20)).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
}

async function errorText(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data.error) return tServer(data.error);
  } catch {
    // keine JSON-Antwort
  }
  return t('Server antwortet mit {n}.', { n: res.status });
}

/** Eigene Musik: hochladen, umbenennen, anhören, löschen. */
function musicPanel(m: MusicAdmin): HTMLElement {
  const status = h('p', { class: 'hint', role: 'status' });
  const fail = (msg: string) => {
    status.className = 'error';
    status.textContent = msg;
  };
  const reload = () => login(sessionStorage.getItem(PASSWORD_KEY) ?? '');
  if (!m.enabled) {
    return h('section', { class: 'panel' }, h('h2', {}, t('Musik')), h('p', { class: 'hint' }, t('Eigene Musik ist aus, weil kein Musikordner eingerichtet ist (RISILANKO_MUSIC_DIR).')));
  }

  const files = h('input', { type: 'file', multiple: true, accept: AUDIO_ACCEPT, 'aria-label': t('Musikdateien') });
  const button = h('button', { type: 'submit', class: 'primary' }, t('Hochladen'));
  const upload = async (list: File[]) => {
    button.disabled = true;
    let done = 0;
    const errors: string[] = [];
    for (const f of list) {
      status.className = 'hint';
      status.textContent = t('Lade {name} hoch ({i} von {n}) …', { name: f.name, i: done + errors.length + 1, n: list.length });
      if (f.size > m.maxTrackMB * (1 << 20)) {
        errors.push(`${f.name}: ${t('Die Datei ist zu groß (höchstens {n} MB).', { n: m.maxTrackMB })}`);
        continue;
      }
      const body = new FormData();
      body.append('file', f, f.name);
      try {
        const res = await fetch('/api/admin/music', { method: 'POST', headers: adminHeaders(), body });
        if (res.ok) done++;
        else errors.push(`${f.name}: ${await errorText(res)}`);
      } catch {
        errors.push(`${f.name}: ${t('Hochladen fehlgeschlagen.')}`);
      }
    }
    button.disabled = false;
    if (errors.length === 0) {
      await reload();
      return;
    }
    if (done > 0) await reload();
    // Nach dem Neuaufbau steht die Statuszeile im neuen Panel.
    const target = document.querySelector<HTMLElement>('#music-status') ?? status;
    target.className = 'error';
    target.replaceChildren(...errors.flatMap((e, i) => (i ? [h('br'), e] : [e])));
  };

  // Siegesmusik: genau ein Stück oder keins.
  const setVictory = async (id: string) => {
    const res = await fetch('/api/admin/music-settings', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ victory: id }),
    });
    if (!res.ok) return fail(await errorText(res));
    status.className = 'hint';
    status.textContent = id ? t('Siegesmusik gespeichert.') : t('Keine Siegesmusik.');
  };
  const victoryRadio = (id: string, label: string) => {
    const r = h('input', { type: 'radio', name: 'victory', value: id, 'aria-label': label });
    r.checked = m.victory === id;
    r.addEventListener('change', () => {
      if (r.checked) void setVictory(id);
    });
    return r;
  };

  const rows = m.tracks.map((tr) => {
    const title = h('input', { type: 'text', value: tr.title, maxlength: '80', 'aria-label': t('Titel') });
    title.addEventListener('change', async () => {
      const res = await fetch(`/api/admin/music/${encodeURIComponent(tr.id)}`, {
        method: 'PATCH',
        headers: adminHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: title.value }),
      });
      if (!res.ok) return fail(await errorText(res));
      title.value = ((await res.json()) as MusicTrack).title;
      status.className = 'hint';
      status.textContent = t('Titel gespeichert.');
    });
    const player = h('audio', { controls: true, preload: 'none', src: `/music/${encodeURIComponent(tr.id)}` });
    const del = h('button', {
      type: 'button',
      class: 'text',
      onclick: async () => {
        if (!window.confirm(t('„{name}“ löschen?', { name: tr.title }))) return;
        const res = await fetch(`/api/admin/music/${encodeURIComponent(tr.id)}`, { method: 'DELETE', headers: adminHeaders() });
        if (!res.ok) return fail(await errorText(res));
        await reload();
      },
    }, t('Löschen'));
    return h('tr', {}, h('td', {}, title), h('td', {}, player), h('td', { class: 'center' }, victoryRadio(tr.id, t('Siegesmusik: {name}', { name: tr.title }))), h('td', { class: 'num' }, megabytes(tr.size)), h('td', {}, del));
  });

  const builtin = h('input', { type: 'checkbox' });
  builtin.checked = m.builtin;
  builtin.disabled = m.tracks.length === 0;
  builtin.addEventListener('change', async () => {
    const res = await fetch('/api/admin/music-settings', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ builtin: builtin.checked }),
    });
    if (!res.ok) {
      builtin.checked = !builtin.checked;
      return fail(await errorText(res));
    }
    status.className = 'hint';
    status.textContent = t('Gespeichert.');
  });

  const drop = h(
    'form',
    {
      class: 'music-upload',
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (files.files?.length) void upload([...files.files]);
      },
    },
    h('span', {}, t('Dateien wählen oder hierher ziehen:')),
    files,
    button,
  );
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('drag');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('drag');
    const list = [...(e.dataTransfer?.files ?? [])];
    if (list.length) void upload(list);
  });
  status.id = 'music-status';

  return h(
    'section',
    { class: 'panel music-admin' },
    h('h2', {}, t('Musik')),
    h('p', { class: 'hint' }, t('Eigene Stücke laufen während der Partie bei allen, die Musik eingeschaltet haben, in zufälliger Reihenfolge. Ein Stück lässt sich als Siegesmusik fürs Partieende wählen. Ohne eigene Stücke spielt der eingebaute Marsch. Erlaubt sind MP3, OGG, Opus, M4A, AAC, FLAC, WAV und WebM bis {n} MB je Datei. Bitte nur Musik hochladen, die ihr verwenden dürft.', { n: m.maxTrackMB })),
    m.tracks.length === 0
      ? h('p', { class: 'hint' }, t('Noch keine eigenen Stücke.'))
      : h(
          'div',
          { class: 'scroll' },
          h('table', { class: 'music-table' }, h('thead', {}, h('tr', {}, h('th', {}, t('Titel')), h('th', {}, t('Anhören')), h('th', { class: 'center' }, t('Siegesmusik')), h('th', {}, t('Größe')), h('th', {}))), h('tbody', {}, ...rows)),
        ),
    m.tracks.length === 0 ? '' : h('label', { class: 'flag' }, victoryRadio('', t('Keine Siegesmusik')), ' ', t('Keine Siegesmusik')),
    m.tracks.length === 0 ? '' : h('small', { class: 'hint' }, t('Die Siegesmusik läuft einmal am Ende der Partie, wenn der Sieger feststeht, und nicht in der normalen Wiedergabeliste.')),
    h('label', { class: 'flag' }, builtin, ' ', t('Eingebauten Marsch zwischen den eigenen Stücken mitspielen')),
    drop,
    h('small', { class: 'hint' }, t('Belegt: {used} von {limit}. Die Stücke liegen im Musikordner des Servers und bleiben nach einem Neustart erhalten.', { used: megabytes(m.usedBytes), limit: megabytes(m.limitBytes) })),
    status,
  );
}

async function fetchOverview(password: string): Promise<Overview> {
  const res = await fetch('/api/admin/overview', { headers: { 'X-Admin-Password': password } });
  if (res.status === 401) throw new Error(t('Falsches Admin-Passwort.'));
  if (!res.ok) throw new Error(t('Server antwortet mit {n}.', { n: res.status }));
  return (await res.json()) as Overview;
}

function renderLogin(error = ''): void {
  const input = h('input', { type: 'password', placeholder: t('Admin-Passwort'), 'aria-label': t('Admin-Passwort'), autofocus: true });
  $('#app').replaceChildren(
    h(
      'section',
      { class: 'join panel' },
      h('h2', {}, t('Admin-Panel')),
      h('p', { class: 'hint' }, t('Das Passwort wird beim Start des Containers über RISILANKO_ADMIN_PASSWORD gesetzt.')),
      h(
        'form',
        {
          onsubmit: (e: Event) => {
            e.preventDefault();
            void login(input.value);
          },
        },
        input,
        h('button', { type: 'submit' }, t('Anmelden')),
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
  return h('section', { class: 'panel placeholder' }, h('h2', {}, title), h('p', { class: 'hint' }, text), h('p', { class: 'soon' }, t('Kommt in einer späteren Version.')));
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
    h('p', { class: 'hint' }, t('{a} von {b} Plätzen, {c} Zuschauer. ', { a: seated.length, b: s.lobby.seats.length, c: s.lobby.spectators.length }), s.game ? t('Partie läuft: Runde {n}, Karte {map}.', { n: s.game.round, map: s.game.mapId }) : t('Keine Partie läuft.')),
    seated.length > 0 ? h('p', {}, seated.map((x) => `${x!.name}${x!.connected ? '' : t(' (getrennt)')}`).join(', ')) : '',
    h(
      'div',
      { class: 'row' },
      s.game ? h('button', { onclick: () => void adminAction('POST', `${base}/end-game`, t('Partie in „{name}“ für alle beenden?', { name: s.name })) }, t('Partie beenden')) : '',
      h('button', { class: 'text', onclick: () => void adminAction('DELETE', base, t('Session „{name}“ schließen? Alle Verbundenen fliegen raus.', { name: s.name })) }, t('Session schließen')),
    ),
  );
}

/** Interner Modus: Server-Passwort setzen, ändern oder entfernen. */
function internalPanel(active: boolean): HTMLElement {
  const input = h('input', { type: 'password', maxlength: '64', placeholder: active ? t('Neues Server-Passwort') : t('Server-Passwort'), 'aria-label': t('Server-Passwort'), autocomplete: 'new-password' });
  const status = h('p', { class: 'hint' });
  const save = async (password: string) => {
    const pw = sessionStorage.getItem(PASSWORD_KEY) ?? '';
    const res = await fetch('/api/admin/server-password', { method: 'POST', headers: { 'X-Admin-Password': pw, 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
    if (!res.ok) {
      status.className = 'error';
      status.textContent = tServer(((await res.json()) as { error?: string }).error ?? '') || t('Speichern fehlgeschlagen.');
      return;
    }
    await login(pw);
  };
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, t('Interner Modus')),
    h('p', {}, active ? t('Aktiv: Startseite und Sessions nur mit Server-Passwort.') : t('Aus: Jeder im Netz sieht die Startseite.')),
    h('p', { class: 'hint' }, t('Wer das Passwort einmal eingibt, bleibt 30 Tage angemeldet. Ein neues Passwort meldet alle Geräte ab; wer gerade in einer Session ist, bleibt verbunden. Gilt bis zum Neustart, dauerhaft über RISILANKO_SERVER_PASSWORD.')),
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
      h('button', { type: 'submit', class: 'primary' }, active ? t('Ändern') : t('Einschalten')),
      active ? h('button', { type: 'button', class: 'text', onclick: () => { if (window.confirm(t('Internen Modus ausschalten? Dann ist der Server für alle im Netz offen.'))) void save(''); } }, t('Ausschalten')) : '',
    ),
    status,
  );
}

function leaderboardPanel(lb: Leaderboard): HTMLElement {
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, t('Rangliste des Abends')),
    h('p', { class: 'hint' }, t('Zählt alle entschiedenen Partien aller Sessions; Feldherren werden am Namen erkannt. Die Liste liegt im Datenordner des Servers (RISILANKO_DATA_DIR) und übersteht Neustarts.')),
    leaderboardContent(lb, { compact: true }),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        { type: 'button', disabled: !lb.games, onclick: () => void adminAction('DELETE', '/api/admin/leaderboard', t('Rangliste leeren und einen neuen Abend beginnen?')) },
        t('Neuer Abend: Rangliste leeren'),
      ),
    ),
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
        h('h2', {}, t('Karten')),
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, h('th', {}, t('Name')), h('th', {}, 'id'), h('th', {}, t('Gebiete')), h('th', {}, t('Spieler')))),
          h('tbody', {}, ...o.maps.map((m) => h('tr', {}, h('td', {}, m.name), h('td', {}, h('code', {}, m.id)), h('td', {}, String(m.territoryCount)), h('td', {}, t('bis {n}', { n: m.maxPlayers }))))),
        ),
        o.rejectedMaps.length > 0 &&
          h(
            'div',
            { class: 'rejected' },
            h('h3', {}, t('Abgelehnte Kartenordner')),
            ...o.rejectedMaps.map((r) => h('details', {}, h('summary', {}, r.folder), h('ul', {}, ...r.problems.map((p) => h('li', {}, p))))),
          ),
        h('p', { class: 'soon' }, t('Hochladen, Aktivieren und Karteneditor kommen in einer späteren Version.')),
      ),
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, t('Sessions ({n} von höchstens {max})', { n: o.sessions.length, max: o.maxSessions })),
        o.sessions.length === 0 ? h('p', { class: 'hint' }, t('Keine Session offen.')) : h('ul', { class: 'admin-sessions' }, ...o.sessions.map(sessionRow)),
        h('p', { class: 'hint' }, t('Leere Sessions verschwinden nach einer Weile von selbst.')),
      ),
      internalPanel(o.internal),
      leaderboardPanel(o.leaderboard),
      placeholder(t('Spielvarianten'), t('Weltherrschaft, Rundenlimit, Mission und Team ein- und ausschalten, Missionsliste bearbeiten.')),
      settingsPanel(o.settings),
      placeholder(t('Voreinstellungen'), t('Kombinationen als Preset speichern, zum Beispiel „Schnelle Runde“ oder „Langer Abend“.')),
      musicPanel(o.music),
    ),
  );
}

const footerLink = document.querySelector('.footer a');
if (footerLink) footerLink.textContent = t('Zur Lobby');

const saved = sessionStorage.getItem(PASSWORD_KEY);
if (saved) void login(saved);
else renderLogin();
