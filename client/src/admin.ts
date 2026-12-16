import { t, tServer } from './i18n.ts';
import './style.css';
import { $, h } from './dom.ts';
import type { MapSummary } from './map.ts';
import type { HallOfFame, Leaderboard, LobbyState, SessionInfo } from './protocol.ts';
import { hallContent, leaderboardContent } from './leaderboard.ts';
import { DICE_NAMES, defaultDice, diceClass, type DiceRules } from './dice.ts';

interface AdminMap extends MapSummary {
  enabled: boolean;
  uploaded: boolean;
  default: boolean;
  inUse: boolean;
}

interface Overview {
  maps: AdminMap[];
  rejectedMaps: { folder: string; problems: string[] }[];
  /** Hochladen möglich (Datenordner vorhanden) */
  mapUploads: boolean;
  presets: Preset[];
  sessions: AdminSession[];
  maxSessions: number;
  internal: boolean;
  settings: Settings;
  music: MusicAdmin;
  leaderboard: Leaderboard;
  hallOfFame: HallOfFame;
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

interface MissionRules {
  territories: boolean;
  strong: boolean;
  continents: boolean;
  destroy: boolean;
  noMap?: boolean;
  territoryExtra: number;
  strongExtra: number;
  strongArmies: number;
}

interface Rules {
  startArmies: number[];
  setSoldiers: number;
  setRiders: number;
  setCannons: number;
  setMixed: number;
  territoryBonus: number;
  forcedTradeAt: number;
  maxSurges: number;
  minReinforcement: number;
  reinforceCap: number;
  noPacts: boolean;
  secretPacts: boolean;
  missions: MissionRules;
}

interface Settings {
  planSeconds: number;
  placeSeconds: number;
  reinforceSeconds: number;
  moveSeconds: number;
  autoDiceSeconds: number;
  smallBattle: number;
  confirmSeconds: number;
  reviewSeconds: number;
  highlightMs: number;
  stagePauseMs: number;
  allowBlitz: boolean;
  allowRounds: boolean;
  allowMission: boolean;
  allowTeams: boolean;
  allowFog: boolean;
  allowBots: boolean;
  roundMin: number;
  roundMax: number;
  roundDefault: number;
  rules: Rules;
  dice?: DiceRules;
  maxSessions: number;
  sessionIdleMinutes: number;
  lobbyGraceSeconds: number;
}

interface Preset {
  id: string;
  name: string;
  builtin?: boolean;
}

const PASSWORD_KEY = 'risilanko.admin';
const adminHeaders = (extra: Record<string, string> = {}) => ({ 'X-Admin-Password': sessionStorage.getItem(PASSWORD_KEY) ?? '', ...extra });
const AUDIO_ACCEPT = 'audio/*,.mp3,.ogg,.opus,.m4a,.aac,.flac,.wav,.webm';
const reload = () => login(sessionStorage.getItem(PASSWORD_KEY) ?? '');

/** Namen der eingebauten Presets kommen deutsch vom Server. */
const PRESET_NAMES: Record<string, string> = { standard: t('Standard'), schnell: t('Schnelle Runde'), lang: t('Langer Abend') };

function statusLine(): { el: HTMLElement; ok: (msg: string) => void; fail: (msg: string) => void } {
  const el = h('p', { class: 'hint', role: 'status' });
  return {
    el,
    ok: (msg) => {
      el.className = 'hint saved';
      el.textContent = msg;
    },
    fail: (msg) => {
      el.className = 'error';
      el.textContent = msg;
    },
  };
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

/** Speichert einen Teil der Einstellungen; fehlende Felder behält der Server. */
async function saveSettings(part: Partial<Omit<Settings, 'rules'>> & { rules?: Partial<Rules> }, status: ReturnType<typeof statusLine>, okText: string): Promise<boolean> {
  const res = await fetch('/api/admin/settings', { method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(part) });
  if (!res.ok) {
    status.fail(await errorText(res));
    return false;
  }
  status.ok(okText);
  return true;
}

/** Zahlenfeld mit Beschriftung und Hinweis. */
function numField(label: string, hint: string, value: number, min: number, max: number, step = 1): { el: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'number', min: String(min), max: String(max), step: String(step), value: String(value), required: true });
  return { el: h('label', { class: 'setting' }, h('span', {}, label), input, hint ? h('small', { class: 'hint' }, hint) : ''), input };
}

