import { t } from './i18n.ts';
import { sliderRow, switchRow } from './controls.ts';

/**
 * Kampfgeräusche und Hintergrundmusik. Lärmteppich, Musketen, Kanonen und
 * Klingen sowie der Marsch (eigene Komposition) entstehen mit Web Audio im
 * Browser; Schreie und Jubel sind CC0-Aufnahmen (public/audio/sfx, siehe
 * CREDITS.md). Jeder Spieler schaltet Lärm und Musik für sich ab; die
 * Einstellungen bleiben im Browser gespeichert.
 */
interface Settings {
  /** Gesamtschalter und Gesamtlautstärke für alles, auch den Sprecher */
  master: boolean;
  masterVolume: number;
  sfx: boolean;
  sfxVolume: number;
  music: boolean;
  musicVolume: number;
}

const STORAGE_KEY = 'risilanko.sound';
const SCREAMS = 7;
const CHEERS_SHORT = 2;
const CHEERS_LONG = 3;

function loadSettings(): Settings {
  const s: Settings = { master: true, masterVolume: 1, sfx: true, sfxVolume: 0.7, music: true, musicVolume: 0.3 };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Settings>;
    const vol = (v: unknown, d: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : d);
    return {
      master: typeof raw.master === 'boolean' ? raw.master : s.master,
      masterVolume: vol(raw.masterVolume, s.masterVolume),
      sfx: typeof raw.sfx === 'boolean' ? raw.sfx : s.sfx,
      sfxVolume: vol(raw.sfxVolume, s.sfxVolume),
      music: typeof raw.music === 'boolean' ? raw.music : s.music,
      musicVolume: vol(raw.musicVolume, s.musicVolume),
    };
  } catch {
    return s;
  }
}

const settings = loadSettings();
function save(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Speichern ist nur Komfort.
  }
}

let ctx: AudioContext | null = null;
/** Musik nur, während eine Partie läuft. */
let inGame = false;
let masterBus: GainNode;
let sfxBus: GainNode;
let musicBus: GainNode;
let noise: AudioBuffer;
const samples = new Map<string, AudioBuffer | null>();
const r = (a: number, b: number) => a + Math.random() * (b - a);

/** Startet die Tonausgabe; Browser erlauben das erst nach einer Eingabe. */
function init(): AudioContext | null {
  if (ctx) return ctx;
  try {
    ctx = new AudioContext();
  } catch {
    return null;
  }
  masterBus = ctx.createGain();
  masterBus.gain.value = masterLevel();
  masterBus.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor();
  comp.connect(masterBus);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = settings.sfx ? settings.sfxVolume : 0;
  sfxBus.connect(comp);
  musicBus = ctx.createGain();
  musicBus.gain.value = 0;
  musicBus.connect(comp);
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  for (let i = 0; i < SCREAMS; i++) void load(`scream-${i}`);
  for (let i = 0; i < CHEERS_SHORT; i++) void load(`cheer-short-${i}`);
  for (let i = 0; i < CHEERS_LONG; i++) void load(`cheer-long-${i}`);
  if (settings.music && inGame) startMusic();
  return ctx;
}

async function load(name: string): Promise<void> {
  if (!ctx || samples.has(name)) return;
  samples.set(name, null);
  try {
    const res = await fetch(`/audio/sfx/${name}.mp3`);
    if (!res.ok) return;
    samples.set(name, await ctx.decodeAudioData(await res.arrayBuffer()));
  } catch {
    // Fehlt die Datei, bleibt es still.
  }
}

function unlock(): void {
  init();
  void ctx?.resume();
}
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, unlock, { capture: true });

const live = () => !!ctx && settings.master && settings.sfx && ctx.state === 'running';

function out(node: AudioNode, pan: number, dest?: AudioNode): void {
  const p = ctx!.createStereoPanner();
  p.pan.value = pan;
  node.connect(p);
  p.connect(dest ?? sfxBus);
}

