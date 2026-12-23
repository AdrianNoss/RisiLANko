import { DICE_NAMES, type DiceRules, defaultDice, diceClass } from './dice.ts';
import { h } from './dom.ts';
import { t } from './i18n.ts';

/**
 * Die Einstellungen des Admin-Panels als Liste von Feldern. Daraus entstehen
 * die Seiten, der Vergleich mit der Voreinstellung und die Änderungsliste.
 */

export interface MissionRules {
  territories: boolean;
  strong: boolean;
  continents: boolean;
  destroy: boolean;
  noMap?: boolean;
  territoryExtra: number;
  strongExtra: number;
  strongArmies: number;
}

export interface Rules {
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

export interface GameSettings {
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
}

export interface Settings extends GameSettings {
  maxSessions: number;
  sessionIdleMinutes: number;
  lobbyGraceSeconds: number;
}

export type Value = number | boolean | number[] | DiceRules;

export interface Field {
  /** Pfad in den Einstellungen, z. B. rules.missions.strong */
  path: string;
  type: 'number' | 'bool' | 'armies' | 'dice';
  label: string;
  /** Ein kurzer Satz, immer sichtbar */
  hint?: string;
  /** Mehr dazu, hinter „?“ */
  help?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Phasenzeit: 0 oder mindestens 10 */
  phase?: boolean;
  /** Der Server speichert das Gegenteil (noPacts, noMap) */
  invert?: boolean;
  /** Pfad eines Schalters, ohne den das Feld nichts bewirkt */
  needs?: string;
}

export interface Section {
  title: string;
  fields: Field[];
  /** Zugeklappt, für selten gebrauchte Werte */
  advanced?: boolean;
}

export type FormPageId = 'varianten' | 'missionen' | 'regeln' | 'zeiten' | 'wuerfel' | 'grenzen';

export interface FormPage {
  title: string;
  intro: string;
  /** Ab wann eine Änderung gilt */
  applies: string;
  /** Meldung nach dem Speichern */
  saved: string;
  sections: Section[];
  /** Regeln über mehrere Felder: Pfad und Fehlertext */
  check?: (get: (path: string) => Value) => [string, string][];
}

const SEC = t('Sekunden');
const ARMIES = t('Armeen');
const PERCENT = '%';
const ZERO_PHASE = t('0 = ohne Zeitlimit: Weiter geht es, sobald alle fertig sind. Sonst 10 bis 600 Sekunden.');
const NOW = t('Gilt sofort');
const NEXT = t('Gilt ab der nächsten Partie');
const SAVED_NOW = t('Gespeichert. Gilt sofort.');
const SAVED_NEXT = t('Gespeichert. Gilt ab der nächsten Partie.');

const num = (path: string, label: string, min: number, max: number, rest: Partial<Field> = {}): Field => ({ path, type: 'number', label, min, max, ...rest });
const flag = (path: string, label: string, rest: Partial<Field> = {}): Field => ({ path, type: 'bool', label, ...rest });

export const FORM_PAGES: Record<FormPageId, FormPage> = {
  varianten: {
    title: t('Varianten'),
    intro: t('Was der Gastgeber in der Lobby wählen darf. Weltherrschaft ist immer möglich.'),
    applies: t('Freigaben gelten sofort in allen Lobbys, Bündnisse ab der nächsten Partie'),
    saved: t('Gespeichert. Die Lobbys übernehmen die Freigaben sofort, Bündnisse gelten ab der nächsten Partie.'),
    sections: [
      {
        title: t('Siegbedingungen'),
        fields: [
          flag('allowRounds', t('Rundenlimit mit Punktwertung'), { hint: t('Nach einer festen Zahl von Runden gewinnt, wer die meisten Punkte hat.') }),
          num('roundMin', t('Kleinstes Rundenlimit'), 3, 50, { unit: t('Runden'), hint: t('Weniger Runden kann der Gastgeber nicht einstellen.'), needs: 'allowRounds' }),
          num('roundMax', t('Größtes Rundenlimit'), 3, 50, { unit: t('Runden'), hint: t('Mehr Runden kann der Gastgeber nicht einstellen.'), needs: 'allowRounds' }),
          num('roundDefault', t('Vorschlag in der Lobby'), 3, 50, { unit: t('Runden'), hint: t('Dieser Wert ist zu Beginn eingestellt.'), needs: 'allowRounds' }),
          flag('allowMission', t('Geheime Missionen'), { hint: t('Jeder bekommt ein eigenes Ziel. Welche es gibt, steht unter „Missionen“.') }),
        ],
      },
      {
        title: t('Mitspieler und Sicht'),
        fields: [
          flag('allowTeams', t('Teampartien'), { hint: t('Feldherren spielen in Teams zusammen.') }),
          flag('allowBots', t('KI-Gegner'), { hint: t('Der Gastgeber setzt KI-Gegner auf freie Plätze.'), help: t('Es gibt drei Stufen: Spaziergang, Herausfordernd und Amok.') }),
          flag('allowFog', t('Nebel des Krieges'), { hint: t('Jeder sieht Armeen nur in eigenen und benachbarten Gebieten.') }),
        ],
      },
      {
        title: t('Bündnisse'),
        fields: [
          flag('rules.noPacts', t('Bündnisse zwischen Feldherren'), { invert: true, hint: t('Feldherren können einander einen Pakt anbieten.') }),
          flag('rules.secretPacts', t('Bündnisse geheim'), { needs: 'rules.noPacts', hint: t('Einen Pakt sehen nur die beiden Partner.'), help: t('Die anderen erfahren erst bei einem Verrat davon, spätestens zum Partieende.') }),
        ],
      },
    ],
    check: (get) => {
      const [min, max, def] = [get('roundMin') as number, get('roundMax') as number, get('roundDefault') as number];
      if (min > max) return [['roundMax', t('Muss mindestens so groß sein wie das kleinste Rundenlimit ({n}).', { n: min })]];
      if (def < min || def > max) return [['roundDefault', t('Muss zwischen {min} und {max} liegen.', { min, max })]];
      return [];
    },
  },
  missionen: {
    title: t('Missionen'),
    intro: t('Welche geheimen Missionen verteilt werden und wie schwer sie sind.'),
    applies: NEXT,
    saved: SAVED_NEXT,
    sections: [
      {
        title: t('Gebiete halten'),
        fields: [
          flag('rules.missions.territories', t('„Halte mindestens n Gebiete“'), { needs: 'allowMission' }),
          num('rules.missions.territoryExtra', t('Aufschlag auf den fairen Anteil'), 0, 80, { unit: PERCENT, needs: 'rules.missions.territories', hint: t('Mehr Prozent machen die Mission schwerer.'), help: t('Der faire Anteil ist die Zahl der Gebiete geteilt durch die Spielerzahl. Der Aufschlag ist ein Prozentsatz aller Gebiete der Karte.') }),
        ],
      },
      {
        title: t('Starke Gebiete halten'),
        fields: [
          flag('rules.missions.strong', t('„Halte n Gebiete mit je mindestens x Armeen“'), { needs: 'allowMission' }),
          num('rules.missions.strongExtra', t('Aufschlag auf den fairen Anteil'), 0, 80, { unit: PERCENT, needs: 'rules.missions.strong', hint: t('Mehr Prozent machen die Mission schwerer.') }),
          num('rules.missions.strongArmies', t('Armeen je starkes Gebiet'), 2, 20, { unit: ARMIES, needs: 'rules.missions.strong', hint: t('So viele Armeen müssen mindestens dort stehen.') }),
        ],
      },
      {
        title: t('Weitere Missionen'),
        fields: [
          flag('rules.missions.continents', t('„Beherrsche zwei Kontinente vollständig“'), { needs: 'allowMission' }),
          flag('rules.missions.destroy', t('„Besiege einen bestimmten Feldherrn“'), { needs: 'allowMission' }),
          flag('rules.missions.noMap', t('Missionen der Karte'), { invert: true, needs: 'allowMission', hint: t('Zum Beispiel „Halte Hamburg, Bremen, … gleichzeitig“.'), help: t('Nur auf Karten, die eigene Missionen mitbringen (Deutschland, Saarland, Mainzweiler).') }),
        ],
      },
    ],
    check: (get) =>
      ['territories', 'strong', 'continents', 'destroy', 'noMap'].some((k) => get(`rules.missions.${k}`)) ? [] : [['rules.missions.territories', t('Mindestens eine Missionsart muss erlaubt sein.')]],
  },
  regeln: {
    title: t('Regeln'),
    intro: t('Nachschub, Karten und Startaufstellung. Eine laufende Partie behält ihre Regeln.'),
    applies: NEXT,
    saved: SAVED_NEXT,
    sections: [
      {
        title: t('Armeen für einen Kartensatz'),
        fields: [
          num('rules.setSoldiers', t('Drei Soldaten'), 1, 100, { unit: ARMIES }),
          num('rules.setRiders', t('Drei Reiter'), 1, 100, { unit: ARMIES }),
          num('rules.setCannons', t('Drei Kanonen'), 1, 100, { unit: ARMIES }),
          num('rules.setMixed', t('Je eine Sorte'), 1, 100, { unit: ARMIES }),
          num('rules.territoryBonus', t('Gebietsbonus'), 0, 20, { unit: ARMIES, hint: t('Zusatzarmeen für jede eingetauschte Karte, die ein eigenes Gebiet zeigt.'), help: t('Sie zählen zum Wert des Satzes und lassen sich frei setzen.') }),
          num('rules.forcedTradeAt', t('Zwangstausch ab'), 3, 10, { unit: t('Karten'), hint: t('Wer so viele Karten hat, muss einen Satz eintauschen.'), help: t('Geprüft wird zu Beginn der Verstärkung.') }),
        ],
      },
      {
        title: t('Nachschub und Angriff'),
        fields: [
          num('rules.minReinforcement', t('Mindestnachschub pro Runde'), 1, 50, { unit: ARMIES, hint: t('So viele Armeen bekommt jeder mindestens.'), help: t('Der normale Nachschub ist die Zahl der Gebiete geteilt durch 3, dazu kommt der Kontinentbonus.') }),
          num('rules.reinforceCap', t('Höchstens neue Armeen pro Gebiet'), 0, 100, { unit: ARMIES, hint: t('Verhindert, dass aller Nachschub auf einem Gebiet landet.'), help: t('0 = ohne Grenze. Reichen die eigenen Gebiete nicht für den ganzen Nachschub, steigt die Grenze entsprechend.') }),
          num('rules.maxSurges', t('Vorstöße pro Runde'), 0, 10, { hint: t('So viele Vorstöße darf jeder Feldherr höchstens planen.') }),
        ],
      },
      {
        title: t('Startarmeen'),
        fields: [{ path: 'rules.startArmies', type: 'armies', label: t('Startarmeen je Spielerzahl'), min: 1, max: 200, hint: t('Armeen, die jeder Feldherr zum Start bekommt.'), help: t('Eine davon steht von Anfang an auf jedem eigenen Gebiet.') }],
      },
    ],
  },
  zeiten: {
    title: t('Zeiten'),
    intro: t('Wie lange die Phasen dauern und wie die Kämpfe ablaufen.'),
    applies: t('Gilt sofort, auch in laufenden Partien ab der nächsten Phase'),
    saved: t('Gespeichert. Gilt ab der nächsten Phase, auch in laufenden Partien.'),
    sections: [
      {
        title: t('Phasen einer Runde'),
        fields: [
          num('placeSeconds', t('Aufstellung'), 0, 600, { unit: SEC, phase: true, hint: t('Startarmeen verteilen, einmal zu Beginn der Partie.'), help: ZERO_PHASE }),
          num('reinforceSeconds', t('Verstärkung'), 0, 600, { unit: SEC, phase: true, hint: t('Nachschub setzen und Karten eintauschen.'), help: ZERO_PHASE }),
          num('planSeconds', t('Planung'), 0, 600, { unit: SEC, phase: true, hint: t('Angriffe und Vorstöße planen.'), help: ZERO_PHASE }),
          num('moveSeconds', t('Bewegung'), 0, 600, { unit: SEC, phase: true, hint: t('Truppen nach den Kämpfen verschieben.'), help: ZERO_PHASE }),
        ],
      },
      {
        title: t('Kämpfe'),
        fields: [
          num('autoDiceSeconds', t('Automatisch würfeln nach'), 0, 120, { unit: SEC, hint: t('Würfelt für alle, die nicht selbst klicken.'), help: t('0 = aus. Getrennte Spieler würfeln immer automatisch.') }),
          num('smallBattle', t('Kleine Kämpfe automatisch unter'), 0, 100, { unit: ARMIES, hint: t('Solche Kämpfe laufen ohne Würfeln-Knopf ab.'), help: t('0 = aus. Gilt, wenn beide Seiten weniger Armeen haben.') }),
          num('confirmSeconds', t('Weiter ohne Bestätigung nach'), 0, 600, { unit: SEC, hint: t('So lange wartet das Spiel höchstens auf „Weiter“.'), help: t('0 = ohne Grenze. Gewartet wird zwischen den Phasen sowie vor und nach jedem Kampf.') }),
          flag('allowBlitz', t('„Durchkämpfen“ erlauben'), { hint: t('Der Angreifer kann einen Kampf in einem Zug auswürfeln.'), help: t('Aus: Jeder Wurf braucht den Würfeln-Knopf oder das automatische Würfeln.') }),
        ],
      },
      {
        title: t('Anzeige und Pausen'),
        advanced: true,
        fields: [
          num('reviewSeconds', t('Rückblick nach den Kämpfen'), 0, 60, { unit: SEC, hint: t('So lange bleibt die Lage nach der Kampfphase stehen.') }),
          num('highlightMs', t('Mindest-Blinkzeit'), 0, 10000, { unit: 'ms', step: 100, hint: t('So lange blinken geänderte Gebiete mindestens.') }),
          num('stagePauseMs', t('Pause nach einer Kampfansage'), 0, 10000, { unit: 'ms', step: 100, hint: t('Zeit für den Sprecher vor der nächsten Kampfstufe.') }),
        ],
      },
    ],
  },
  wuerfel: {
    title: t('Würfel'),
    intro: t('Je mehr Armeen kämpfen, desto besser die Würfelfarbe.'),
    applies: NEXT,
    saved: SAVED_NEXT,
    sections: [
      {
        title: t('Farbwürfel'),
        fields: [
          {
            path: 'dice',
            type: 'dice',
            label: t('Würfeltabelle'),
            hint: t('Unter 1er bis 6er steht, wie viele Seiten des Würfels dieses Auge zeigen.'),
            help: t('Jede angreifende Armee (jedes Startgebiet) würfelt einen eigenen Würfel nach ihrer Armeezahl gegen den Würfel des Verteidigers; Gleichstand gewinnt der Angreifer. Wer einen Vergleich verliert, büßt so viele Armeen ein, wie „Verlust“ beim schwächsten Würfel des Wurfs angibt. 0 bei „ab“ = diese Farbe gibt es nicht. Standard sind 12 Seiten.'),
          },
        ],
      },
    ],
  },
  grenzen: {
    title: t('Grenzen'),
    intro: t('Wie viele Sessions der Server zulässt und wann er leere schließt.'),
    applies: NOW,
    saved: SAVED_NOW,
    sections: [
      {
        title: t('Sessions'),
        fields: [
          num('maxSessions', t('Gleichzeitige Sessions'), 1, 1000, { unit: t('höchstens'), hint: t('Danach kann niemand eine neue Session öffnen.') }),
          num('sessionIdleMinutes', t('Verlassene Session schließen nach'), 1, 1440, { unit: t('Minuten'), hint: t('Zeit für die Rückkehr in eine laufende Partie.'), help: t('Gilt auch für Sessions, die noch niemand betreten hat.') }),
          num('lobbyGraceSeconds', t('Leere Lobby schließen nach'), 10, 3600, { unit: SEC, hint: t('Wenn alle gegangen sind und keine Partie läuft.'), help: t('Überbrückt ein Neuladen der Seite.') }),
        ],
      },
    ],
  },
};

export const fieldsOf = (page: FormPage): Field[] => page.sections.flatMap((s) => s.fields);
const inPreset = (id: string) => id !== 'grenzen';
const PRESET_FIELDS = (Object.entries(FORM_PAGES) as [FormPageId, FormPage][]).filter(([id]) => inPreset(id)).flatMap(([page, p]) => fieldsOf(p).map((field) => ({ page, field })));

/** Wert eines Felds aus den Einstellungen, so wie ihn das Panel zeigt. */
export function readValue(s: GameSettings, f: Field): Value {
  let v: unknown = s;
  for (const key of f.path.split('.')) v = (v as Record<string, unknown> | undefined)?.[key];
  if (f.type === 'bool') return f.invert ? !v : !!v;
  if (f.type === 'dice') return (v as DiceRules | undefined) ?? defaultDice();
  return v as Value;
}

/** Setzt einen Wert in einem (teilweisen) Einstellungsobjekt für den Server. */
export function writeValue(target: Record<string, unknown>, f: Field, value: Value): void {
  const keys = f.path.split('.');
  let o = target;
  for (const key of keys.slice(0, -1)) o = (o[key] ??= {}) as Record<string, unknown>;
  o[keys[keys.length - 1]!] = f.type === 'bool' && f.invert ? !value : value;
}

export function sameValue(a: Value, b: Value): boolean {
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b);
  const key = (d: DiceRules) => JSON.stringify([d.faces, d.attack, d.defense, d.damage]);
  return key(a) === key(b);
}