function checkField(label: string, checked: boolean, hint = ''): { el: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'checkbox' });
  input.checked = checked;
  return { el: h('label', { class: 'setting flag' }, h('span', {}, input, ' ', label), hint ? h('small', { class: 'hint' }, hint) : ''), input };
}

/** Ein Block mit eigenem Formular und Speichern-Knopf. */
function settingsBlock(title: string, intro: string, fields: (HTMLElement | string)[], save: (status: ReturnType<typeof statusLine>) => Promise<unknown>, extra: (HTMLElement | string)[] = []): HTMLElement {
  const status = statusLine();
  const button = h('button', { type: 'submit', class: 'primary' }, t('Speichern'));
  const form = h(
    'form',
    {
      class: 'settings',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        button.disabled = true;
        try {
          await save(status);
        } finally {
          button.disabled = false;
        }
      },
    },
    ...fields,
    h('div', { class: 'row' }, button, status.el),
  );
  return h('section', { class: 'panel' }, h('h2', {}, title), intro ? h('p', { class: 'hint' }, intro) : '', form, ...extra);
}

const SAVED_NOW = t('Gespeichert. Gilt sofort für alle Sessions und bleibt nach einem Neustart erhalten.');
const SAVED_NEXT = t('Gespeichert. Gilt ab der nächsten Partie und bleibt nach einem Neustart erhalten.');

/** Voreinstellungen laden, speichern, überschreiben, löschen. */
function presetsPanel(presets: Preset[]): HTMLElement {
  const status = statusLine();
  const post = async (url: string, body?: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: adminHeaders({ 'Content-Type': 'application/json' }), body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) {
      status.fail(await errorText(res));
      return false;
    }
    return true;
  };
  const rows = presets.map((p) => {
    const name = p.builtin ? (PRESET_NAMES[p.id] ?? p.name) : p.name;
    const apply = h('button', { type: 'button', onclick: async () => {
      if (!window.confirm(t('„{name}“ laden? Zeiten, Varianten, Spielregeln und Würfel werden ersetzt.', { name }))) return;
      if (await post(`/api/admin/presets/${encodeURIComponent(p.id)}/apply`)) {
        await reload();
        document.querySelector<HTMLElement>('#preset-status')?.replaceChildren(t('„{name}“ geladen.', { name }));
      }
    } }, t('Laden'));
    if (p.builtin) return h('tr', {}, h('td', {}, name, ' ', h('small', { class: 'hint' }, t('(eingebaut)'))), h('td', { class: 'row' }, apply));
    const title = h('input', { type: 'text', value: p.name, maxlength: '40', 'aria-label': t('Name') });
    title.addEventListener('change', async () => {
      if (await post('/api/admin/presets', { id: p.id, name: title.value })) status.ok(t('Name gespeichert.'));
    });
    const overwrite = h('button', { type: 'button', class: 'text', onclick: async () => {
      if (!window.confirm(t('„{name}“ mit den aktuellen Einstellungen überschreiben?', { name: p.name }))) return;
      if (await post('/api/admin/presets', { id: p.id, name: title.value, update: true })) status.ok(t('„{name}“ überschrieben.', { name: title.value }));
    } }, t('Überschreiben'));
    const del = h('button', { type: 'button', class: 'text', onclick: async () => {
      if (!window.confirm(t('„{name}“ löschen?', { name: p.name }))) return;
      const res = await fetch(`/api/admin/presets/${encodeURIComponent(p.id)}`, { method: 'DELETE', headers: adminHeaders() });
      if (!res.ok) return status.fail(await errorText(res));
      await reload();
    } }, t('Löschen'));
    return h('tr', {}, h('td', {}, title), h('td', { class: 'row' }, apply, overwrite, del));
  });
  const name = h('input', { type: 'text', maxlength: '40', placeholder: t('Name, z. B. „Turnier“'), 'aria-label': t('Name der neuen Voreinstellung'), required: true });
  status.el.id = 'preset-status';
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, t('Voreinstellungen')),
    h('p', { class: 'hint' }, t('Eine Voreinstellung merkt sich Zeiten, Spielvarianten, Spielregeln und Würfel. Laden ersetzt die aktuellen Werte; Zeiten gelten sofort, Regeln ab der nächsten Partie.')),
    h('table', {}, h('tbody', {}, ...rows)),
    h(
      'form',
      {
        class: 'row',
        onsubmit: async (e: Event) => {
          e.preventDefault();
          if (await post('/api/admin/presets', { name: name.value })) await reload();
        },
      },
      name,
      h('button', { type: 'submit' }, t('Aktuellen Stand speichern')),
    ),
    status.el,
  );
}

