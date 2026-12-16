import { t } from './i18n.ts';
import { sliderRow, switchRow } from './controls.ts';
import { h } from './dom.ts';

/**
 * Kampfgeräusche und Hintergrundmusik. Lärmteppich, Musketen, Kanonen und
 * Klingen sowie der Marsch (eigene Komposition) entstehen mit Web Audio im
 * Browser; Schreie und Jubel sind CC0-Aufnahmen (public/audio/sfx, siehe
 * CREDITS.md). Hat der Admin eigene Stücke hochgeladen, spielt jeder Browser
 * sie in zufälliger Reihenfolge, auf Wunsch abwechselnd mit dem Marsch.
 * Jeder Spieler schaltet Lärm und Musik für sich ab; die Einstellungen
 * bleiben im Browser gespeichert.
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
let comp: DynamicsCompressorNode;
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
  comp = ctx.createDynamicsCompressor();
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

async function load(name: string, url = `/audio/sfx/${name}.mp3`): Promise<void> {
  if (!ctx || samples.has(name)) return;
  samples.set(name, null);
  try {
    const res = await fetch(url);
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

/** Chat-Easter-Egg (/aquaman, /autobahn): wird beim ersten Mal geladen. */
export async function easterEgg(name: string): Promise<void> {
  if (!/^[a-z]+$/.test(name) || !live()) return;
  const key = `easteregg-${name}`;
  await load(key, `/audio/easteregg/${name}.mp3`);
  sample(key, 1, 0);
}

export function musket(far = false): void {
  if (!live()) return;
  const t = ctx!.currentTime;
  const p = r(-0.8, 0.8);
  const v = far ? 0.1 : 0.4;
  burst(t, 'bandpass', r(900, 1500), 0.8, v, far ? 0.25 : 0.14, p);
  burst(t, 'lowpass', 300, 1, v * 0.8, 0.2, p);
}

export function cannon(far = false): void {
  if (!live()) return;
  const t = ctx!.currentTime;
  const p = r(-0.5, 0.5);
  const v = far ? 0.25 : 1;
  tone(t, 'sine', 110, 35, 0.8 * v, 0.9, p);
  burst(t, 'lowpass', far ? 400 : 700, 0.7, 0.8 * v, far ? 1.1 : 1.6, p);
  if (!far) burst(t + 0.02, 'bandpass', 2000, 1, 0.25, 0.15, p);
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

// --- Kampfgeräusche im Hintergrund ---
// Kein Dauerrauschen: nur Klingen, vereinzelte Musketen und ab und zu eine
// Kanone in der Ferne, zufällig verteilt.
let ambTimer = 0;
let ambStart = 0;

export function battleNoise(on: boolean): void {
  if (!ctx) return;
  if (on && !ambTimer) {
    ambStart = performance.now();
    ambTimer = window.setInterval(() => {
      if (!live()) return;
      // Die erste Sekunde baut sich der Lärm langsam auf.
      const ramp = Math.min(1, (performance.now() - ambStart) / 1000);
      if (Math.random() < 0.22 * ramp) clash();
      if (Math.random() < 0.035 * ramp) musket(true);
      if (Math.random() < 0.006 * ramp) cannon(true);
    }, 140);
  } else if (!on && ambTimer) {
    window.clearInterval(ambTimer);
    ambTimer = 0;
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
let musicTimer = 0; // Marsch läuft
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

// --- Wiedergabeliste: eigene Stücke vom Server und der Marsch ---
interface Track {
  id: string;
  title: string;
}
/** null = eingebauter Marsch */
type Entry = Track | null;
let playlist: Entry[] = [null];
/** Siegesmusik aus dem Admin-Panel, läuft nur am Partieende. */
let victory: Track | null = null;
let queue: Entry[] = [];
let current: Entry | undefined;
let playing = false;
let failures = 0;
let marchTimer = 0;
let audio: HTMLAudioElement | null = null;
let pauseTimer = 0;
/** So lange läuft der Marsch, wenn danach eigene Stücke kommen. */
const MARCH_ROUNDS = 4;
const nowListeners: (() => void)[] = [];

async function loadPlaylist(): Promise<void> {
  try {
    const res = await fetch('/api/music');
    if (!res.ok) return;
    const data = (await res.json()) as { builtin: boolean; tracks: Track[]; victory?: Track | null };
    victory = data.victory ?? null;
    const next: Entry[] = [...data.tracks];
    if (data.builtin || next.length === 0) next.push(null);
    if (JSON.stringify(next) === JSON.stringify(playlist)) return;
    const before = playlist.length;
    playlist = next;
    queue = [];
    if (!playing || current === undefined || (victory && current?.id === victory.id)) return;
    if (current === null) {
      // Kamen gerade die ersten eigenen Stücke dazu, mit einem davon beginnen.
      if (before === 1 && playlist.length > 1) nextTrack();
      else if (playlist.length > 1) armMarchEnd();
      else window.clearTimeout(marchTimer);
    } else if (!playlist.some((e) => e?.id === current?.id)) {
      // Das laufende Stück wurde gelöscht.
      nextTrack();
    }
  } catch {
    // Ohne Server-Liste bleibt es beim Marsch.
  }
}

/** Nächster Eintrag, gemischt, ohne denselben direkt zweimal. */
function pick(): Entry {
  if (queue.length === 0) {
    queue = [...playlist];
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j]!, queue[i]!];
    }
    if (queue.length > 1 && queue[0]?.id === current?.id) queue.push(queue.shift()!);
  }
  return queue.shift()!;
}