export function formatValue(f: Field, v: Value): string {
  if (typeof v === 'boolean') return v ? t('an') : t('aus');
  if (typeof v === 'number') return f.unit && f.path !== 'maxSessions' ? `${v} ${f.unit}` : String(v);
  return Array.isArray(v) ? v.slice(2).join(' / ') : t('eigene Tabelle');
}

export interface Difference {
  page: FormPageId;
  field: Field;
  from: Value;
  to: Value;
}

/** Felder, in denen sich zwei Stände unterscheiden. */
export function differences(from: GameSettings, to: GameSettings): Difference[] {
  return PRESET_FIELDS.map(({ page, field }) => ({ page, field, from: readValue(from, field), to: readValue(to, field) })).filter((d) => !sameValue(d.from, d.to));
}

/** „Alt → Neu“ für Änderungslisten. */
export function changeText(d: Difference): string {
  if (d.field.type === 'dice') return t('andere Tabelle');
  if (d.field.type === 'armies') {
    const [from, to] = [d.from as number[], d.to as number[]];
    return to.flatMap((n, i) => (i >= 2 && n !== from[i] ? [`${t('{n} Spieler', { n: i })}: ${from[i]} → ${n}`] : [])).join(', ');
  }
  // Die Einheit steht nur einmal: „8 → 5 Sekunden“.
  const from = typeof d.from === 'number' ? String(d.from) : formatValue(d.field, d.from);
  return `${from} → ${formatValue(d.field, d.to)}`;
}

