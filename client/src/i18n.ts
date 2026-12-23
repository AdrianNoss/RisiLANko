import { EN } from './i18n-en.ts';

/**
 * Oberflächensprache. Die deutschen Texte stehen direkt im Code und dienen als
 * Schlüssel; i18n-en.ts liefert die englische Fassung. Ohne gespeicherte Wahl
 * entscheidet die Browsersprache: Deutsch für de-*, sonst Englisch.
 */
export type Lang = 'de' | 'en';

const STORAGE_KEY = 'risilanko.lang';

function detect(): Lang {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'de' || stored === 'en') return stored;
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    const code = l.toLowerCase().slice(0, 2);
    if (code === 'de') return 'de';
    if (code === 'en') return 'en';
  }
  return 'en';
}

let current: Lang = detect();
document.documentElement.lang = current;

export function lang(): Lang {
  return current;
}

/** true, wenn die Sprache ausdrücklich gewählt wurde und nicht vom Browser kommt. */
export function langChosen(): boolean {
  return localStorage.getItem(STORAGE_KEY) !== null;
}

/** Speichert die Wahl und lädt die Seite neu, damit alle Texte wechseln. */
export function setLang(next: Lang): void {
  localStorage.setItem(STORAGE_KEY, next);
  if (next === current) return;
  current = next;
  location.reload();
}

/**
 * Übersetzt einen deutschen Text. Platzhalter wie {n} werden nach der
 * Übersetzung ersetzt, damit die Satzstellung je Sprache frei bleibt.
 */
export function t(de: string, vars?: Record<string, string | number>): string {
  let s = current === 'en' ? (EN[de] ?? de) : de;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return s;
}

/** Wählt zwischen Einzahl und Mehrzahl, z. B. tn(n, '{n} Armee', '{n} Armeen'). */
export function tn(n: number, one: string, many: string, vars?: Record<string, string | number>): string {
  return t(n === 1 ? one : many, { n, ...vars });
}

// Namen auf Karten: map.json kann je Gebiet und Kontinent "names": {"en": "..."} tragen.
const placeNames = new Map<string, string>();

export function registerPlaceNames(entries: { name: string; names?: Record<string, string> }[]): void {
  for (const e of entries) {
    const tr = e.names?.[current];
    if (tr) placeNames.set(e.name, tr);
  }
}

/** Name einer Karte oder eines Eintrags mit names-Feld in der aktuellen Sprache. */
export function localName(e: { name: string; names?: Record<string, string> }): string {
  return e.names?.[current] ?? e.name;
}

/**
 * Karte als Objekt im Siegestext ("... hat das Saarland erobert"). Die
 * mitgelieferten Karten stehen mit passendem Artikel hier; bei eigenen Karten
 * ist der Artikel unbekannt, daher "die Karte „Name“".
 */
export function conquestName(map: { id: string; name: string; names?: Record<string, string> }): string {
  switch (map.id) {
    case 'erde':
      return t('die Welt');
    case 'saarland':
      return t('das Saarland');
    case 'deutschland':
    case 'mainzweiler':
      return localName(map);
    default:
      return t('die Karte „{name}“', { name: localName(map) });
  }
}

/** Übersetzter Orts- oder Kontinentname, sonst der Name aus der Karte. */
export function place(name: string): string {
  return placeNames.get(name) ?? name;
}

// Meldungen des Servers kommen auf Deutsch. Sie werden hier über Muster
// übersetzt; {} steht für einen eingesetzten Wert (Name, Zahl).
type Pattern = { re: RegExp; en: string };
let serverPatterns: Pattern[] | null = null;

function compilePatterns(): Pattern[] {
  const out: Pattern[] = [];
  for (const [de, en] of Object.entries(EN)) {
    if (!de.includes('{}')) continue;
    const re = new RegExp('^' + de.split('{}').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)') + '$');
    out.push({ re, en });
  }
  return out;
}

/** Übersetzt eine Meldung des Servers; Unbekanntes bleibt Deutsch. */
export function tServer(message: string): string {
  if (current === 'de' || !message) return message;
  const direct = EN[message];
  if (direct) return direct;
  serverPatterns ??= compilePatterns();
  for (const p of serverPatterns) {
    const m = p.re.exec(message);
    if (!m) continue;
    let i = 1;
    return p.en.replace(/\{\}/g, () => {
      const v = (m[i++] ?? '').replace(/^"|"$/g, '');
      if (EN[v]) return EN[v];
      const inner = v.length > 12 ? tServer(v) : v;
      return inner !== v ? inner : place(v);
    });
  }
  return message;
}

/** Auftrag einer geheimen Mission in der aktuellen Sprache. */
export function missionText(m: { text: string; texts?: Record<string, string> }): string {
  return m.texts?.[current] ?? tServer(m.text);
}

/**
 * Wie t(), aber Platzhalter dürfen DOM-Knoten sein (z. B. ein farbiger Name).
 * Liefert die Teile zum Einfügen in h(...).
 */
export function tNodes(de: string, vars: Record<string, Node | string | number>): (Node | string)[] {
  const s = current === 'en' ? (EN[de] ?? de) : de;
  const out: (Node | string)[] = [];
  let last = 0;
  for (const m of s.matchAll(/\{(\w+)\}/g)) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const v = vars[m[1]!];
    out.push(v === undefined ? m[0] : typeof v === 'number' ? String(v) : v);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