/** Spielvarianten: Freigaben, Rundenlimit, Missionen, Bündnisse. */
function variantsPanel(s: Settings): HTMLElement {
  const rounds = checkField(t('Rundenlimit mit Punktwertung'), s.allowRounds);
  const mission = checkField(t('Geheime Missionen'), s.allowMission);
  const teams = checkField(t('Teampartien'), s.allowTeams);
  const fog = checkField(t('Nebel des Krieges'), s.allowFog, t('Jeder sieht Armeen nur in eigenen und benachbarten Gebieten.'));
  const bots = checkField(t('KI-Gegner (Spaziergang, Herausfordernd, Amok)'), s.allowBots, t('KI-Gegner setzt der Gastgeber auf freie Plätze.'));
  const pacts = checkField(t('Bündnisse zwischen Feldherren'), !s.rules.noPacts, t('Aus: Niemand kann in der Partie einen Pakt anbieten.'));
  const secret = checkField(t('Bündnisse geheim'), s.rules.secretPacts, t('Einen Pakt sehen nur die beiden Partner. Die anderen erfahren erst bei einem Verrat davon, spätestens zum Partieende.'));
  const rMin = numField(t('Rundenlimit: kleinster Wert'), '', s.roundMin, 3, 50);
  const rMax = numField(t('Rundenlimit: größter Wert'), '', s.roundMax, 3, 50);
  const rDef = numField(t('Rundenlimit: Startwert in der Lobby'), t('Der Gastgeber kann den Wert in der Lobby innerhalb der Spanne ändern.'), s.roundDefault, 3, 50);
  const m = s.rules.missions;
  const mTerr = checkField(t('„Halte mindestens n Gebiete“'), m.territories);
  const mStrong = checkField(t('„Halte n Gebiete mit je mindestens x Armeen“'), m.strong);
  const mCont = checkField(t('„Beherrsche zwei Kontinente vollständig“'), m.continents);
  const mDestroy = checkField(t('„Besiege einen bestimmten Feldherrn“'), m.destroy);
  const mMap = checkField(t('Kartenmissionen, z. B. „Halte Hamburg, Bremen, … gleichzeitig“'), !m.noMap, t('Nur auf Karten, die eigene Missionen mitbringen (Deutschland, Saarland).'));
  const tExtra = numField(t('Aufschlag Gebietsmission (Prozent der Gebiete)'), t('Kommt zum fairen Anteil (1 / Spielerzahl) hinzu. Standard 20.'), m.territoryExtra, 0, 80);
  const sExtra = numField(t('Aufschlag starke Gebiete (Prozent der Gebiete)'), t('Standard 10.'), m.strongExtra, 0, 80);
  const sArmies = numField(t('Armeen je starkes Gebiet'), t('Standard 3.'), m.strongArmies, 2, 20);
  return settingsBlock(
    t('Spielvarianten'),
    t('Weltherrschaft ist immer möglich. Was hier aus ist, kann der Gastgeber in der Lobby nicht wählen.'),
    [
      h('fieldset', { class: 'setting' }, h('legend', {}, t('Erlaubt in der Lobby')), rounds.el, mission.el, teams.el, fog.el, bots.el, pacts.el, secret.el),
      h('fieldset', { class: 'setting grid3' }, h('legend', {}, t('Rundenlimit')), rMin.el, rMax.el, rDef.el),
      h('fieldset', { class: 'setting' }, h('legend', {}, t('Geheime Missionen: erlaubte Arten')), mTerr.el, mStrong.el, mCont.el, mDestroy.el, mMap.el, tExtra.el, sExtra.el, sArmies.el),
    ],
    (status) =>
      saveSettings(
        {
          allowRounds: rounds.input.checked,
          allowMission: mission.input.checked,
          allowTeams: teams.input.checked,
          allowFog: fog.input.checked,
          allowBots: bots.input.checked,
          roundMin: Number(rMin.input.value),
          roundMax: Number(rMax.input.value),
          roundDefault: Number(rDef.input.value),
          rules: {
            noPacts: !pacts.input.checked,
            secretPacts: secret.input.checked,
            missions: {
              territories: mTerr.input.checked,
              strong: mStrong.input.checked,
              continents: mCont.input.checked,
              destroy: mDestroy.input.checked,
              noMap: !mMap.input.checked,
              territoryExtra: Number(tExtra.input.value),
              strongExtra: Number(sExtra.input.value),
              strongArmies: Number(sArmies.input.value),
            },
          },
        },
        status,
        t('Gespeichert. Die Lobbys übernehmen die Freigaben sofort, Missionen und Bündnisse gelten ab der nächsten Partie.'),
      ),
  );
}