// ---- Eingabeelemente ----

export interface Control {
  el: HTMLElement;
  get: () => Value;
  set: (v: Value) => void;
  enable: (on: boolean) => void;
  /** Fehlertext der Eingabe, leer = gültig */
  problem: () => string;
  /** Breite Tabellen stehen unter der Beschriftung statt rechts daneben */
  wide?: boolean;
}

function numberProblem(input: HTMLInputElement, f: { min?: number; max?: number; phase?: boolean }): string {
  const [min, max, v] = [f.min ?? 0, f.max ?? 0, Number(input.value)];
  if (input.value.trim() === '' || !Number.isInteger(v)) return t('Bitte eine ganze Zahl eingeben.');
  if (f.phase && v !== 0 && (v < 10 || v > max)) return t('Muss 0 oder eine Zahl von 10 bis {max} sein.', { max });
  if (v < min || v > max) return t('Muss zwischen {min} und {max} liegen.', { min, max });
  return '';
}

function markInvalid(input: HTMLInputElement, bad: boolean): void {
  if (bad) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

/** Tabelle aus mehreren Zahlenfeldern; markiert das falsche Feld. */
function tableProblem(inputs: HTMLInputElement[]): string {
  let first = '';
  for (const i of inputs) {
    const p = numberProblem(i, { min: Number(i.min), max: Number(i.max) });
    markInvalid(i, !!p);
    if (p && !first) first = `${i.getAttribute('aria-label')}: ${p}`;
  }
  return first;
}

function cell(value: number, min: number, max: number, label: string, cls = 'dice-num'): HTMLInputElement {
  return h('input', { type: 'number', min: String(min), max: String(max), value: String(value), class: cls, 'aria-label': label });
}

function armiesControl(f: Field, start: number[]): Control {
  const counts = [2, 3, 4, 5, 6, 7, 8, 9, 10];
  const inputs = counts.map((n) => cell(start[n] ?? 20, f.min!, f.max!, t('Startarmeen bei {n} Spielern', { n }), 'dice-num army-num'));
  return {
    wide: true,
    el: h('div', { class: 'adm-armies' }, ...counts.map((n, i) => h('label', {}, h('span', {}, t('{n} Spieler', { n })), inputs[i]!))),
    get: () => [0, 0, ...inputs.map((i) => Number(i.value))],
    set: (v) => inputs.forEach((input, i) => (input.value = String((v as number[])[i + 2] ?? 20))),
    enable: (on) => inputs.forEach((i) => (i.disabled = !on)),
    problem: () => tableProblem(inputs),
  };
}

function diceControl(start: DiceRules): Control {
  let faces: HTMLInputElement[][] = [];
  let attack: HTMLInputElement[] = [];
  let defense: HTMLInputElement[] = [];
  let damage: HTMLInputElement[] = [];
  const body = h('tbody');
  const fill = (d: DiceRules) => {
    faces = d.faces.map((row, c) => row.map((n, i) => cell(n, 0, 20, t('{die}: Seiten mit {n} Augen', { die: DICE_NAMES[c]!, n: i + 1 }))));
    attack = d.attack.map((n, i) => cell(n, 0, 999, t('{die}: Angreifer ab Armeen', { die: DICE_NAMES[i + 1]! })));
    defense = d.defense.map((n, i) => cell(n, 0, 999, t('{die}: Verteidiger ab Armeen', { die: DICE_NAMES[i + 1]! })));
    damage = DICE_NAMES.map((die, c) => cell(d.damage?.[c] ?? c + 1, 1, 20, t('{die}: Verluste pro Vergleich', { die })));
    body.replaceChildren(
      ...DICE_NAMES.map((name, c) =>
        h(
          'tr',
          {},
          h('th', {}, h('span', { class: diceClass(c) }, ''), ' ', name),
          ...faces[c]!.map((input) => h('td', {}, input)),
          h('td', {}, c ? attack[c - 1]! : t('immer')),
          h('td', {}, c ? defense[c - 1]! : t('immer')),
          h('td', {}, damage[c]!),
        ),
      ),
    );
  };
  fill(start);
  const read = (list: HTMLInputElement[]) => list.map((i) => Number(i.value));
  const all = () => [...faces.flat(), ...attack, ...defense, ...damage];
  return {
    wide: true,
    el: h(
      'div',
      { class: 'dice-editor scroll' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, h('th', {}, t('Farbe')), ...[1, 2, 3, 4, 5, 6].map((n) => h('th', {}, t('{n}er', { n }))), h('th', {}, t('Angriff ab')), h('th', {}, t('Verteidigung ab')), h('th', {}, t('Verlust')))),
        body,
      ),
    ),
    get: () => ({ faces: faces.map(read), attack: read(attack), defense: read(defense), damage: read(damage) }),
    set: (v) => fill(v as DiceRules),
    enable: (on) => all().forEach((i) => (i.disabled = !on)),
    problem: () => tableProblem(all()),
  };
}

export function createControl(f: Field, value: Value, id: string): Control {
  if (f.type === 'armies') return armiesControl(f, value as number[]);
  if (f.type === 'dice') return diceControl(value as DiceRules);
  if (f.type === 'bool') {
    const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch-input', id });
    input.checked = value as boolean;
    return {
      el: h('span', { class: 'switch' }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }, h('span', { class: 'switch-thumb' }))),
      get: () => input.checked,
      set: (v) => (input.checked = v as boolean),
      enable: (on) => (input.disabled = !on),
      problem: () => '',
    };
  }
  const input = h('input', { type: 'number', id, min: String(f.min), max: String(f.max), step: String(f.step ?? 1), value: String(value) });
  return {
    el: h('span', { class: 'adm-number' }, input, h('span', { class: 'adm-unit' }, f.unit ?? '')),
    get: () => Number(input.value),
    set: (v) => (input.value = String(v)),
    enable: (on) => (input.disabled = !on),
    problem: () => {
      const p = numberProblem(input, f);
      markInvalid(input, !!p);
      return p;
    },
  };
}
