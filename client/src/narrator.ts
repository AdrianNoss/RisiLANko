import { lang, t } from './i18n.ts';
import { sliderRow, switchRow } from './controls.ts';
import { masterLevel, onMasterChange } from './sound.ts';
import LINES from './narrator-lines.json';

/**
 * Der Sprecher: eigene Ansagetexte (narrator-lines.json) und vorab erzeugte
 * Audiodateien (public/audio/narrator, siehe scripts/narrator/generate.py).
 * Gesprochen wird immer Englisch; der angezeigte Text folgt der Oberfläche.
 * Einstellungen (an/aus, Lautstärke) bleiben pro Browser gespeichert.
 */
export type NarratorLang = 'de' | 'en';
export type NarratorMoment = keyof (typeof LINES)['de'];

interface Line {
  text: string;
  speak?: string;
  /** Der gesprochene Text passt nur zu dieser Karte; sonst läuft eine andere Variante. */
  onlyMap?: string;
}

interface Settings {
  on: boolean;
  volume: number;
}

const STORAGE_KEY = 'risilanko.narrator';

function loadSettings(): Settings {
  const fallback: Settings = { on: true, volume: 0.8 };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Settings>;
    return {
      on: typeof raw.on === 'boolean' ? raw.on : fallback.on,
      volume: typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : fallback.volume,
    };
  } catch {
    return fallback;
  }
}

const settings = loadSettings();
let current: HTMLAudioElement | null = null;
/** Wartende Ansagen in Reihenfolge, höchstens drei. */
let pending: string[] = [];

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Speichern ist nur Komfort.
  }
}

function play(url: string): void {
  if (current && !current.ended && !current.paused) {
    // Eine Ansage läuft: anstellen, bei Stau fallen die ältesten weg.
    pending = [...pending, url].slice(-3);
    return;
  }
  const audio = new Audio(url);
  audio.volume = settings.volume * masterLevel();
  audio.addEventListener('ended', () => {
    current = null;
    const next = pending.shift();
    if (next) play(next);
  });
  current = audio;
  audio.play().catch(() => {
    // Autoplay gesperrt oder Datei fehlt: still weiter.
    current = null;
  });
}

function stop(): void {
  pending = [];
  current?.pause();
  current = null;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}

/** Name eines Kontinents in der Sprache der Oberfläche, sonst der Kartenname. */
function continentName(id: string, mapName: string): string {
  const names = LINES.continents[lang()] as Record<string, string>;
  return names[id] ?? mapName;
}

/**
 * Wählt eine Variante, spielt die passende Audiodatei und liefert den
 * Anzeigetext. vars.continent ist die Kontinent-ID, vars.continentName der
 * Name aus der Karte (Rückfall für Karten ohne vertonte Kontinente), vars.mapId
 * die gespielte Karte für Ansagen mit onlyMap.
 */
export function say(moment: NarratorMoment, vars: Record<string, string> = {}): string {
  const spokenVariants = LINES.en[moment] as Line[];
  const index = Math.floor(Math.random() * spokenVariants.length);
  const spokenLine = spokenVariants[index] ?? spokenVariants[0]!;
  // Anzeigetext: bei englischer Oberfläche dieselbe Variante, sonst eine deutsche.
  const shownVariants = LINES[lang()][moment] as Line[];
  const line = lang() === 'en' ? spokenLine : (shownVariants[index] ?? shownVariants[0]!);
  const continentId = vars.continent ?? '';
  const known = continentId in (LINES.continents.en as Record<string, string>);
  const filled = fill(line.text, { ...vars, continent: continentName(continentId, vars.continentName ?? continentId) });
  const text = filled.charAt(0).toUpperCase() + filled.slice(1);
  if (settings.on && masterLevel() > 0) {
    const fits = (l: Line) => !l.onlyMap || l.onlyMap === vars.mapId;
    const audioIndex = fits(spokenLine) ? index : spokenVariants.findIndex(fits);
    if (audioIndex < 0) return text;
    const audioLine = spokenVariants[audioIndex]!;
    const spoken = audioLine.speak ?? audioLine.text;
    if (!spoken.includes('{continent}')) play(`/audio/narrator/en/${moment}-${audioIndex}.mp3`);
    else if (known) play(`/audio/narrator/en/${moment}-${continentId}-${audioIndex}.mp3`);
  }
  return text;
}

const STAGES: Record<NarratorLang, Record<number, string>> = {
  de: { 1: 'Grenzgefecht', 2: 'Kriegsbeute', 3: 'Masseninvasion', 4: 'Normaler Angriff', 5: 'Vorstoß' },
  en: { 1: 'Border clash', 2: 'Spoils of war', 3: 'Mass invasion', 4: 'Standard attack', 5: 'Surge attack' },
};

/** Namen der Angriffsarten (nach Kampfstufe) in der Sprache der Oberfläche. */
export const STAGE_NAMES = STAGES[lang()];

onMasterChange(() => {
  if (masterLevel() === 0) stop();
  else if (current) current.volume = settings.volume * masterLevel();
});

/** Sprecher im Einstellungsdialog: an/aus, Sprache, Lautstärke. */
export function narratorSettings(): HTMLElement[] {
  return [
    switchRow(t('Sprecher'), settings.on, (on) => {
      settings.on = on;
      if (!on) stop();
      save();
    }, t('Sagt Phasen, Kampfstufen und Siege an')),
    sliderRow(t('Lautstärke Sprecher'), settings.volume, (v) => {
      settings.volume = v;
      if (current) current.volume = v * masterLevel();
      save();
    }),
  ];
}

/** Beim Verlassen der Partie verstummen. */
export function silence(): void {
  stop();
}