type RuleNumber = 'setSoldiers' | 'setRiders' | 'setCannons' | 'setMixed' | 'territoryBonus' | 'forcedTradeAt' | 'maxSurges' | 'minReinforcement' | 'reinforceCap';

const RULE_FIELDS: { key: RuleNumber; label: string; hint: string; min: number; max: number }[] = [
  { key: 'setSoldiers', label: t('Drei Soldaten'), hint: '', min: 1, max: 100 },
  { key: 'setRiders', label: t('Drei Reiter'), hint: '', min: 1, max: 100 },
  { key: 'setCannons', label: t('Drei Kanonen'), hint: '', min: 1, max: 100 },
  { key: 'setMixed', label: t('Je eine Sorte'), hint: '', min: 1, max: 100 },
  { key: 'territoryBonus', label: t('Gebietsbonus'), hint: t('Zusatzarmeen auf einem eigenen Gebiet, das eine eingetauschte Karte zeigt.'), min: 0, max: 20 },
  { key: 'forcedTradeAt', label: t('Zwangstausch ab Karten'), hint: t('Wer so viele Karten hat, muss zu Beginn der Verstärkung einen Satz eintauschen.'), min: 3, max: 10 },
  { key: 'minReinforcement', label: t('Mindestnachschub pro Runde'), hint: t('Sonst Gebiete geteilt durch 3, plus Kontinentbonus.'), min: 1, max: 50 },
  { key: 'reinforceCap', label: t('Höchstens neue Armeen pro Gebiet'), hint: t('In der Verstärkung; reichen die eigenen Gebiete nicht, entsprechend mehr. 0 = ohne Grenze.'), min: 0, max: 100 },
  { key: 'maxSurges', label: t('Vorstöße pro Runde'), hint: t('Höchstzahl geplanter Vorstöße je Feldherr.'), min: 0, max: 10 },
];