function audioEl(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'auto';
  ctx!.createMediaElementSource(audio).connect(musicBus);
  audio.addEventListener('ended', () => nextTrack());
  audio.addEventListener('error', () => {
    if (!playing || !audio?.getAttribute('src')) return;
    failures++;
    nextTrack();
  });
  audio.addEventListener('playing', () => {
    failures = 0;
  });
  return audio;
}

function stopMarch(): void {
  window.clearInterval(musicTimer);
  window.clearTimeout(marchTimer);
  musicTimer = 0;
  marchTimer = 0;
}

function armMarchEnd(): void {
  window.clearTimeout(marchTimer);
  marchTimer = window.setTimeout(nextTrack, MARCH_ROUNDS * BARS * 2 * BEAT * 1000);
}

function nextTrack(): void {
  if (!ctx || !playing) return;
  stopMarch();
  // Lässt sich kein Stück abspielen, bleibt es beim Marsch.
  const entry = failures >= playlist.length ? null : pick();
  current = entry;
  if (entry === null) {
    if (audio) audio.pause();
    nextStep = ctx.currentTime + 0.1;
    step = 0;
    musicTimer = window.setInterval(schedule, 60);
    if (playlist.length > 1 && failures < playlist.length) armMarchEnd();
  } else {
    const el = audioEl();
    el.src = `/music/${encodeURIComponent(entry.id)}`;
    el.play().catch(() => {
      // Fehler meldet das error-Ereignis.
    });
  }
  for (const fn of nowListeners) fn();
  // Neue oder gelöschte Stücke aus dem Admin-Panel mitbekommen.
  void loadPlaylist();
}

function startMusic(): void {
  if (!ctx || playing) return;
  playing = true;
  failures = 0;
  window.clearTimeout(pauseTimer);
  musicBus.gain.setTargetAtTime(settings.musicVolume * 0.5, ctx.currentTime, 0.5);
  nextTrack();
}

function stopMusic(): void {
  if (!ctx || !playing) return;
  playing = false;
  musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.4);
  stopMarch();
  // Nach dem Ausblenden anhalten.
  pauseTimer = window.setTimeout(() => {
    if (!playing) audio?.pause();
  }, 1500);
  current = undefined;
  for (const fn of nowListeners) fn();
}

/**
 * Spielt am Partieende die Siegesmusik, falls der Admin eine gewählt hat und
 * der Spieler Musik hört. Danach geht die normale Liste weiter.
 */
export function victoryMusic(): void {
  if (!ctx || !playing || !victory) return;
  stopMarch();
  current = victory;
  const el = audioEl();
  el.src = `/music/${encodeURIComponent(victory.id)}`;
  el.play().catch(() => {
    // Fehler meldet das error-Ereignis, dann geht die Liste weiter.
  });
  for (const fn of nowListeners) fn();
}

