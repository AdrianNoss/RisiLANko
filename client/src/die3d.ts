import { DICE_CLASSES, defaultDice } from './dice.ts';
import { h } from './dom.ts';

/**
 * Zwölfseitiger Farbwürfel (Dodekaeder) als CSS-3D: zwölf fünfeckige Flächen,
 * beschriftet nach der Würfeltabelle seiner Farbe. Beim Rollen taumelt er um
 * alle drei Achsen und bleibt mit dem gewürfelten Auge gerade nach vorn stehen.
 */

type Vec = [number, number, number];

/** Kantenlänge in Pixeln; der ganze Würfel ist etwa 2,7-mal so breit. */
const EDGE = 19;
const PHI = (1 + Math.sqrt(5)) / 2;
/** Lichtrichtung: von oben links vorn (CSS: y zeigt nach unten, z zum Betrachter). */
const LIGHT = norm([-0.45, -0.65, 0.62]);

function norm(v: Vec): Vec {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

interface Face {
  /** Achsen der Fläche: y von der ersten Ecke weg (CSS: y nach unten), z = Außennormale, x = y × z */
  x: Vec;
  y: Vec;
  z: Vec;
  /** CSS für Lage und Umriss */
  matrix: string;
  clip: string;
  size: number;
}

/** Die zwölf Flächen eines Dodekaeders, einmal berechnet. */
const FACES: Face[] = (() => {
  const i = 1 / PHI;
  const verts: Vec[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    for (const c of [-1, 1]) verts.push([a, b, c]);
    verts.push([0, a * i, b * PHI], [a * i, b * PHI, 0], [a * PHI, 0, b * i]);
  }
  const scale = EDGE / (2 / PHI);
  const normals: Vec[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) normals.push(norm([0, a * PHI, b]), norm([a * PHI, b, 0]), norm([a, 0, b * PHI]));
  return normals.map((n) => {
    // Die fünf Ecken einer Fläche liegen am weitesten in Richtung ihrer Normalen.
    const corners = [...verts].sort((p, q) => dot(q, n) - dot(p, n)).slice(0, 5);
    const c = corners.reduce<Vec>((s, p) => [s[0] + p[0] / 5, s[1] + p[1] / 5, s[2] + p[2] / 5], [0, 0, 0]);
    const z = n;
    // Eine Ecke zeigt nach oben (CSS-y nach unten), damit Fünfeck und Zahl aufrecht stehen.
    const y = norm(sub(c, corners[0]!));
    const x = cross(y, z);
    const r = Math.hypot(...sub(corners[0]!, c)) * scale;
    const size = 2 * r;
    const clip = corners
      .map((p) => {
        const d = sub(p, c);
        return [Math.atan2(dot(d, y), dot(d, x)), (r + dot(d, x) * scale) / size, (r + dot(d, y) * scale) / size] as const;
      })
      .sort((p, q) => p[0] - q[0])
      .map(([, u, v]) => `${(u * 100).toFixed(2)}% ${(v * 100).toFixed(2)}%`)
      .join(', ');
    const t = c.map((v) => v * scale);
    const m = [...x, 0, ...y, 0, ...z, 0, t[0]!, t[1]!, t[2]!, 1];
    return { x, y, z, size, clip: `polygon(${clip})`, matrix: `matrix3d(${m.map((v) => +v.toFixed(5)).join(',')})` };
  });
})();

/** Reihenfolge, in der die Augen auf die Flächen verteilt werden, damit gleiche Augen nicht nebeneinander klumpen. */
const SPREAD = [0, 11, 4, 7, 2, 9, 1, 10, 5, 6, 3, 8];

/** Beschriftung der zwölf Flächen aus der Tabelle „Seiten je Auge“ (auf 12 hochgerechnet, falls sie anders summiert). */
export function faceLabels(counts: number[], value?: number): number[] {
  const total = counts.reduce((s, n) => s + Math.max(0, n), 0) || 1;
  const want = counts.map((n) => (Math.max(0, n) * 12) / total);
  const got = want.map(Math.floor);
  const order = want.map((w, k) => [w - Math.floor(w), k] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; got.reduce((s, n) => s + n, 0) < 12; k++) got[order[k % 6]![1]]!++;
  const labels: number[] = [];
  got.forEach((n, k) => {
    for (let j = 0; j < n; j++) labels.push(k + 1);
  });
  // Das gewürfelte Auge muss auf dem Würfel stehen, auch wenn die Tabelle es nur selten zeigt.
  if (value && !labels.includes(value)) {
    const most = got.indexOf(Math.max(...got)) + 1;
    labels[labels.lastIndexOf(most)] = value;
  }
  const out = new Array<number>(12);
  labels.forEach((v, k) => (out[SPREAD[k]!] = v));
  return out;
}

type Mat = [Vec, Vec, Vec];
const mul = (a: Mat, b: Mat): Mat => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j]! + row[1] * b[1][j]! + row[2] * b[2][j]!)) as Mat;
const rx = (d: number): Mat => {
  const r = (d * Math.PI) / 180;
  return [[1, 0, 0], [0, Math.cos(r), -Math.sin(r)], [0, Math.sin(r), Math.cos(r)]];
};
const ry = (d: number): Mat => {
  const r = (d * Math.PI) / 180;
  return [[Math.cos(r), 0, Math.sin(r)], [0, 1, 0], [-Math.sin(r), 0, Math.cos(r)]];
};
const rz = (d: number): Mat => {
  const r = (d * Math.PI) / 180;
  return [[Math.cos(r), -Math.sin(r), 0], [Math.sin(r), Math.cos(r), 0], [0, 0, 1]];
};
const apply = (m: Mat, v: Vec): Vec => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];