/** Spielregeln: Kartenwerte, Nachschub, Startarmeen. */
function rulesPanel(s: Settings): HTMLElement {
  const inputs = new Map<RuleNumber, HTMLInputElement>();
  const field = (key: RuleNumber) => {
    const f = RULE_FIELDS.find((x) => x.key === key)!;
    const n = numField(f.label, f.hint, s.rules[key], f.min, f.max);
    inputs.set(key, n.input);
    return n.el;
  };
  const start: HTMLInputElement[] = [];
  const startRow = h(
    'tr',
    {},
    ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => {
      const input = h('input', { type: 'number', min: '1', max: '200', value: String(s.rules.startArmies[n] ?? 20), required: true, class: 'dice-num army-num', 'aria-label': t('Startarmeen bei {n} Spielern', { n }) });
      start[n] = input;
      return h('td', {}, input);
    }),
  );
  return settingsBlock(
    t('Spielregeln'),
    t('Gilt ab der nächsten Partie. Eine laufende Partie behält ihre Regeln.'),
    [
      h('fieldset', { class: 'setting grid4' }, h('legend', {}, t('Armeen für einen Kartensatz')), field('setSoldiers'), field('setRiders'), field('setCannons'), field('setMixed')),
      h('fieldset', { class: 'setting grid2' }, h('legend', {}, t('Nachschub und Angriff')), field('territoryBonus'), field('forcedTradeAt'), field('minReinforcement'), field('reinforceCap'), field('maxSurges')),
      h(
        'fieldset',
        { class: 'setting dice-editor' },
        h('legend', {}, t('Startarmeen je Spielerzahl')),
        h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => h('th', {}, t('{n} Sp.', { n }))))), h('tbody', {}, startRow))),
        h('small', { class: 'hint' }, t('Armeen je Feldherr zum Start, eine davon steht auf jedem eigenen Gebiet.')),
      ),
    ],
    (status) => {
      const rules: Partial<Rules> = { startArmies: [0, 0, ...start.slice(2).map((i) => Number(i.value))] };
      for (const [key, input] of inputs) rules[key] = Number(input.value);
      return saveSettings({ rules }, status, SAVED_NEXT);
    },
  );
}

type TimingKey = 'planSeconds' | 'placeSeconds' | 'reinforceSeconds' | 'moveSeconds' | 'autoDiceSeconds' | 'smallBattle' | 'confirmSeconds' | 'reviewSeconds' | 'highlightMs' | 'stagePauseMs';

const TIMING_FIELDS: { key: TimingKey; label: string; hint: string; min: number; max: number; step?: number; advanced?: boolean }[] = [
  { key: 'placeSeconds', label: t('Aufstellungszeit (Sekunden)'), hint: t('Zeit zum Verteilen der Startarmeen. 0 = ohne Zeitlimit, weiter wenn alle fertig sind.'), min: 0, max: 600 },
  { key: 'reinforceSeconds', label: t('Verstärkungszeit (Sekunden)'), hint: t('Zeit pro Runde zum Setzen des Nachschubs und Eintauschen von Karten. 0 = ohne Zeitlimit, weiter wenn alle fertig sind.'), min: 0, max: 600 },
  { key: 'planSeconds', label: t('Planungszeit (Sekunden)'), hint: t('Zeit pro Runde zum Planen. 0 = ohne Zeitlimit, weiter wenn alle fertig sind.'), min: 0, max: 600 },
  { key: 'moveSeconds', label: t('Bewegungszeit (Sekunden)'), hint: t('Zeit pro Runde zum Verschieben nach den Kämpfen. 0 = ohne Zeitlimit, weiter wenn alle fertig sind.'), min: 0, max: 600 },
  { key: 'autoDiceSeconds', label: t('Automatisch würfeln nach (Sekunden)'), hint: t('0 schaltet das automatische Würfeln ab. Getrennte Spieler würfeln immer automatisch.'), min: 0, max: 120 },
  { key: 'smallBattle', label: t('Kleine Kämpfe automatisch unter (Armeen je Seite)'), hint: t('0 = aus. Sonst laufen Kämpfe, in denen beide Seiten weniger Armeen haben, ohne Würfeln-Knopf.'), min: 0, max: 100 },
  { key: 'confirmSeconds', label: t('Weiter ohne Bestätigung nach (Sekunden)'), hint: t('Zwischen den Phasen und vor und nach jedem Kampf wird auf Bestätigungen gewartet, höchstens so lange. 0 = ohne Grenze.'), min: 0, max: 600 },
  { key: 'reviewSeconds', label: t('Rückblick nach den Kämpfen (Sekunden)'), hint: t('So lange bleibt die Lage nach der Kampfphase stehen. Standard 6.'), min: 0, max: 60, advanced: true },
  { key: 'highlightMs', label: t('Mindest-Blinkzeit (Millisekunden)'), hint: t('So lange blinken geänderte Gebiete mindestens. Standard 2500.'), min: 0, max: 10000, step: 100, advanced: true },
  { key: 'stagePauseMs', label: t('Pause nach einer Kampfansage (Millisekunden)'), hint: t('Zeit für den Sprecher, bevor die nächste Kampfstufe beginnt. Standard 3000.'), min: 0, max: 10000, step: 100, advanced: true },
];