// --- Siegesfanfare ---
// Eigene kurze Fanfare aus Blechbläser-Stimmen und Pauken, mit Web Audio
// erzeugt. Läuft, wenn Schlachtlärm oder Musik an ist; die Musik wird so
// lange leiser.
const FANFARE_SECONDS = 3.4;

function brass(dest: AudioNode, t: number, freq: number, dur: number, peak: number, pan: number): void {
  const c = ctx!;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
  g.gain.setTargetAtTime(peak * 0.75, t + 0.05, 0.08);
  g.gain.setTargetAtTime(0.0001, t + dur, 0.06);
  // Blechklang: Filter öffnet beim Anblasen und schließt sich etwas.
  const fl = c.createBiquadFilter();
  fl.type = 'lowpass';
  fl.Q.value = 2;
  fl.frequency.setValueAtTime(freq * 1.5, t);
  fl.frequency.exponentialRampToValueAtTime(freq * 7, t + 0.05);
  fl.frequency.setTargetAtTime(freq * 4.5, t + 0.08, 0.15);
  const vib = c.createOscillator();
  vib.frequency.value = 5.5;
  const vibDepth = c.createGain();
  vibDepth.gain.setValueAtTime(0, t);
  vibDepth.gain.linearRampToValueAtTime(dur > 0.6 ? freq * 0.006 : 0, t + Math.min(dur, 0.5));
  vib.connect(vibDepth);
  for (const [type, det, lvl] of [['sawtooth', -4, 0.6], ['sawtooth', 5, 0.6], ['square', 0, 0.25]] as const) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = det;
    vibDepth.connect(o.frequency);
    const lg = c.createGain();
    lg.gain.value = lvl;
    o.connect(lg).connect(fl);
    o.start(t);
    o.stop(t + dur + 0.4);
  }
  vib.start(t);
  vib.stop(t + dur + 0.4);
  fl.connect(g);
  out(g, pan, dest);
}

function timpani(dest: AudioNode, t: number, peak: number): void {
  tone(t, 'sine', 98, 82, peak, 0.9, 0, dest);
  tone(t, 'sine', 196, 160, peak * 0.3, 0.4, 0, dest);
  burst(t, 'lowpass', 500, 0.8, peak * 0.35, 0.25, 0, dest);
}

/** Spielt die Siegesfanfare und gibt ihre Länge in Sekunden zurück (0 = still). */
export function fanfare(): number {
  if (!ctx || !settings.master || ctx.state !== 'running' || (!settings.sfx && !settings.music)) return 0;
  const c = ctx;
  const level = settings.sfx ? settings.sfxVolume : settings.musicVolume * 1.6;
  const bus = c.createGain();
  bus.gain.value = 0.32 * Math.min(1, level);
  bus.connect(comp);
  const t0 = c.currentTime + 0.05;
  const n = (semis: number) => 261.63 * Math.pow(2, semis / 12);
  const C4 = 0, E4 = 4, G4 = 7, C5 = 12, E5 = 16, G5 = 19, C3 = -12, G3 = -5;
  // [Einsatz in Achteln, Länge in Sekunden, Ton] je Stimme
  const lead: [number, number, number][] = [[0, 0.12, G4], [1, 0.12, G4], [2, 0.12, G4], [3, 0.5, C5], [7, 0.14, G4], [8, 0.14, C5], [9, 0.14, E5], [10, 1.45, G5]];
  const second: [number, number, number][] = [[0, 0.12, E4], [1, 0.12, E4], [2, 0.12, E4], [3, 0.5, G4], [7, 0.14, E4], [8, 0.14, G4], [9, 0.14, C5], [10, 1.45, E5]];
  const low: [number, number, number][] = [[3, 0.55, C3], [7, 0.4, G3], [10, 1.45, C3]];
  const eighth = 0.155;
  for (const [at, d, s] of lead) brass(bus, t0 + at * eighth, n(s), d, 0.5, -0.25);
  for (const [at, d, s] of second) brass(bus, t0 + at * eighth, n(s), d, 0.35, 0.25);
  for (const [at, d, s] of low) brass(bus, t0 + at * eighth, n(s), d, 0.4, 0);
  timpani(bus, t0 + 3 * eighth, 0.9);
  // Wirbel vor dem Schlusston
  for (let i = 0; i < 8; i++) timpani(bus, t0 + 7 * eighth + i * (3 * eighth) / 8, 0.25 + i * 0.05);
  timpani(bus, t0 + 10 * eighth, 1);
  timpani(bus, t0 + 10 * eighth + 1.45, 0.7);
  window.setTimeout(() => bus.disconnect(), (FANFARE_SECONDS + 1.5) * 1000);
  // Musik während der Fanfare leiser
  if (playing) {
    musicBus.gain.setTargetAtTime(settings.musicVolume * 0.08, c.currentTime, 0.1);
    musicBus.gain.setTargetAtTime(settings.musicVolume * 0.5, c.currentTime + FANFARE_SECONDS, 0.4);
  }
  return FANFARE_SECONDS;
}