function env(g: GainNode, t: number, attack: number, peak: number, decay: number): void {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

function burst(t: number, type: BiquadFilterType, f: number, q: number, peak: number, decay: number, pan: number, dest?: AudioNode): void {
  const c = ctx!;
  const s = c.createBufferSource();
  s.buffer = noise;
  s.playbackRate.value = r(0.8, 1.2);
  const fl = c.createBiquadFilter();
  fl.type = type;
  fl.frequency.value = f;
  fl.Q.value = q;
  const g = c.createGain();
  env(g, t, 0.005, peak, decay);
  s.connect(fl).connect(g);
  out(g, pan, dest);
  s.start(t, r(0, 1.5));
  s.stop(t + decay + 0.1);
}

function tone(t: number, type: OscillatorType, f0: number, f1: number, peak: number, decay: number, pan: number, dest?: AudioNode): void {
  const c = ctx!;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + decay);
  const g = c.createGain();
  env(g, t, 0.005, peak, decay);
  o.connect(g);
  out(g, pan, dest);
  o.start(t);
  o.stop(t + decay + 0.1);
}

function sample(name: string, gain: number, pan: number, delay = 0, rate = 1): boolean {
  const buf = samples.get(name);
  if (!buf || !ctx) return false;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  s.connect(g);
  out(g, pan);
  s.start(ctx.currentTime + delay);
  return true;
}

export function musket(far = false): void {
  if (!live()) return;
  const t = ctx!.currentTime;
  const p = r(-0.8, 0.8);
  const v = far ? 0.1 : 0.4;
  burst(t, 'bandpass', r(900, 1500), 0.8, v, far ? 0.25 : 0.14, p);
  burst(t, 'lowpass', 300, 1, v * 0.8, 0.2, p);
}

export function cannon(): void {
  if (!live()) return;
  const t = ctx!.currentTime;
  const p = r(-0.5, 0.5);
  tone(t, 'sine', 110, 35, 0.8, 0.9, p);
  burst(t, 'lowpass', 700, 0.7, 0.8, 1.6, p);
  burst(t + 0.02, 'bandpass', 2000, 1, 0.25, 0.15, p);
}

function clash(): void {
  const t = ctx!.currentTime;
  const p = r(-0.9, 0.9);
  for (const f of [r(2000, 2600), r(3100, 3600), r(4500, 5200)]) tone(t, 'sine', f, f * 0.98, 0.04, r(0.15, 0.35), p);
  burst(t, 'highpass', 3000, 0.7, 0.1, 0.03, p);
}

let lastScream = -1;
/** Schrei für eine verlorene Armee. */
export function scream(delay = 0): void {
  if (!live()) return;
  let i = Math.floor(Math.random() * SCREAMS);
  if (i === lastScream) i = (i + 1) % SCREAMS;
  lastScream = i;
  sample(`scream-${i}`, r(0.35, 0.55), r(-0.8, 0.8), delay, r(0.92, 1.08));
}

/** Jubel: kurz nach einem gewonnenen Wurf, lang am Ende des Kampfes. */
export function cheer(long: boolean, pan = 0): void {
  if (!live()) return;
  const name = long ? `cheer-long-${Math.floor(Math.random() * CHEERS_LONG)}` : `cheer-short-${Math.floor(Math.random() * CHEERS_SHORT)}`;
  sample(name, long ? 0.7 : 0.35, pan);
}

// --- Lärmteppich während eines Kampfes ---
let amb: AudioBufferSourceNode | null = null;
let ambGain: GainNode | null = null;
let ambTimer = 0;