/** Zeiten und Kampfablauf. */
function timingPanel(s: Settings): HTMLElement {
  const inputs = new Map<TimingKey, HTMLInputElement>();
  const make = (f: (typeof TIMING_FIELDS)[number]) => {
    const n = numField(f.label, f.hint, s[f.key], f.min, f.max, f.step);
    inputs.set(f.key, n.input);
    return n.el;
  };
  const blitz = checkField(t('„Durchkämpfen“ erlauben'), s.allowBlitz ?? true, t('Aus: Der Angreifer kann einen Kampf nicht mehr in einem Zug auswürfeln, jeder Wurf braucht den Würfeln-Knopf (oder das automatische Würfeln).'));
  return settingsBlock(
    t('Zeiten und Kampfablauf'),
    t('Gilt ab der nächsten Phase bzw. dem nächsten Wurf, auch in laufenden Partien.'),
    [
      ...TIMING_FIELDS.filter((f) => !f.advanced).map(make),
      blitz.el,
      h('details', { class: 'setting advanced' }, h('summary', {}, t('Erweitert')), h('div', { class: 'settings' }, ...TIMING_FIELDS.filter((f) => f.advanced).map(make))),
    ],
    (status) => {
      const part: Partial<Settings> = { allowBlitz: blitz.input.checked };
      for (const [key, input] of inputs) part[key] = Number(input.value);
      return saveSettings(part, status, SAVED_NOW);
    },
  );
}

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
    'div',
    { class: 'setting dice-editor' },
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
    h('div', {}, h('button', { type: 'button', onclick: () => fill(defaultDice()) }, t('Standardtabelle'))),
  );
  const read = (): DiceRules => ({
    faces: faces.map((row) => row.map((i) => Number(i.value))),
    attack: attack.map((i) => Number(i.value)),
    defense: defense.map((i) => Number(i.value)),
    damage: damage.map((i) => Number(i.value)),
  });
  return { el, read };
}

function dicePanel(s: Settings): HTMLElement {
  const dice = diceEditor(s.dice ?? defaultDice());
  return settingsBlock(t('Farbwürfel'), t('Gilt ab der nächsten Partie.'), [dice.el], (status) => saveSettings({ dice: dice.read() }, status, SAVED_NEXT));
}

/** Server: Grenzen für Sessions. */
function serverLimitsFields(s: Settings): { fields: HTMLElement[]; save: (status: ReturnType<typeof statusLine>) => Promise<boolean> } {
  const max = numField(t('Höchstzahl gleichzeitiger Sessions'), '', s.maxSessions, 1, 1000);
  const idle = numField(t('Leere Session schließen nach (Minuten)'), t('Gilt für laufende Partien (Wiedereinstieg) und Sessions, die noch niemand betreten hat.'), s.sessionIdleMinutes, 1, 1440);
  const grace = numField(t('Leere Lobby schließen nach (Sekunden)'), t('Wenn alle gegangen sind und keine Partie läuft. Überbrückt ein Neuladen der Seite.'), s.lobbyGraceSeconds, 10, 3600);
  return {
    fields: [max.el, idle.el, grace.el],
    save: (status) => saveSettings({ maxSessions: Number(max.input.value), sessionIdleMinutes: Number(idle.input.value), lobbyGraceSeconds: Number(grace.input.value) }, status, SAVED_NOW),
  };
}