/** Titel des laufenden Stücks; null = Marsch, undefined = keine Musik. */
function nowPlaying(): string | null | undefined {
  if (current === undefined) return undefined;
  return current === null ? null : current.title;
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
  void loadPlaylist();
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

/** Taste M: Ton an oder aus. Gibt den neuen Zustand zurück. */
export function toggleMaster(): boolean {
  settings.master = !settings.master;
  masterChanged();
  return settings.master;
}

/** Tasten + und -: Gesamtlautstärke in Zehnerschritten. Gibt den neuen Wert zurück. */
export function stepMasterVolume(delta: number): number {
  settings.masterVolume = Math.round(Math.min(1, Math.max(0, settings.masterVolume + delta)) * 20) / 20;
  // Lauter stellen schaltet einen abgeschalteten Ton wieder ein.
  if (delta > 0) settings.master = true;
  masterChanged();
  return settings.masterVolume;
}

/** Gesamtschalter und Gesamtlautstärke für den Einstellungsdialog. */
export function masterSettings(): HTMLElement[] {
  const toggle = switchRow(t('Ton'), settings.master, (on) => {
    settings.master = on;
    masterChanged();
  }, t('Schaltet Sprecher, Schlachtlärm und Musik zusammen ab (Taste M).'));
  const slider = sliderRow(t('Gesamtlautstärke'), settings.masterVolume, (v) => {
    settings.masterVolume = v;
    masterChanged();
  });
  // Tastenkürzel ändern die Werte auch bei geschlossenem Dialog.
  const input = toggle.querySelector('input') as HTMLInputElement;
  const range = slider.querySelector('input') as HTMLInputElement;
  const value = slider.querySelector('.setting-value') as HTMLElement;
  onMasterChange(() => {
    input.checked = settings.master;
    range.value = String(settings.masterVolume);
    value.textContent = `${Math.round(settings.masterVolume * 100)} %`;
  });
  return [toggle, slider];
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
      }, t('Klingen, Musketen, Kanonen, Schreie und Jubel')),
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
      }, t('Marsch oder eigene Stücke vom Server, während der Partie')),
      sliderRow(t('Lautstärke Musik'), settings.musicVolume, (v) => {
        settings.musicVolume = v;
        save();
        if (ctx && playing) musicBus.gain.value = v * 0.5;
      }),
      nowPlayingRow(),
    ],
  };
}

/** Zeile „Läuft gerade“ mit Knopf fürs nächste Stück. */
function nowPlayingRow(): HTMLElement {
  const title = h('span', { class: 'setting-hint' });
  const skip = h('button', { type: 'button', class: 'text', onclick: () => nextTrack() }, t('Nächstes Stück'));
  const update = () => {
    const now = nowPlaying();
    title.textContent = now === undefined ? t('Läuft nur während der Partie.') : now === null ? t('Marsch für Pfeife und Trommeln') : now;
    skip.style.display = now === undefined || playlist.length < 2 ? 'none' : '';
  };
  nowListeners.push(update);
  update();
  return h('div', { class: 'setting-row' }, h('span', { class: 'setting-text' }, h('span', { class: 'setting-label' }, t('Läuft gerade')), title), skip);
}