/** Kleiner, stabiler Zufall je Würfel, damit ein neu gezeichneter Würfel genauso liegt. */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export type DieState = 'spinning' | 'landing' | 'still';

/**
 * Ein Würfel der Farbe color (0 Weiß bis 4 Schwarz), der value zeigt.
 * faces = Würfeltabelle (Seiten je Auge je Farbe), seed hält Lage und Beschriftung stabil.
 * age = ms seit Beginn des Drehens bzw. Landens: ein neu gezeichneter Würfel setzt die Bewegung fort, statt neu anzufangen.
 */
export function die3d(value: number, color: number | undefined, state: DieState, faces?: number[][], seed = 0, age = 0): HTMLElement {
  const c = Math.min(4, Math.max(0, color ?? 0));
  const labels = faceLabels(faces?.[c] ?? defaultDice().faces[c]!, value);
  const rnd = seeded(seed * 7919 + value * 31 + c + 1);
  const hits = labels.map((v, k) => (v === value ? k : -1)).filter((k) => k >= 0);
  const front = hits[Math.floor(rnd() * hits.length)] ?? 0;
  const f = FACES[front]!;
  // Liegelage: die gewürfelte Fläche zeigt gerade nach vorn, Spitze oben, Zahl aufrecht und gut lesbar.
  const tx = 0;
  const ty = 0;
  const tz = 0;
  const base: Mat = [f.x, f.y, f.z];
  const rest = `matrix3d(${[0, 1, 2].flatMap((j) => [f.x[j]!, f.y[j]!, f.z[j]!, 0]).map((v) => +v.toFixed(5)).join(',')},0,0,0,1)`;
  const to = `rotateX(${tx.toFixed(1)}deg) rotateY(${ty.toFixed(1)}deg) rotateZ(${tz.toFixed(1)}deg) ${rest}`;
  const turns = (n: number) => (rnd() < 0.5 ? -1 : 1) * 360 * n;
  const from = `rotateX(${(tx + turns(2)).toFixed(1)}deg) rotateY(${(ty + turns(1)).toFixed(1)}deg) rotateZ(${(tz + turns(1)).toFixed(1)}deg) ${rest}`;
  const world = mul(mul(mul(rx(tx), ry(ty)), rz(tz)), base);
  const name = DICE_CLASSES[c];
  return h(
    'span',
    { class: `d12 d12-${name} ${state}`, role: 'img', 'aria-label': String(value), style: `--to: ${to}; --from: ${from}; --age: ${-Math.max(0, Math.round(age))}ms` },
    h(
      'span',
      { class: 'd12-tumble' },
      h(
        'span',
        { class: 'd12-body' },
        ...FACES.map((face, k) => {
          // Licht für die Liegelage: zugewandte Flächen hell, abgewandte dunkel.
          const lit = dot(apply(world, face.z), LIGHT);
          const shade = lit >= 0.5 ? `rgba(255,255,255,${((lit - 0.5) * 0.5).toFixed(3)})` : `rgba(0,0,0,${((0.5 - lit) * 0.55).toFixed(3)})`;
          return h(
            'span',
            { class: labels[k] === 6 ? 'd12-face d12-six' : 'd12-face', style: `width:${face.size.toFixed(2)}px;height:${face.size.toFixed(2)}px;margin:${(-face.size / 2).toFixed(2)}px;clip-path:${face.clip};transform:${face.matrix};--shade:${shade}` },
            String(labels[k]),
          );
        }),
      ),
    ),
  );
}