export function battleNoise(on: boolean): void {
  if (!ctx) return;
  const c = ctx;
  if (on && !amb) {
    amb = c.createBufferSource();
    amb.buffer = noise;
    amb.loop = true;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.6;
    ambGain = c.createGain();
    ambGain.gain.value = 0.0001;
    ambGain.gain.exponentialRampToValueAtTime(0.3, c.currentTime + 1.5);
    const bg = c.createGain();
    bg.gain.value = 0.25;
    amb.connect(lp).connect(ambGain);
    amb.connect(bp).connect(bg).connect(ambGain);
    ambGain.connect(sfxBus);
    amb.start();
    ambTimer = window.setInterval(() => {
      if (!live()) return;
      if (Math.random() < 0.3) clash();
      if (Math.random() < 0.25) musket(true);
      if (Math.random() < 0.02) tone(c.currentTime, 'sine', 70, 30, 0.2, 1.2, r(-0.6, 0.6));
    }, 140);
  } else if (!on && amb) {
    const a = amb;
    ambGain!.gain.setTargetAtTime(0.0001, c.currentTime, 0.6);
    window.setTimeout(() => a.stop(), 3000);
    amb = null;
    window.clearInterval(ambTimer);
  }
}

// --- Marsch: eigene Komposition für Pfeife und Trommeln, 2/4, D-Dur ---
const MELODY: [number, number][] = [
  [74, 0.5], [78, 0.5], [81, 1], [81, 0.5], [83, 0.25], [81, 0.25], [78, 1], [79, 0.5], [78, 0.5], [76, 0.5], [74, 0.5], [76, 1.5], [69, 0.5],
  [74, 0.5], [78, 0.5], [81, 0.5], [86, 0.5], [85, 0.5], [83, 0.5], [81, 0.5], [79, 0.5], [78, 0.5], [76, 0.5], [81, 0.5], [73, 0.5], [74, 1.5], [0, 0.5],
  [81, 0.5], [81, 0.25], [83, 0.25], [81, 1], [79, 0.5], [78, 0.5], [76, 1], [78, 0.5], [76, 0.5], [74, 0.5], [73, 0.5], [71, 1], [69, 1],
  [74, 0.5], [78, 0.5], [81, 0.5], [78, 0.5], [79, 0.5], [83, 0.5], [76, 0.5], [79, 0.5], [78, 0.5], [81, 0.5], [76, 0.5], [73, 0.5], [74, 1], [0, 1],
];
const ROOTS = [38, 38, 43, 45, 38, 45, 45, 38, 38, 43, 38, 45, 38, 43, 45, 38];
const BARS = 16;
const BEAT = 60 / 108;
const NOTES: [number, number, number][] = [];
{
  let b = 0;
  for (const [m, d] of MELODY) {
    if (m) NOTES.push([b, m, d]);
    b += d;
  }
}
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
let musicTimer = 0;
let nextStep = 0;
let step = 0;