/** Karten: Liste mit Vorschau, Freigabe, Standard, Hochladen, Löschen. */
function mapsPanel(o: Overview): HTMLElement {
  const status = statusLine();
  const patch = async (id: string, body: { enabled?: boolean; default?: boolean }) => {
    const res = await fetch(`/api/admin/maps/${encodeURIComponent(id)}`, { method: 'PATCH', headers: adminHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
    if (!res.ok) return status.fail(await errorText(res));
    await reload();
  };
  const rows = o.maps.map((m) => {
    const preview = h('img', { class: 'map-thumb', alt: '', width: '96', height: '54' });
    void fetch(`/api/admin/maps/${encodeURIComponent(m.id)}/map.svg`, { headers: adminHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b) preview.src = URL.createObjectURL(b);
      });
    const enabled = h('input', { type: 'checkbox', 'aria-label': t('{name} freigeben', { name: m.name }) });
    enabled.checked = m.enabled;
    enabled.disabled = m.default || (m.inUse && m.enabled);
    enabled.title = m.default ? t('Die Standardkarte ist immer freigegeben.') : m.inUse ? t('Auf dieser Karte wird gerade gespielt.') : '';
    enabled.addEventListener('change', () => void patch(m.id, { enabled: enabled.checked }));
    const def = h('input', { type: 'radio', name: 'default-map', 'aria-label': t('{name} als Standardkarte', { name: m.name }) });
    def.checked = m.default;
    def.disabled = !m.enabled;
    def.addEventListener('change', () => void patch(m.id, { default: true }));
    const del = m.uploaded
      ? h('button', {
          type: 'button',
          class: 'text',
          disabled: m.inUse || m.default,
          onclick: async () => {
            if (!window.confirm(t('Karte „{name}“ löschen?', { name: m.name }))) return;
            const res = await fetch(`/api/admin/maps/${encodeURIComponent(m.id)}`, { method: 'DELETE', headers: adminHeaders() });
            if (!res.ok) return status.fail(await errorText(res));
            await reload();
          },
        }, t('Löschen'))
      : h('small', { class: 'hint' }, t('eingebaut'));
    return h(
      'tr',
      {},
      h('td', {}, preview),
      h('td', {}, h('b', {}, m.name), h('br'), h('code', {}, m.id), m.inUse ? h('small', { class: 'hint' }, ' · ', t('wird gespielt')) : ''),
      h('td', { class: 'num' }, String(m.territoryCount)),
      h('td', { class: 'num' }, String(m.maxPlayers)),
      h('td', { class: 'center' }, enabled),
      h('td', { class: 'center' }, def),
      h('td', { class: 'row' }, h('a', { href: `/admin/editor?map=${encodeURIComponent(m.id)}` }, t('Bearbeiten')), del),
    );
  });
  const file = h('input', { type: 'file', accept: '.zip,application/zip', 'aria-label': t('Kartenarchiv (ZIP)') });
  const upload = h(
    'form',
    {
      class: 'music-upload',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const f = file.files?.[0];
        if (!f) return;
        const body = new FormData();
        body.append('file', f, f.name);
        status.ok(t('Lade {name} hoch …', { name: f.name }));
        const res = await fetch('/api/admin/maps', { method: 'POST', headers: adminHeaders(), body });
        if (res.ok) {
          await reload();
          return;
        }
        const data = (await res.json().catch(() => ({}))) as { error?: string; problems?: string[] };
        status.fail([tServer(data.error ?? ''), ...(data.problems ?? [])].filter(Boolean).join(' ') || t('Hochladen fehlgeschlagen.'));
      },
    },
    h('span', {}, t('Neue Karte (ZIP mit map.json und map.svg, höchstens 10 MB):')),
    file,
    h('button', { type: 'submit', class: 'primary' }, t('Hochladen')),
  );
  return h(
    'section',
    { class: 'panel maps-admin' },
    h('h2', {}, t('Landkarten')),
    h('p', { class: 'hint' }, t('Freigegebene Karten kann der Gastgeber in der Lobby wählen. Neue Sessions starten mit der Standardkarte. Laufende Partien behalten ihre Karte.')),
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
      ? h(
          'div',
          { class: 'rejected' },
          h('h3', {}, t('Abgelehnte Kartenordner')),
          ...o.rejectedMaps.map((r) => h('details', {}, h('summary', {}, r.folder), h('ul', {}, ...r.problems.map((p) => h('li', {}, p))))),
        )
      : '',
    o.mapUploads ? upload : h('p', { class: 'hint' }, t('Hochladen ist aus, weil kein Datenordner eingerichtet ist (RISILANKO_DATA_DIR).')),
    status.el,
    h('p', {}, h('a', { href: '/admin/editor', class: 'button-link' }, t('Karteneditor öffnen')), ' ', h('small', { class: 'hint' }, t('Neue Karte aus einer SVG-Grafik anlegen oder eine vorhandene bearbeiten.'))),
  );
}

