import { changeText, type Difference, differences, FORM_PAGES, type GameSettings, type Settings } from './adminfields.ts';
import { adminHeaders, askName, confirmAction, notify, report, send } from './adminui.ts';
import { h } from './dom.ts';
import { localName, t, tn } from './i18n.ts';
import { hallContent, leaderboardContent } from './leaderboard.ts';
import type { MapSummary } from './map.ts';
import type { HallOfFame, Leaderboard, LobbyState, SessionInfo } from './protocol.ts';

/** Die Seiten des Admin-Panels, die keine reinen Einstellungsseiten sind. */

interface AdminMap extends MapSummary {
  enabled: boolean;
  uploaded: boolean;
  default: boolean;
  inUse: boolean;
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

export interface Preset {
  id: string;
  name: string;
  builtin?: boolean;
  settings: GameSettings;
}

export interface Overview {
  maps: AdminMap[];
  rejectedMaps: { folder: string; problems: string[] }[];
  /** Hochladen möglich (Datenordner vorhanden) */
  mapUploads: boolean;
  presets: Preset[];
  /** Zuletzt geladene oder gespeicherte Voreinstellung */
  activePreset: string;
  sessions: AdminSession[];
  maxSessions: number;
  internal: boolean;
  settings: Settings;
  music: MusicAdmin;
  leaderboard: Leaderboard;
  hallOfFame: HallOfFame;
}

/** Lädt den Stand neu und zeichnet die offene Seite. */
export type Refresh = () => Promise<void>;

const AUDIO_ACCEPT = 'audio/*,.mp3,.ogg,.opus,.m4a,.aac,.flac,.wav,.webm';

/** Namen der eingebauten Voreinstellungen kommen deutsch vom Server. */
const PRESET_NAMES: Record<string, string> = { standard: t('Standard'), schnell: t('Schnelle Runde'), lang: t('Langer Abend') };
export const presetName = (p: Preset): string => (p.builtin ? (PRESET_NAMES[p.id] ?? p.name) : p.name);
export const activePreset = (o: Overview): Preset => o.presets.find((p) => p.id === o.activePreset) ?? o.presets[0]!;

const section = (title: string, ...children: (Node | string)[]) => h('section', { class: 'panel adm-section' }, title ? h('h3', {}, title) : '', ...children);
const hint = (text: string) => h('p', { class: 'hint' }, text);

/** Ruft die Schnittstelle auf, meldet das Ergebnis und lädt neu. */
async function act(refresh: Refresh, method: string, url: string, okText: string, body?: unknown): Promise<void> {
  const ok = report(await send(method, url, body), okText);
  if (ok) await refresh();
}

// ---- Sessions ----

export function sessionsPage(o: Overview, refresh: Refresh): HTMLElement[] {
  if (o.sessions.length === 0) return [section('', h('p', { class: 'adm-empty' }, t('Keine Session offen.')), hint(t('Neue Sessions öffnen die Spieler auf der Startseite.')))];
  return [h('ul', { class: 'admin-sessions' }, ...o.sessions.map((s) => sessionCard(o, s, refresh)))];
}

function sessionCard(o: Overview, s: AdminSession, refresh: Refresh): HTMLElement {
  const seated = s.lobby.seats.filter((x) => x !== null);
  const names = seated.map((x) => x.name).join(', ');
  const base = `/api/admin/sessions/${encodeURIComponent(s.id)}`;
  const map = o.maps.find((m) => m.id === s.game?.mapId);
  const resume = t('Der zuletzt gespeicherte Stand bleibt in der Lobby unter „Gespeicherte Partien“.');
  const endGame = async () => {
    const who = names ? t('{names} kehren in die Lobby zurück.', { names }) : t('Alle kehren in die Lobby zurück.');
    if (await confirmAction(t('Partie in „{name}“ beenden?', { name: s.name }), [who, resume], t('Partie beenden'))) await act(refresh, 'POST', `${base}/end-game`, t('Partie in „{name}“ beendet.', { name: s.name }));
  };
  const close = async () => {
    const body = [seated.length + s.lobby.spectators.length > 0 ? t('Alle Verbundenen fliegen raus, und der Link funktioniert nicht mehr.') : t('Der Link zur Session funktioniert danach nicht mehr.')];
    if (s.game) body.push(resume);
    if (await confirmAction(t('Session „{name}“ schließen?', { name: s.name }), body, t('Session schließen'))) await act(refresh, 'DELETE', base, t('Session „{name}“ geschlossen.', { name: s.name }));
  };
  return h(
    'li',
    { class: 'panel admin-session' },
    h(
      'div',
      { class: 'admin-session-head' },
      h('h3', {}, s.locked ? '🔒 ' : '', s.name),
      h('span', { class: `adm-chip${s.game ? ' on' : ''}` }, s.game ? t('Runde {n}', { n: s.game.round }) : t('In der Lobby')),
      h('a', { href: `/s/${s.id}` }, `/s/${s.id}`),
    ),
    h('p', { class: 'hint' }, [t('{a} von {b} Plätzen', { a: seated.length, b: s.lobby.seats.length }), t('{n} Zuschauer', { n: s.lobby.spectators.length }), ...(s.game ? [t('Karte {map}', { map: map ? localName(map) : s.game.mapId })] : [])].join(' · ')),
    seated.length > 0 ? h('p', {}, seated.map((x) => `${x.name}${x.connected ? '' : t(' (getrennt)')}`).join(', ')) : '',
    h(
      'div',
      { class: 'row' },
      s.game ? h('button', { type: 'button', onclick: () => void endGame() }, t('Partie beenden')) : '',
      h('button', { type: 'button', class: 'text', onclick: () => void close() }, t('Session schließen')),
    ),
  );
}

// ---- Ranglisten ----

export function leaderboardPage(o: Overview, refresh: Refresh): HTMLElement[] {
  const reset = async () => {
    const ok = await confirmAction(
      t('Neuen Abend beginnen?'),
      [t('Die Rangliste des Abends wird geleert.'), t('Die Titel „Feldherr des Abends“ und „Rambo des Abends“ wandern vorher in die ewige Bestenliste.')],
      t('Neuen Abend beginnen'),
    );
    if (ok) await act(refresh, 'DELETE', '/api/admin/leaderboard', t('Neuer Abend, die Rangliste ist leer.'));
  };
  return [section('', leaderboardContent(o.leaderboard), h('div', { class: 'row adm-actions' }, h('button', { type: 'button', disabled: !o.leaderboard.games, onclick: () => void reset() }, t('Neuen Abend beginnen'))))];
}

export function hallPage(o: Overview, refresh: Refresh): HTMLElement[] {
  const reset = async () => {
    const hf = o.hallOfFame;
    const ok = await confirmAction(
      t('Ewige Bestenliste löschen?'),
      [t('Alle Siege, Titel und Lieblingskarten aus {n} Partien verschwinden. Das lässt sich nicht rückgängig machen.', { n: hf.games })],
      t('Endgültig löschen'),
      t('löschen'),
    );
    if (ok) await act(refresh, 'DELETE', '/api/admin/halloffame', t('Ewige Bestenliste gelöscht.'));
  };
  return [section('', hallContent(o.hallOfFame), h('div', { class: 'row adm-actions' }, h('button', { type: 'button', class: 'text', disabled: !o.hallOfFame.games, onclick: () => void reset() }, t('Ewige Bestenliste löschen'))))];
}

// ---- Voreinstellungen ----

function changeList(list: Difference[], link = false): HTMLElement {
  return h(
    'ul',
    { class: 'adm-changes' },
    ...list.map((d) => {
      const name = `${FORM_PAGES[d.page].title}: ${d.field.label}`;
      return h('li', {}, link ? h('a', { href: `#${d.page}` }, name) : h('span', {}, name), h('span', { class: 'adm-change' }, changeText(d)));
    }),
  );
}

export function presetsPage(o: Overview, refresh: Refresh): HTMLElement[] {
  const active = activePreset(o);
  const deviations = differences(active.settings, o.settings);
  const url = (p: Preset) => `/api/admin/presets/${encodeURIComponent(p.id)}`;

  const load = async (p: Preset) => {
    const name = presetName(p);
    const list = differences(o.settings, p.settings);
    const body = list.length > 0 ? [tn(list.length, 'Diese Einstellung ändert sich:', 'Diese {n} Einstellungen ändern sich:'), changeList(list), t('Zeiten gelten sofort, Regeln ab der nächsten Partie.')] : [t('Alle Einstellungen stimmen schon damit überein.')];
    if (await confirmAction(t('„{name}“ laden?', { name }), body, t('Laden'))) await act(refresh, 'POST', `${url(p)}/apply`, t('„{name}“ geladen.', { name }));
  };
  const rename = async (p: Preset) => {
    const name = await askName(t('Voreinstellung umbenennen'), '', p.name, t('Umbenennen'));
    if (name) await act(refresh, 'POST', '/api/admin/presets', t('Name gespeichert.'), { id: p.id, name });
  };
  const overwrite = async (p: Preset) => {
    const list = differences(p.settings, o.settings);
    const body = list.length > 0 ? [t('Sie bekommt die aktuellen Einstellungen:'), changeList(list)] : [t('Alle Einstellungen stimmen schon damit überein.')];
    if (await confirmAction(t('„{name}“ überschreiben?', { name: p.name }), body, t('Überschreiben'))) await act(refresh, 'POST', '/api/admin/presets', t('„{name}“ überschrieben.', { name: p.name }), { id: p.id, name: p.name, update: true });
  };
  const remove = async (p: Preset) => {
    if (await confirmAction(t('„{name}“ löschen?', { name: p.name }), [t('Die aktuellen Einstellungen des Servers bleiben, wie sie sind.')], t('Löschen'))) await act(refresh, 'DELETE', url(p), t('„{name}“ gelöscht.', { name: p.name }));
  };
  const create = async () => {
    const name = await askName(t('Aktuellen Stand speichern'), t('Die neue Voreinstellung merkt sich Varianten, Missionen, Regeln, Zeiten und Würfel.'), '', t('Speichern'));
    if (name) await act(refresh, 'POST', '/api/admin/presets', t('„{name}“ gespeichert.', { name }), { name });
  };

  return [
    section(
      t('Aktiv: {name}', { name: presetName(active) }),
      deviations.length === 0 ? hint(t('Alle Einstellungen entsprechen dieser Voreinstellung.')) : hint(tn(deviations.length, 'Eine Einstellung weicht davon ab:', '{n} Einstellungen weichen davon ab:')),
      deviations.length > 0 ? changeList(deviations, true) : '',
      h('div', { class: 'row adm-actions' }, deviations.length > 0 ? h('button', { type: 'button', onclick: () => void load(active) }, t('Abweichungen zurücksetzen')) : '', h('button', { type: 'button', class: deviations.length > 0 ? 'primary' : '', onclick: () => void create() }, t('Als neue Voreinstellung speichern'))),
    ),
    section(
      t('Alle Voreinstellungen'),
      h(
        'ul',
        { class: 'adm-list' },
        ...o.presets.map((p) =>
          h(
            'li',
            { 'data-preset': p.id },
            h('span', { class: 'adm-list-name' }, h('b', {}, presetName(p)), p.id === active.id ? h('span', { class: 'adm-chip on' }, t('aktiv')) : '', p.builtin ? h('span', { class: 'hint' }, t('eingebaut')) : ''),
            h(
              'span',
              { class: 'row' },
              p.builtin ? '' : h('button', { type: 'button', class: 'text', onclick: () => void rename(p) }, t('Umbenennen')),
              p.builtin ? '' : h('button', { type: 'button', class: 'text', onclick: () => void overwrite(p) }, t('Überschreiben')),
              p.builtin ? '' : h('button', { type: 'button', class: 'text', onclick: () => void remove(p) }, t('Löschen')),
              h('button', { type: 'button', onclick: () => void load(p) }, t('Laden')),
            ),
          ),
        ),
      ),
    ),
  ];
}

// ---- Karten ----

/** Vorschaubilder je Karte, damit ein Neuzeichnen sie nicht erneut lädt. */
const thumbs = new Map<string, Promise<string>>();
function thumb(id: string): Promise<string> {
  let p = thumbs.get(id);
  if (!p) {
    p = fetch(`/api/admin/maps/${encodeURIComponent(id)}/map.svg`, { headers: adminHeaders() }).then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : ''));
    thumbs.set(id, p);
    p.catch(() => thumbs.delete(id));
  }
  return p;
}

