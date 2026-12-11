import { h } from './dom.ts';
import LINES from './narrator-lines.json';

/**
 * Der Sprecher: eigene Ansagetexte (narrator-lines.json) und vorab erzeugte
 * Audiodateien (public/audio/narrator, siehe scripts/narrator/generate.py).
 * Einstellungen (an/aus, Sprache, Lautstärke) bleiben pro Browser gespeichert.
 */
export type NarratorLang = 'de' | 'en';
export type NarratorMoment = keyof (typeof LINES)['de'];

interface Line {
  text: string;
  speak?: string;
}

interface Settings {
  on: boolean;
  lang: NarratorLang;
  volume: number;
}

const STORAGE_KEY = 'risilanko.narrator';

function loadSettings(): Settings {
  const fallback: Settings = { on: true, lang: 'de', volume: 0.8 };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Settings>;
    return {
      on: typeof raw.on === 'boolean' ? raw.on : fallback.on,
      lang: raw.lang === 'en' ? 'en' : 'de',
      volume: typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : fallback.volume,
    };
  } catch {
    return fallback;
  }
}

const settings = loadSettings();
let current: HTMLAudioElement | null = null;
let pending: string | null = null;

function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Speichern ist nur Komfort.
  }
}

function play(url: string): void {
  if (current && !current.ended && !current.paused) {
    // Eine Ansage läuft: nur die jüngste wartende behalten.
    pending = url;
    return;
  }
  const audio = new Audio(url);
  audio.volume = settings.volume;
  audio.addEventListener('ended', () => {
    current = null;
    const next = pending;
    pending = null;
    if (next) play(next);
  });
  current = audio;
  audio.play().catch(() => {
    // Autoplay gesperrt oder Datei fehlt: still weiter.
    current = null;
  });
}

function stop(): void {
  pending = null;
  current?.pause();
  current = null;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}

/** Name eines Kontinents in der Sprechersprache, sonst der Kartenname. */
function continentName(id: string, mapName: string): string {
  const names = LINES.continents[settings.lang] as Record<string, string>;
  return names[id] ?? mapName;
}

/**
 * Wählt eine Variante, spielt die passende Audiodatei und liefert den
 * Anzeigetext. vars.continent ist die Kontinent-ID, vars.continentName der
 * Name aus der Karte (Rückfall für Karten ohne vertonte Kontinente).
 */
export function say(moment: NarratorMoment, vars: Record<string, string> = {}): string {
  const variants = LINES[settings.lang][moment] as Line[];
  const index = Math.floor(Math.random() * variants.length);
  const line = variants[index] ?? variants[0]!;
  const continentId = vars.continent ?? '';
  const known = continentId in (LINES.continents[settings.lang] as Record<string, string>);
  const text = fill(line.text, { ...vars, continent: continentName(continentId, vars.continentName ?? continentId) });
  if (settings.on) {
    const spoken = line.speak ?? line.text;
    if (!spoken.includes('{continent}')) play(`/audio/narrator/${settings.lang}/${moment}-${index}.mp3`);
    else if (known) play(`/audio/narrator/${settings.lang}/${moment}-${continentId}-${index}.mp3`);
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const STAGES: Record<NarratorLang, Record<number, string>> = {
  de: { 1: 'Grenzgefecht', 2: 'Mehrfrontenangriff', 3: 'Angriff', 4: 'Vorstoß' },
  en: { 1: 'Border clash', 2: 'Multi-front assault', 3: 'Attack', 4: 'Surge' },
};

/** Namen der Kampfstufen; die Oberfläche bleibt deutsch. */
export const STAGE_NAMES = STAGES.de;

/** Bedienelemente für die Spielleiste: an/aus, Sprache, Lautstärke. */
export function narratorControls(): HTMLElement {
  const toggle = h('button', { type: 'button', class: 'narrator-toggle', title: 'Sprecher an/aus' });
  const showToggle = () => {
    toggle.textContent = settings.on ? '🔊' : '🔇';
    toggle.setAttribute('aria-pressed', String(settings.on));
    toggle.setAttribute('aria-label', settings.on ? 'Sprecher ausschalten' : 'Sprecher einschalten');
  };
  showToggle();
  toggle.addEventListener('click', () => {
    settings.on = !settings.on;
    if (!settings.on) stop();
    save();
    showToggle();
  });

  const lang = h(
    'select',
    { class: 'narrator-lang', 'aria-label': 'Sprache des Sprechers', title: 'Sprache des Sprechers' },
    h('option', { value: 'de' }, 'DE'),
    h('option', { value: 'en' }, 'EN'),
  );
  lang.value = settings.lang;
  lang.addEventListener('change', () => {
    settings.lang = lang.value === 'en' ? 'en' : 'de';
    save();
  });

  const volume = h('input', {
    type: 'range',
    min: '0',
    max: '1',
    step: '0.05',
    class: 'narrator-volume',
    'aria-label': 'Lautstärke des Sprechers',
    title: 'Lautstärke',
  });
  volume.value = String(settings.volume);
  volume.addEventListener('input', () => {
    settings.volume = Number(volume.value);
    if (current) current.volume = settings.volume;
    save();
  });

  return h('span', { class: 'narrator-controls' }, toggle, lang, volume);
}

/** Beim Verlassen der Partie verstummen. */
export function silence(): void {
  stop();
}