function megabytes(n: number): string {
  if (n < 1 << 20) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1 << 20)).toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
}

/** Eigene Musik: hochladen, umbenennen, anhören, löschen. */
function musicPanel(m: MusicAdmin): HTMLElement {
  const status = h('p', { class: 'hint', role: 'status' });
  const fail = (msg: string) => {
    status.className = 'error';
    status.textContent = msg;
  };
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
    h('p', { class: 'hint' }, t('„Neuer Abend“ schreibt die Titel „Feldherr des Abends“ und „Rambo des Abends“ in der ewigen Bestenliste gut, bevor die Rangliste leer wird.')),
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

function hallOfFamePanel(hf: HallOfFame): HTMLElement {
  return h(
    'section',
    { class: 'panel' },
    h('h2', {}, t('Ewige Bestenliste')),
    h('p', { class: 'hint' }, t('Siege, Rambo-Titel und Lieblingskarten über alle Abende. Übersteht „Neuer Abend“ und Neustarts (bestenliste.json im Datenordner).')),
    hallContent(hf, { compact: true }),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        { type: 'button', disabled: !hf.games, onclick: () => void adminAction('DELETE', '/api/admin/halloffame', t('Ewige Bestenliste mit allen Abenden endgültig löschen?')) },
        t('Ewige Bestenliste löschen'),
      ),
    ),
  );
}

function renderOverview(o: Overview): void {
  const limits = serverLimitsFields(o.settings);
  $('#app').replaceChildren(
    h(
      'div',
      { class: 'admin' },
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, t('Sessions ({n} von höchstens {max})', { n: o.sessions.length, max: o.maxSessions })),
        o.sessions.length === 0 ? h('p', { class: 'hint' }, t('Keine Session offen.')) : h('ul', { class: 'admin-sessions' }, ...o.sessions.map(sessionRow)),
        h('p', { class: 'hint' }, t('Leere Sessions verschwinden nach einer Weile von selbst.')),
      ),
      presetsPanel(o.presets),
      variantsPanel(o.settings),
      rulesPanel(o.settings),
      timingPanel(o.settings),
      dicePanel(o.settings),
      mapsPanel(o),
      musicPanel(o.music),
      leaderboardPanel(o.leaderboard),
      hallOfFamePanel(o.hallOfFame),
      internalPanel(o.internal),
      settingsBlock(t('Server'), t('Grenzen für Sessions. Ton und Sprecher stellt jeder selbst im Einstellungsdialog ein.'), limits.fields, limits.save),
    ),
  );
}

const footerLink = document.querySelector('.footer a');
if (footerLink) footerLink.textContent = t('Zur Lobby');

const saved = sessionStorage.getItem(PASSWORD_KEY);
if (saved) void login(saved);
else renderLogin();