export function mapsPage(o: Overview, refresh: Refresh): HTMLElement[] {
  const patch = async (m: AdminMap, body: { enabled?: boolean; default?: boolean }, okText: string) => {
    report(await send('PATCH', `/api/admin/maps/${encodeURIComponent(m.id)}`, body), okText);
    await refresh();
  };
  const rows = o.maps.map((m) => {
    const name = localName(m);
    const preview = h('img', { class: 'map-thumb', alt: '', width: '96', height: '54' });
    void thumb(m.id).then((src) => { if (src) preview.src = src; }).catch(() => {});
    const enabled = h('input', { type: 'checkbox', 'aria-label': t('{name} freigeben', { name }) });
    enabled.checked = m.enabled;
    enabled.disabled = m.default || (m.inUse && m.enabled);
    enabled.addEventListener('change', () => void patch(m, { enabled: enabled.checked }, enabled.checked ? t('{name} ist freigegeben.', { name }) : t('{name} ist gesperrt.', { name })));
    const def = h('input', { type: 'radio', name: 'default-map', 'aria-label': t('{name} als Standardkarte', { name }) });
    def.checked = m.default;
    def.disabled = !m.enabled;
    def.addEventListener('change', () => void patch(m, { default: true }, t('{name} ist die Standardkarte.', { name })));
    const remove = async () => {
      if (!(await confirmAction(t('Karte „{name}“ löschen?', { name }), [t('Die hochgeladene Karte wird vom Server entfernt. Zum Wiederherstellen musst du sie neu hochladen.')], t('Karte löschen')))) return;
      thumbs.delete(m.id);
      await act(refresh, 'DELETE', `/api/admin/maps/${encodeURIComponent(m.id)}`, t('Karte „{name}“ gelöscht.', { name }));
    };
    // Warum ein Schalter gesperrt ist, steht sichtbar beim Namen.
    const note = [m.uploaded ? '' : t('eingebaut'), m.default ? t('Standardkarte, immer freigegeben') : '', m.inUse ? t('wird gerade gespielt') : ''].filter(Boolean).join(' · ');
    return h(
      'tr',
      {},
      h('td', {}, preview),
      h('td', {}, h('b', {}, name), note ? h('small', { class: 'hint adm-note' }, note) : ''),
      h('td', { class: 'num' }, String(m.territoryCount)),
      h('td', { class: 'num' }, String(m.maxPlayers)),
      h('td', { class: 'center' }, enabled),
      h('td', { class: 'center' }, def),
      h('td', {}, h('span', { class: 'row' }, h('a', { href: `/admin/editor?map=${encodeURIComponent(m.id)}` }, t('Bearbeiten')), m.uploaded ? h('button', { type: 'button', class: 'text', disabled: m.inUse || m.default, onclick: () => void remove() }, t('Löschen')) : '')),
    );
  });

  const file = h('input', { type: 'file', accept: '.zip,application/zip', 'aria-label': t('Kartenarchiv (ZIP)') });
  const button = h('button', { type: 'submit', class: 'primary' }, t('Hochladen'));
  const upload = h(
    'form',
    {
      class: 'music-upload',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const f = file.files?.[0];
        if (!f) return notify(t('Bitte zuerst eine Datei wählen.'), 'error');
        const body = new FormData();
        body.append('file', f, f.name);
        button.disabled = true;
        notify(t('Lade {name} hoch …', { name: f.name }));
        const error = await send('POST', '/api/admin/maps', body);
        button.disabled = false;
        if (report(error, t('Karte hochgeladen.'))) await refresh();
      },
    },
    file,
    button,
  );
  return [
    h(
      'section',
      { class: 'panel adm-section maps-admin' },
      h('h3', {}, t('Vorhandene Karten')),
      hint(t('Freigegebene Karten kann der Gastgeber wählen. Neue Sessions starten mit der Standardkarte.')),
      h(
        'div',
        { class: 'scroll' },
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, h('th', {}, t('Vorschau')), h('th', {}, t('Name')), h('th', { class: 'num' }, t('Gebiete')), h('th', { class: 'num' }, t('Plätze')), h('th', { class: 'center' }, t('Freigegeben')), h('th', { class: 'center' }, t('Standard')), h('th', {}))),
          h('tbody', {}, ...rows),
        ),
      ),
      o.rejectedMaps.length > 0
        ? h('div', { class: 'rejected' }, h('h3', {}, t('Abgelehnte Kartenordner')), ...o.rejectedMaps.map((r) => h('details', {}, h('summary', {}, r.folder), h('ul', {}, ...r.problems.map((p) => h('li', {}, p))))))
        : '',
    ),
    section(
      t('Neue Karte'),
      hint(t('Im Karteneditor aus einer SVG-Grafik anlegen oder als ZIP mit map.json und map.svg hochladen (höchstens 10 MB).')),
      h('p', {}, h('a', { href: '/admin/editor', class: 'button-link' }, t('Karteneditor öffnen'))),
      o.mapUploads ? upload : hint(t('Hochladen ist aus, weil kein Datenordner eingerichtet ist (RISILANKO_DATA_DIR).')),
    ),
  ];
}