function fife(t: number, m: number, beats: number): void {
  const c = ctx!;
  const len = beats * BEAT * 0.92;
  const o = c.createOscillator();
  const o2 = c.createOscillator();
  const lfo = c.createOscillator();
  const lg = c.createGain();
  const g = c.createGain();
  const g2 = c.createGain();
  o.type = 'triangle';
  o.frequency.value = hz(m);
  o2.frequency.value = hz(m) * 2;
  lfo.frequency.value = 5.5;
  lg.gain.value = hz(m) * 0.006;
  lfo.connect(lg);
  lg.connect(o.frequency);
  lg.connect(o2.frequency);
  g2.gain.value = 0.15;
  o2.connect(g2).connect(g);
  o.connect(g);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
  g.gain.setValueAtTime(0.17, t + len * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  g.connect(musicBus);
  for (const x of [o, o2, lfo]) {
    x.start(t);
    x.stop(t + len + 0.05);
  }
}

function schedule(): void {
  const c = ctx!;
  while (nextStep < c.currentTime + 0.25) {
    const bar = Math.floor(step / 8) % BARS;
    const sub = step % 8; // Sechzehntel, zwei Schläge pro Takt
    const pos = bar * 2 + sub / 4;
    const t = nextStep;
    for (const n of NOTES) if (Math.abs(n[0] - pos) < 1e-6) fife(t, n[1], n[2]);
    const root = ROOTS[bar]!;
    if (sub === 0) {
      tone(t, 'sine', 75, 42, 0.5, 0.3, 0, musicBus);
      tone(t, 'triangle', hz(root), hz(root) * 0.995, 0.22, BEAT * 0.8, 0, musicBus);
    }
    if (sub === 4) {
      tone(t, 'sine', 75, 42, 0.3, 0.3, 0, musicBus);
      tone(t, 'triangle', hz(root + 7), hz(root + 7) * 0.995, 0.22, BEAT * 0.8, 0, musicBus);
    }
    const roll = bar % 4 === 3 && sub >= 4;
    if (roll || sub === 2 || sub === 6) {
      const v = roll ? 0.08 + sub * 0.01 : 0.12;
      burst(t, 'highpass', 1800, 0.7, v, 0.11, 0, musicBus);
      tone(t, 'triangle', 190, 160, v * 0.5, 0.06, 0, musicBus);
    }
    nextStep += BEAT / 4;
    step++;
  }
}

function startMusic(): void {
  if (!ctx || musicTimer) return;
  musicBus.gain.setTargetAtTime(settings.musicVolume * 0.5, ctx.currentTime, 0.5);
  nextStep = ctx.currentTime + 0.1;
  step = 0;
  musicTimer = window.setInterval(schedule, 60);
}

function stopMusic(): void {
  if (!ctx || !musicTimer) return;
  musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  window.clearInterval(musicTimer);
  musicTimer = 0;
}

/** Beim Verlassen der Partie: Lärm und Musik aus. */
export function soundOff(): void {
  inGame = false;
  battleNoise(false);
  stopMusic();
}

/** Musik wieder an (beim Betreten der Partie), wenn der Spieler sie will. */
export function soundOn(): void {
  inGame = true;
  if (settings.music && ctx) startMusic();
}

/** Wirksame Gesamtlautstärke: 0, wenn der Ton aus ist. */
export function masterLevel(): number {
  return settings.master ? settings.masterVolume : 0;
}

const masterListeners: (() => void)[] = [];
/** Meldet Änderungen am Gesamtschalter oder an der Gesamtlautstärke (für den Sprecher). */
export function onMasterChange(fn: () => void): void {
  masterListeners.push(fn);
}

function masterChanged(): void {
  save();
  if (ctx) masterBus.gain.setTargetAtTime(masterLevel(), ctx.currentTime, 0.05);
  for (const fn of masterListeners) fn();
}

/** Gesamtschalter und Gesamtlautstärke für den Einstellungsdialog. */
export function masterSettings(): HTMLElement[] {
  return [
    switchRow(t('Ton'), settings.master, (on) => {
      settings.master = on;
      masterChanged();
    }, t('Schaltet Sprecher, Schlachtlärm und Musik zusammen ab.')),
    sliderRow(t('Gesamtlautstärke'), settings.masterVolume, (v) => {
      settings.masterVolume = v;
      masterChanged();
    }),
  ];
}

/** Schlachtlärm und Musik, je mit Schalter und Lautstärke. */
export function soundSettings(): { sfx: HTMLElement[]; music: HTMLElement[] } {
  return {
    sfx: [
      switchRow(t('Schlachtlärm'), settings.sfx, (on) => {
        settings.sfx = on;
        save();
        init();
        if (ctx) sfxBus.gain.setTargetAtTime(on ? settings.sfxVolume : 0, ctx.currentTime, 0.2);
        if (!on) battleNoise(false);
      }, t('Musketen, Kanonen, Schreie und Jubel')),
      sliderRow(t('Lautstärke Schlachtlärm'), settings.sfxVolume, (v) => {
        settings.sfxVolume = v;
        save();
        if (ctx && settings.sfx) sfxBus.gain.value = v;
      }),
    ],
    music: [
      switchRow(t('Musik'), settings.music, (on) => {
        settings.music = on;
        save();
        init();
        if (on && inGame) startMusic();
        else stopMusic();
      }, t('Marsch für Pfeife und Trommeln während der Partie')),
      sliderRow(t('Lautstärke Musik'), settings.musicVolume, (v) => {
        settings.musicVolume = v;
        save();
        if (ctx && musicTimer) musicBus.gain.value = v * 0.5;
      }),
    ],
  };
}
