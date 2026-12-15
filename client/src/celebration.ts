import { h } from './dom.ts';
import { t } from './i18n.ts';

/**
 * Siegesfeier am Partieende: Konfettiregen über der Karte und ein Banner in
 * der Mitte, das sagt, wer warum gewonnen hat. Die Fanfare spielt game.ts
 * über sound.ts. Bei „Bewegung reduzieren“ bleibt das Konfetti weg.
 */
export interface Celebration {
  /** Feldherren oder Teamname */
  who: string;
  /** Warum: Welt erobert, Rundenlimit, Mission … */
  why: string;
  /** Kleine Zeile über dem Namen, etwa die Runde */
  kicker: string;
  /** Farben der Sieger, fürs Konfetti und die Wappenpunkte */
  colors: string[];
}

const GOLD = ['#d4a017', '#f1c75b', '#b8860b'];
const PARCHMENT = ['#f7efdc', '#8c2a22'];

/** Zeigt die Feier in host und gibt eine Funktion zum Beenden zurück. */
export function celebrate(host: HTMLElement, c: Celebration): () => void {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const layer = h('div', { class: 'victory-layer' });
  let stopConfetti = () => {};
  if (!reduced) {
    const canvas = h('canvas', { class: 'victory-confetti', 'aria-hidden': 'true' }) as HTMLCanvasElement;
    layer.append(canvas);
    stopConfetti = confetti(canvas, [...c.colors, ...c.colors, ...GOLD, ...PARCHMENT]);
  }
  let close = () => {};
  const banner = h(
    'div',
    { class: 'victory-banner', role: 'status', 'aria-live': 'assertive', title: t('Klicken zum Schließen'), onclick: () => close() },
    h('div', { class: 'vb-ribbon' }, h('span', {}, t('Sieg!'))),
    h('div', { class: 'vb-kicker' }, c.kicker),
    h('div', { class: 'vb-who' }, ...c.colors.slice(0, 5).map((col) => h('i', { class: 'vb-crest', style: `background:${col}` })), h('span', {}, c.who)),
    h('div', { class: 'vb-why' }, c.why),
  );
  layer.append(banner);
  host.append(layer);
  let closed = false;
  close = () => {
    if (closed) return;
    closed = true;
    layer.classList.add('leaving');
    window.setTimeout(() => {
      stopConfetti();
      layer.remove();
    }, 600);
  };
  return close;
}

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  spin: number;
  flip: number;
  color: string;
}

/** Konfetti fällt etwa 13 Sekunden lang, die ersten zehn kommt Nachschub. */
function confetti(canvas: HTMLCanvasElement, colors: string[]): () => void {
  const g = canvas.getContext('2d');
  if (!g) return () => {};
  const pieces: Piece[] = [];
  const start = performance.now();
  let last = start;
  let frame = 0;
  let w = 0;
  let hgt = 0;
  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    hgt = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const spawn = (n: number, burst: boolean) => {
    for (let i = 0; i < n; i++) {
      const fromSide = burst && Math.random() < 0.5;
      pieces.push({
        // Erster Schwall: aus den beiden unteren Ecken nach oben geschossen.
        x: burst ? (fromSide ? w * 0.02 : w * 0.98) : Math.random() * w,
        y: burst ? hgt * 0.95 : -20 - Math.random() * 60,
        vx: burst ? (fromSide ? 1 : -1) * (180 + Math.random() * 380) : -30 + Math.random() * 60,
        vy: burst ? -(500 + Math.random() * 500) : 60 + Math.random() * 90,
        w: 6 + Math.random() * 7,
        h: 9 + Math.random() * 9,
        rot: Math.random() * Math.PI * 2,
        spin: -8 + Math.random() * 16,
        flip: Math.random() * Math.PI * 2,
        color: colors[Math.floor(Math.random() * colors.length)] ?? '#d4a017',
      });
    }
  };
  spawn(Math.round(Math.min(220, w / 5)), true);
  let rain = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const age = (now - start) / 1000;
    if (canvas.clientWidth !== w || canvas.clientHeight !== hgt) resize();
    // Regen von oben, dichter am Anfang
    if (age < 10) {
      rain += dt * (w / 9) * (1 - age / 11);
      const n = Math.floor(rain);
      rain -= n;
      spawn(n, false);
    }
    g.clearRect(0, 0, w, hgt);
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i]!;
      // Luftwiderstand: schnelle Stücke bremsen, alle sinken langsam
      p.vx *= 1 - 1.6 * dt;
      p.vy += 520 * dt;
      p.vy = Math.min(p.vy, 140 + Math.sin(p.flip) * 30);
      p.x += (p.vx + Math.sin(p.flip * 1.3) * 25) * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      p.flip += 6 * dt;
      if (p.y > hgt + 30) {
        pieces.splice(i, 1);
        continue;
      }
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.scale(1, Math.cos(p.flip));
      g.fillStyle = p.color;
      g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      g.restore();
    }
    if (age < 5 || pieces.length > 0) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