// ---- Musik ----

function megabytes(n: number): string {
  if (n < 1 << 20) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1 << 20)).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
}

export function musicPage(o: Overview, refresh: Refresh): HTMLElement[] {
  const m = o.music;
  if (!m.enabled) return [section('', hint(t('Eigene Musik ist aus, weil kein Musikordner eingerichtet ist (RISILANKO_MUSIC_DIR).')))];

  const files = h('input', { type: 'file', multiple: true, accept: AUDIO_ACCEPT, 'aria-label': t('Musikdateien') });
  const button = h('button', { type: 'submit', class: 'primary' }, t('Hochladen'));
  const upload = async (list: File[]) => {
    button.disabled = true;
    let done = 0;
    const errors: string[] = [];
    for (const [i, f] of list.entries()) {
      notify(t('Lade {name} hoch ({i} von {n}) …', { name: f.name, i: i + 1, n: list.length }));
      if (f.size > m.maxTrackMB * (1 << 20)) {
        errors.push(`${f.name}: ${t('Die Datei ist zu groß (höchstens {n} MB).', { n: m.maxTrackMB })}`);
        continue;
      }
      const body = new FormData();
      body.append('file', f, f.name);
      const error = await send('POST', '/api/admin/music', body);
      if (error) errors.push(`${f.name}: ${error}`);
      else done++;
    }
    button.disabled = false;
    if (errors.length > 0) notify(errors, 'error');
    else notify(tn(done, 'Ein Stück hochgeladen.', '{n} Stücke hochgeladen.'));
    if (done > 0) await refresh();
  };

  const settings = (body: unknown, okText: string) => send('POST', '/api/admin/music-settings', body).then((e) => report(e, okText));
  const victoryRadio = (id: string, label: string) => {
    const r = h('input', { type: 'radio', name: 'victory', value: id, 'aria-label': label });
    r.checked = m.victory === id;
    r.addEventListener('change', async () => {
      if (!(await settings({ victory: id }, id ? t('Siegesmusik gespeichert.') : t('Keine Siegesmusik.')))) await refresh();
      else m.victory = id;
    });
    return r;
  };
  const rows = m.tracks.map((tr) => {
    const url = `/api/admin/music/${encodeURIComponent(tr.id)}`;
    const title = h('input', { type: 'text', value: tr.title, maxlength: '80', 'aria-label': t('Titel') });
    title.addEventListener('change', async () => {
      if (report(await send('PATCH', url, { title: title.value }), t('Titel gespeichert.'))) tr.title = title.value;
      else title.value = tr.title;
    });
    const remove = async () => {
      if (await confirmAction(t('„{name}“ löschen?', { name: tr.title }), [t('Die Datei wird vom Server entfernt.')], t('Stück löschen'))) await act(refresh, 'DELETE', url, t('„{name}“ gelöscht.', { name: tr.title }));
    };
    return h(
      'tr',
      {},
      h('td', {}, title),
      h('td', {}, h('audio', { controls: true, preload: 'none', src: `/music/${encodeURIComponent(tr.id)}` })),
      h('td', { class: 'center' }, victoryRadio(tr.id, t('Siegesmusik: {name}', { name: tr.title }))),
      h('td', { class: 'num' }, megabytes(tr.size)),
      h('td', {}, h('button', { type: 'button', class: 'text', onclick: () => void remove() }, t('Löschen'))),
    );
  });
  const builtin = h('input', { type: 'checkbox' });
  builtin.checked = m.builtin;
  builtin.addEventListener('change', async () => {
    if (!(await settings({ builtin: builtin.checked }, t('Gespeichert.')))) builtin.checked = !builtin.checked;
  });

  const drop = h(
    'form',
    {
      class: 'music-upload',
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (files.files?.length) void upload([...files.files]);
        else notify(t('Bitte zuerst eine Datei wählen.'), 'error');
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

  return [
    h(
      'section',
      { class: 'panel adm-section music-admin' },
      h('h3', {}, t('Eigene Stücke')),
      ...(m.tracks.length === 0
        ? [hint(t('Noch keine eigenen Stücke. Bis dahin spielt der eingebaute Marsch.'))]
        : [
            hint(t('Die Stücke laufen in zufälliger Reihenfolge. Die Siegesmusik läuft nur einmal, wenn der Sieger feststeht.')),
            h(
              'div',
              { class: 'scroll' },
              h('table', { class: 'music-table' }, h('thead', {}, h('tr', {}, h('th', {}, t('Titel')), h('th', {}, t('Anhören')), h('th', { class: 'center' }, t('Siegesmusik')), h('th', { class: 'num' }, t('Größe')), h('th', {}))), h('tbody', {}, ...rows)),
            ),
            h('label', { class: 'flag' }, victoryRadio('', t('Keine Siegesmusik')), ' ', t('Keine Siegesmusik')),
            h('label', { class: 'flag' }, builtin, ' ', t('Eingebauten Marsch zwischen den eigenen Stücken mitspielen')),
          ]),
    ),
    section(
      t('Hochladen'),
      hint(t('MP3, OGG, Opus, M4A, AAC, FLAC, WAV oder WebM bis {n} MB je Datei. Bitte nur Musik, die ihr verwenden dürft.', { n: m.maxTrackMB })),
      drop,
      hint(t('Belegt: {used} von {limit}.', { used: megabytes(m.usedBytes), limit: megabytes(m.limitBytes) })),
    ),
  ];
}

// ---- Zugang ----

export function accessPage(o: Overview, refresh: Refresh): HTMLElement[] {
  const input = h('input', { type: 'password', maxlength: '64', autocomplete: 'new-password', id: 'server-password' });
  const save = async () => {
    if (!input.value) return notify(t('Bitte ein Passwort eingeben.'), 'error');
    if (o.internal && !(await confirmAction(t('Server-Passwort ändern?'), [t('Alle Geräte werden abgemeldet und brauchen das neue Passwort.'), t('Wer gerade in einer Session ist, bleibt verbunden.')], t('Passwort ändern')))) return;
    await act(refresh, 'POST', '/api/admin/server-password', o.internal ? t('Server-Passwort geändert.') : t('Der Server verlangt jetzt ein Passwort.'), { password: input.value });
  };
  const off = async () => {
    if (await confirmAction(t('Passwortschutz ausschalten?'), [t('Danach sieht jeder im Netz die Startseite und die Sessions.')], t('Ausschalten'))) await act(refresh, 'POST', '/api/admin/server-password', t('Der Server ist offen.'), { password: '' });
  };
  return [
    section(
      o.internal ? t('Passwortschutz ist an') : t('Passwortschutz ist aus'),
      hint(o.internal ? t('Startseite und Sessions gibt es nur mit dem Server-Passwort. Wer es einmal eingibt, bleibt 30 Tage angemeldet.') : t('Jeder im Netz sieht die Startseite und kann Sessions öffnen.')),
      h(
        'form',
        {
          class: 'adm-password',
          onsubmit: (e: Event) => {
            e.preventDefault();
            void save();
          },
        },
        h('label', { for: 'server-password' }, o.internal ? t('Neues Server-Passwort') : t('Server-Passwort')),
        h('div', { class: 'row' }, input, h('button', { type: 'submit', class: 'primary' }, o.internal ? t('Passwort ändern') : t('Einschalten')), o.internal ? h('button', { type: 'button', class: 'text', onclick: () => void off() }, t('Ausschalten')) : ''),
      ),
      hint(t('Gilt bis zum Neustart des Servers, dauerhaft über RISILANKO_SERVER_PASSWORD.')),
    ),
  ];
}
