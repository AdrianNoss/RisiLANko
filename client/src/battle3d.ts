import * as THREE from 'three';
import { battleNoise, cannon, cheer, musket, scream } from './sound.ts';

/**
 * Kampfansicht als kleines 3D-Diorama: bemalte Holzfiguren (Kanone = 20,
 * Reiter = 10, Fußsoldat = 1) aus einfachen Grundkörpern auf einem
 * Pergament-Feld, schräg von oben mit Orthokamera. Verluste kippen um und
 * versinken; wird eine Kanone oder ein Reiter aufgebraucht, tauchen kleinere
 * Figuren auf. Ohne WebGL bleibt ok = false und die Kampfansicht zeigt
 * weiter die flachen Figuren.
 */
/** Eine Seite oder ein angreifender Feldherr mit Farbe, Namen und Armeen. */
export interface Side {
  hex: string;
  n: number;
  label?: string;
}

/** Angreifer mit seinen Fronten: jedes Startgebiet bildet eine eigene Gruppe. */
export interface Force extends Side {
  sources: number;
  /** Armeen je Startgebiet; fehlt es, gleichmäßig verteilt */
  parts?: number[];
}

/** Ein Wurf, wie ihn der Server meldet (Augen, Verluste, Angreifer je Würfel). */
export interface StageRoll {
  a: number[];
  d: number[];
  aLoss: number;
  dLoss: number;
  ap?: number[];
  al?: number[];
  af?: number[];
  fl?: number[];
}

/** Stand nach dem Wurf: Armeen je Angreifer, je Front (falls bekannt) und des Verteidigers. */
export interface StageAfter {
  forces: number[];
  parts?: number[];
  d: number;
}

type Kind = 's' | 'r' | 'c';
type SideKey = 'a' | 'd';
const KINDS: Kind[] = ['s', 'r', 'c'];

/** Eine Gruppe Figuren auf dem Feld: eine Front eines Angreifers oder der Verteidiger. */
interface Group {
  side: SideKey;
  /** Index des Angreifers (Force), beim Verteidiger -1 */
  force: number;
  n: number;
  figs: Record<Kind, THREE.Group[]>;
  hex: string;
  label: string;
  /** Richtung vom Mittelpunkt (Bogenmaß); der Verteidiger in der Mitte hat keine */
  angle: number;
  start: number;
  center: boolean;
  tag?: THREE.Sprite;
}

interface Shot {
  from: Group;
  to: Group;
  loss: number;
}

interface Tween {
  t0: number;
  dur: number;
  fn: (k: number) => void;
  res: () => void;
}

const split = (n: number): Record<Kind, number> => ({ c: Math.floor(n / 20), r: Math.floor((n % 20) / 10), s: n % 10 });
const LAYOUT: Record<Kind, { per: number; dz: number; dx: number }> = {
  s: { per: 5, dz: 1.0, dx: 0.95 },
  r: { per: 3, dz: 1.45, dx: 1.7 },
  c: { per: 3, dz: 1.9, dx: 2.4 },
};
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Plätze der Figuren einer Formation in eigenen Koordinaten: x zeigt vom
 * Schlachtfeld-Mittelpunkt weg (ab start), z quer dazu. Fußsoldaten vorn,
 * dahinter Reiter, hinten Kanonen.
 */
function line(n: number, start: number): Record<Kind, THREE.Vector2[]> {
  const b = split(n);
  const out: Record<Kind, THREE.Vector2[]> = { s: [], r: [], c: [] };
  let x = start;
  for (const t of KINDS) {
    const L = LAYOUT[t];
    let left = b[t];
    if (t === 'c' && left) x += 1;
    while (left > 0) {
      const k = Math.min(L.per, left);
      for (let i = 0; i < k; i++) out[t].push(new THREE.Vector2(x, (i - (k - 1) / 2) * L.dz));
      left -= k;
      x += L.dx;
    }
    if (b[t]) x += 0.4;
  }
  return out;
}

/** Teilt Armeen wie der Server auf die Fronten (Startgebiete) auf. */
export function splitFronts(armies: number, sources: number): number[] {
  const n = Math.max(1, Math.min(sources, armies));
  const out = Array.from({ length: Math.max(1, sources) }, () => 0);
  for (let i = 0; i < n; i++) out[i] = Math.floor(armies / n) + (i < armies % n ? 1 : 0);
  return out;
}

function parchment(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 640;
  const g = c.getContext('2d')!;
  g.fillStyle = '#dcc79c';
  g.fillRect(0, 0, 1024, 640);
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 640;
    const rad = 40 + Math.random() * 140;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${120 + Math.random() * 40},90,40,0.10)`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, 2 * rad, 2 * rad);
  }
  g.strokeStyle = 'rgba(60,40,20,0.28)';
  g.lineWidth = 1.4;
  for (let k = 0; k < 9; k++) {
    // Höhenlinien wie auf einer Feldkarte
    g.beginPath();
    const y0 = 40 + k * 70;
    const a = 10 + Math.random() * 20;
    const f = 0.006 + Math.random() * 0.01;
    const p = Math.random() * 6;
    for (let x = 0; x <= 1024; x += 8) g.lineTo(x, y0 + Math.sin(x * f + p) * a);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class BattleStage {
  readonly el: HTMLElement;
  readonly ok: boolean = false;
  private renderer?: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 200);
  private groups: Group[] = [];
  private trees: THREE.Group[] = [];
  /** Mehrere Fronten: der Verteidiger steht in der Mitte, die Angreifer im Kreis. */
  private ring = false;
  private fitH = 3.6;
  private fitHTo = 3.6;
  private timers: number[] = [];
  /** Schlussstand des laufenden Wurfs, falls ein neuer Wurf ihn überholt. */
  private settle: (() => void) | null = null;
  private afterShots: (() => void)[] = [];
  private seq = 0;
  /** Reihum: welche Front als Nächste trifft */
  private turn = 0;
  private tweens: Tween[] = [];
  private key = '';
  private over = false;
  private fit = 9;
  private fitTo = 9;
  private running = false;
  private puffTex?: THREE.Texture;
  private readonly metal = new THREE.MeshStandardMaterial({ color: 0x3a342c, metalness: 0.6, roughness: 0.4 });
  private readonly resize = () => this.layout();
  private readonly observer: ResizeObserver;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'battle-stage';
    this.observer = new ResizeObserver(this.resize);
    try {
      const probe = document.createElement('canvas');
      if (!probe.getContext('webgl2') && !probe.getContext('webgl')) throw new Error('kein WebGL');
      this.renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      return;
    }
    (this as { ok: boolean }).ok = true;
    const r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.el.append(r.domElement);
    this.observer.observe(this.el);
    this.build();
  }

  private build(): void {
    const s = this.scene;
    s.background = new THREE.Color(0xcdb88c);
    s.fog = new THREE.Fog(0xcdb88c, 40, 70);
    s.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5434, 1.6));
    const sun = new THREE.DirectionalLight(0xfff0d0, 2.4);
    sun.position.set(-8, 16, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 16, bottom: -16 });
    s.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(44, 28), new THREE.MeshStandardMaterial({ map: parchment(), roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    s.add(ground);
    const treeMat = new THREE.MeshStandardMaterial({ color: 0x5d6b3a, roughness: 0.9, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a });
    const trees = [[-12, -6.5], [-9, -7.5], [-5, -8], [3, -8.5], [8, -7.5], [11, -6.8], [14, -4.5], [-14, -3.5], [-12, 6], [12, 6.5], [0, -9], [-7, 7.5], [6, 8]];
    for (const [x, z] of trees) {
      const t = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.8), trunkMat);
      trunk.position.y = 0.4;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.9 + Math.random() * 0.4, 2.2, 7), treeMat);
      crown.position.y = 1.8;
      t.add(trunk, crown);
      t.position.set(x!, 0, z!);
      t.scale.setScalar(0.75);
      t.traverse((o) => (o.castShadow = true));
      s.add(t);
      this.trees.push(t);
    }
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.puffTex = new THREE.CanvasTexture(c);
  }

  // --- Figuren aus Grundkörpern ---

  private figure(kind: Kind, hex: string): THREE.Group {
    const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.65 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6036, roughness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a1d10, roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8c9a0, roughness: 0.7 });
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    if (kind === 's') {
      add(new THREE.CylinderGeometry(0.3, 0.32, 0.08, 20), wood, 0, 0.04);
      add(new THREE.CylinderGeometry(0.15, 0.21, 0.62, 12), paint, 0, 0.39);
      add(new THREE.SphereGeometry(0.14, 14, 10), skin, 0, 0.82);
      add(new THREE.CylinderGeometry(0.15, 0.13, 0.2, 12), dark, 0, 0.99);
      add(new THREE.BoxGeometry(0.05, 0.95, 0.05), dark, 0.16, 0.62, 0.1).rotation.z = -0.35;
      g.userData.muzzle = new THREE.Vector3(0.33, 1.05, 0.1);
    } else if (kind === 'r') {
      add(new THREE.BoxGeometry(1.05, 0.08, 0.42), wood, 0, 0.04);
      add(new THREE.CapsuleGeometry(0.2, 0.5, 6, 12), wood, 0, 0.62).rotation.z = Math.PI / 2;
      for (const [x, z] of [[0.25, 0.14], [0.25, -0.14], [-0.25, 0.14], [-0.25, -0.14]]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.45), wood, x, 0.3, z);
      add(new THREE.CylinderGeometry(0.09, 0.12, 0.45), wood, 0.42, 0.85).rotation.z = -0.6;
      add(new THREE.BoxGeometry(0.32, 0.14, 0.14), wood, 0.6, 1.02);
      add(new THREE.CylinderGeometry(0.12, 0.16, 0.5, 12), paint, -0.02, 1.05);
      add(new THREE.SphereGeometry(0.12, 12, 10), skin, -0.02, 1.4);
      add(new THREE.CylinderGeometry(0.13, 0.11, 0.2, 12), dark, -0.02, 1.56);
      add(new THREE.BoxGeometry(0.04, 0.6, 0.03), this.metal, 0.2, 1.45, 0.14).rotation.z = -0.5;
      g.userData.muzzle = new THREE.Vector3(0.4, 1.7, 0.14);
    } else {
      for (const z of [0.34, -0.34]) add(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 18), paint, 0, 0.36, z).rotation.x = Math.PI / 2;
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.72), dark, 0, 0.36).rotation.x = Math.PI / 2;
      add(new THREE.BoxGeometry(1.2, 0.12, 0.22), paint, -0.6, 0.2).rotation.z = 0.25;
      const barrel = new THREE.Group();
      barrel.position.set(0, 0.5, 0);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.3, 16), this.metal);
      b.position.x = 0.45;
      b.rotation.z = -Math.PI / 2 + 0.12;
      b.castShadow = true;
      barrel.add(b);
      g.add(barrel);
      g.userData.barrel = barrel;
      g.userData.muzzle = new THREE.Vector3(1.12, 0.6, 0);
    }
    g.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material !== this.metal) (o.material as THREE.MeshStandardMaterial).transparent = true;
    });
    g.userData.phase = Math.random() * 6;
    return g;
  }

  private tween(dur: number, fn: (k: number) => void, delay = 0): Promise<void> {
    return new Promise((res) => this.tweens.push({ t0: performance.now() + delay * 1000, dur: dur * 1000, fn, res }));
  }

  private fall(f: THREE.Group): void {
    const holder = new THREE.Group();
    this.scene.remove(f);
    holder.position.copy(f.position);
    holder.rotation.y = f.rotation.y;
    f.position.set(0, 0, 0);
    f.rotation.y = 0;
    holder.add(f);
    this.scene.add(holder);
    const dir = Math.random() < 0.5 ? 1 : -1;
    void this.tween(0.7, (k) => (f.rotation.x = dir * ease(k) * 1.45))
      .then(() =>
        this.tween(0.8, (k) => {
          holder.position.y = -k * 0.6;
          f.traverse((o) => {
            if (o instanceof THREE.Mesh) (o.material as THREE.MeshStandardMaterial).opacity = 1 - k;
          });
        }),
      )
      .then(() => this.drop(holder));
  }

  private drop(o: THREE.Object3D): void {
    this.scene.remove(o);
    o.traverse((x) => {
      if (x instanceof THREE.Mesh) {
        x.geometry.dispose();
        if (x.material !== this.metal) (x.material as THREE.Material).dispose();
      }
    });
  }

  /** Plätze einer Gruppe in Weltkoordinaten (Blickrichtung der Figuren als rotation.y). */
  private slotsOf(g: Group, n: number): { pos: Record<Kind, THREE.Vector3[]>; face: number } {
    const local = line(n, g.center ? 0 : g.start);
    const pos: Record<Kind, THREE.Vector3[]> = { s: [], r: [], c: [] };
    if (g.center) {
      // Verteidiger mittig um den Ursprung, Blick zur ersten Front.
      let lo = Infinity;
      let hi = -Infinity;
      for (const t of KINDS) for (const v of local[t]) (lo = Math.min(lo, v.x)), (hi = Math.max(hi, v.x));
      const mid = Number.isFinite(lo) ? (lo + hi) / 2 : 0;
      for (const t of KINDS) pos[t] = local[t].map((v) => new THREE.Vector3(mid - v.x, 0, v.y));
      return { pos, face: 0 };
    }
    const c = Math.cos(g.angle);
    const s = Math.sin(g.angle);
    const ez = 1;
    for (const t of KINDS) pos[t] = local[t].map((v) => new THREE.Vector3(c * v.x - s * v.y, 0, (s * v.x + c * v.y) * ez));
    return { pos, face: -(g.angle + Math.PI) };
  }

  /** Mittelpunkt einer Gruppe, Ziel und Ausgang der Pfeile. */
  private anchor(g: Group): THREE.Vector3 {
    const figs = KINDS.flatMap((t) => g.figs[t]);
    if (figs.length === 0) {
      const { pos } = this.slotsOf(g, 1);
      return pos.s[0]!.clone();
    }
    const out = new THREE.Vector3();
    for (const f of figs) out.add(f.position);
    out.divideScalar(figs.length);
    out.y = 0;
    return out;
  }

  private setArmy(g: Group, n: number, animate: boolean): void {
    g.n = Math.max(0, n);
    const want = split(g.n);
    const { pos: sl, face } = this.slotsOf(g, g.n);
    for (const t of KINDS) {
      while (g.figs[t].length > want[t]) {
        const f = g.figs[t].pop()!;
        if (animate) this.fall(f);
        else this.drop(f);
      }
      g.figs[t].forEach((f, i) => {
        const to = sl[t][i]!;
        if (!animate) return void f.position.copy(to);
        const from = f.position.clone();
        void this.tween(0.6, (k) => f.position.lerpVectors(from, to, ease(k)), 0.5);
      });
      for (let i = g.figs[t].length; i < want[t]; i++) {
        const f = this.figure(t, g.hex);
        f.rotation.y = face;
        f.position.copy(sl[t][i]!);
        this.scene.add(f);
        g.figs[t].push(f);
        if (animate) {
          f.scale.setScalar(0.01);
          void this.tween(0.45, (k) => f.scale.setScalar(Math.max(0.01, ease(k))), 0.1);
        }
      }
    }
    this.drawTag(g);
    this.refit();
  }

  /** Bildausschnitt so, dass alle Gruppen hineinpassen. */
  private refit(): void {
    let mx = 3;
    let mz = 0;
    for (const g of this.groups) {
      const { pos } = this.slotsOf(g, g.n);
      for (const t of KINDS) for (const v of pos[t]) (mx = Math.max(mx, Math.abs(v.x))), (mz = Math.max(mz, Math.abs(v.z)));
    }
    this.fitTo = mx + 2.2;
    // Kamera blickt etwa 39 Grad schräg herab: Tiefe erscheint verkürzt.
    this.fitHTo = Math.max(3.6, 0.63 * mz + (this.ring ? 2.8 : 2));
  }

  /** Namensschild über einer Front, nur bei mehreren Fronten. */
  private drawTag(g: Group): void {
    if (!this.ring) return;
    if (!g.tag) {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 112;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      g.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      g.tag.renderOrder = 10;
      g.tag.scale.set(3.6, 0.79, 1);
      this.scene.add(g.tag);
    }
    const mat = g.tag.material;
    const c = (mat.map as THREE.CanvasTexture).image as HTMLCanvasElement;
    const x = c.getContext('2d')!;
    x.clearRect(0, 0, c.width, c.height);
    const text = `${g.label} ${g.n}`;
    x.font = 'bold 54px Georgia, serif';
    const w = Math.min(c.width - 8, x.measureText(text).width + 60);
    const left = (c.width - w) / 2;
    x.fillStyle = 'rgba(244,232,204,0.92)';
    x.strokeStyle = g.hex;
    x.lineWidth = 10;
    x.beginPath();
    x.roundRect(left, 10, w, 92, 18);
    x.fill();
    x.stroke();
    x.fillStyle = '#2a1d10';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, c.width / 2, 58, w - 30);
    (mat.map as THREE.CanvasTexture).needsUpdate = true;
    mat.opacity = g.n > 0 ? 1 : 0.5;
    const a = this.anchor(g);
    g.tag.position.set(a.x, g.center ? 3.2 : 2.6, a.z);
  }

  private puff(pos: THREE.Vector3, big: boolean): void {
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex, color: 0xffb040, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.copy(pos);
    flash.scale.setScalar(big ? 1.6 : 0.6);
    this.scene.add(flash);
    void this.tween(0.15, (k) => (flash.material.opacity = 1 - k)).then(() => {
      this.scene.remove(flash);
      flash.material.dispose();
    });
    for (let i = 0; i < (big ? 5 : 2); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex, color: 0xe8e2d6, depthWrite: false, opacity: 0.8 }));
      s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5));
      this.scene.add(s);
      const y0 = s.position.y;
      const size = big ? 1.8 : 0.9;
      void this.tween(
        2 + Math.random(),
        (k) => {
          s.scale.setScalar(size * (0.4 + k * 1.6));
          s.position.y = y0 + k * 1.4;
          s.material.opacity = 0.75 * (1 - k);
        },
        i * 0.05,
      ).then(() => {
        this.scene.remove(s);
        s.material.dispose();
      });
    }
  }

  /** Mündungsfeuer der schießenden Gruppe. */
  private volley(g: Group, fast: boolean): void {
    g.figs.c.slice(0, 2).forEach((f, i) =>
      window.setTimeout(() => {
        const barrel = f.userData.barrel as THREE.Group;
        this.puff(f.localToWorld((f.userData.muzzle as THREE.Vector3).clone()), true);
        cannon();
        void this.tween(0.5, (k) => (barrel.position.x = -Math.sin(k * Math.PI) * 0.25));
      }, i * 140),
    );
    const small = [...g.figs.s, ...g.figs.r];
    const share = fast ? 0.2 : 0.45;
    let fired = 0;
    for (const f of small) {
      if (Math.random() < share || (fired === 0 && f === small[small.length - 1])) {
        fired++;
        window.setTimeout(() => {
          this.puff(f.localToWorld((f.userData.muzzle as THREE.Vector3).clone()), false);
          musket();
        }, Math.random() * 220);
      }
    }
  }

  /**
   * Der Pfeil wie im Brettspiel-Vorbild: fliegt im Bogen von der Gruppe, die
   * den Vergleich gewonnen hat, zur Gruppe, die verliert.
   */
  private arrow(from: Group, to: Group, dur: number): Promise<void> {
    const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(from.hex), roughness: 0.45, emissive: new THREE.Color(from.hex), emissiveIntensity: 0.25 });
    const edge = new THREE.MeshStandardMaterial({ color: 0x2a1d10, roughness: 0.6 });
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.5, 10), paint);
    shaft.rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.7, 14), paint);
    head.rotation.x = Math.PI / 2;
    head.position.z = 1.05;
    const rim = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.12, 14), edge);
    rim.rotation.x = Math.PI / 2;
    rim.position.z = 0.7;
    g.add(shaft, head, rim);
    for (const r of [0, Math.PI / 2]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.42), paint);
      fin.position.z = -0.62;
      fin.rotation.z = r;
      g.add(fin);
    }
    g.traverse((o) => (o.castShadow = true));
    const p0 = this.anchor(from).setY(1.3);
    const p1 = this.anchor(to).setY(0.7);
    const dir = p1.clone().sub(p0);
    // Pfeil startet vor der eigenen Front und endet vor dem Ziel.
    const len = dir.length();
    const pad = Math.min(1.2, len * 0.2);
    p0.addScaledVector(dir, pad / Math.max(len, 0.01));
    p1.addScaledVector(dir, -pad / Math.max(len, 0.01));
    const peak = 1.6 + len * 0.18;
    const at = (k: number) => new THREE.Vector3().lerpVectors(p0, p1, k).setY(p0.y + (p1.y - p0.y) * k + Math.sin(k * Math.PI) * peak);
    g.position.copy(p0);
    g.scale.setScalar(0.01);
    this.scene.add(g);
    return this.tween(dur, (k) => {
      const here = at(k);
      const ahead = k < 0.98 ? at(k + 0.02) : here.clone().add(here.clone().sub(at(k - 0.02)));
      g.position.copy(here);
      g.lookAt(ahead);
      g.scale.setScalar(Math.min(1, 0.2 + k * 5) * Math.max(1.1, this.fit / 8));
    }).then(() => this.drop(g));
  }

  /** Verluste aus einem Wurf als Schüsse, Front für Front nacheinander. */
  private shots(r: StageRoll): Shot[] {
    const def = this.groups.find((g) => g.side === 'd');
    const atk = this.groups.filter((g) => g.side === 'a');
    if (!def || atk.length === 0) return [];
    const used = new Map<number, number>();
    const frontFor = (force: number): Group => {
      const mine = atk.filter((g) => g.force === force);
      const alive = mine.filter((g) => g.n > 0);
      const pool = alive.length ? alive : mine.length ? mine : atk;
      const k = used.get(force) ?? 0;
      used.set(force, k + 1);
      return pool[k % pool.length]!;
    };
    if (r.af?.length && r.fl) {
      // Jede Armee hat ihren eigenen Würfel: Gewinner schießen auf den
      // Verteidiger, sonst schießt der Verteidiger auf diese Front.
      const wins = r.a.filter((v) => v >= (r.d[0] ?? 0)).length;
      let w = 0;
      const out: Shot[] = [];
      r.a.forEach((v, k) => {
        const g = atk[r.af![k]!];
        if (!g) return;
        if (v >= (r.d[0] ?? 0)) {
          const loss = Math.floor(r.dLoss / wins) + (w++ < r.dLoss % wins ? 1 : 0);
          if (loss > 0) out.push({ from: g, to: def, loss });
        } else if ((r.fl![r.af![k]!] ?? 0) > 0) {
          out.push({ from: def, to: g, loss: r.fl![r.af![k]!]! });
        }
      });
      return out;
    }
    if (r.a.length <= 1) {
      // Ein Würfel je Seite: die Treffer des Angreifers verteilen sich reihum
      // auf seine Fronten (so schießt jede einmal), Verluste der Angreifer
      // gehen vom jeweils größten Heer ab.
      const out: Shot[] = [];
      const alive = atk.filter((g) => g.n > 0);
      const hits = new Map<Group, number>();
      for (let i = 0; i < r.dLoss && alive.length; i++) {
        const g = alive[(this.turn + i) % alive.length]!;
        hits.set(g, (hits.get(g) ?? 0) + 1);
      }
      this.turn += Math.max(1, r.dLoss);
      for (const g of alive) if (hits.get(g)) out.push({ from: g, to: def, loss: hits.get(g)! });
      const left = new Map(atk.map((g) => [g, g.n] as [Group, number]));
      const lost = new Map<Group, number>();
      const pools = r.al ? r.al.map((n, f) => [f, n] as [number, number]) : [[r.ap?.[0] ?? 0, r.aLoss] as [number, number]];
      for (const [f, n] of pools) {
        for (let i = 0; i < n; i++) {
          const mine = atk.filter((g) => g.force === f && (left.get(g) ?? 0) > 0);
          if (!mine.length) break;
          const big = mine.reduce((x, y) => ((left.get(y) ?? 0) > (left.get(x) ?? 0) ? y : x));
          left.set(big, (left.get(big) ?? 0) - 1);
          lost.set(big, (lost.get(big) ?? 0) + 1);
        }
      }
      for (const g of atk) if (lost.get(g)) out.push({ from: def, to: g, loss: lost.get(g)! });
      return out;
    }
    const raw = r.a.map((v, k) => ({ g: frontFor(r.ap?.[k] ?? 0), win: v >= (r.d[0] ?? 0) }));
    // Verluste gleichmäßig auf die verlorenen Vergleiche verteilen.
    const share = (pool: number, count: number, i: number) => Math.floor(pool / count) + (i < pool % count ? 1 : 0);
    const wins = raw.filter((x) => x.win);
    const out: Shot[] = [];
    const lostOf = new Map<number, number>();
    for (const x of raw) {
      if (x.win) {
        const i = wins.indexOf(x);
        out.push({ from: x.g, to: def, loss: share(r.dLoss, wins.length, i) });
      } else {
        const f = x.g.force;
        const mine = raw.filter((y) => !y.win && y.g.force === f);
        const pool = r.al ? (r.al[f] ?? 0) : raw.every((y) => y.win || y.g.force === f) ? r.aLoss : 0;
        const i = lostOf.get(f) ?? 0;
        lostOf.set(f, i + 1);
        out.push({ from: def, to: x.g, loss: share(pool, mine.length, i) });
      }
    }
    return out.filter((s) => s.loss > 0);
  }

  /** Läuft noch ein Wurf, wird er sofort zu Ende gebracht. */
  private flush(): void {
    this.seq++;
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
    const s = this.settle;
    this.settle = null;
    s?.();
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  /** Bringt jede Gruppe auf den Stand, den der Server meldet. */
  private reconcile(after: StageAfter): void {
    const def = this.groups.find((g) => g.side === 'd');
    if (def && def.n !== after.d) this.setArmy(def, after.d, true);
    const atk = this.groups.filter((g) => g.side === 'a');
    if (after.parts?.length === atk.length) {
      atk.forEach((g, i) => g.n !== after.parts![i] && this.setArmy(g, after.parts![i]!, true));
      const runs = this.afterShots;
      this.afterShots = [];
      for (const fn of runs) fn();
      return;
    }
    after.forces.forEach((n, f) => {
      const mine = this.groups.filter((g) => g.side === 'a' && g.force === f);
      const have = mine.reduce((s, g) => s + g.n, 0);
      if (have === n || mine.length === 0) return;
      const parts = splitFronts(n, mine.length);
      mine.forEach((g, i) => this.setArmy(g, parts[i] ?? 0, true));
    });
    const runs = this.afterShots;
    this.afterShots = [];
    for (const fn of runs) fn();
  }

  // --- Steuerung von außen ---

  /** Läuft gerade der Kampf mit diesem Schlüssel? */
  started(key: string): boolean {
    return this.ok && key === this.key;
  }

  /**
   * Neuer Kampf (key ändert sich) oder derselbe Kampf: dann nichts tun.
   * Jeder Angreifer bringt so viele Gruppen mit, wie er Startgebiete hat; bei
   * mehr als einer Gruppe steht der Verteidiger in der Mitte, die Angreifer im Kreis.
   */
  start(key: string, forces: Force[], d: Side): void {
    if (!this.ok || key === this.key) return;
    this.afterShots = [];
    this.flush();
    this.key = key;
    this.over = false;
    for (const g of this.groups) {
      for (const t of KINDS) for (const f of g.figs[t]) this.drop(f);
      if (g.tag) {
        this.scene.remove(g.tag);
        g.tag.material.map?.dispose();
        g.tag.material.dispose();
      }
    }
    const fronts = forces.flatMap((f, i) => (f.parts?.length === f.sources ? f.parts : splitFronts(f.n, f.sources)).map((n) => ({ force: i, n, hex: f.hex, label: f.label ?? '' })));
    this.ring = fronts.length > 1;
    const empty = (): Record<Kind, THREE.Group[]> => ({ s: [], r: [], c: [] });
    const def: Group = { side: 'd', force: -1, n: 0, figs: empty(), hex: d.hex, label: d.label ?? '', angle: 0, start: 2.2, center: this.ring, tag: undefined };
    this.groups = [def];
    // Ring: Abstand so, dass der Verteidiger und die Nachbarfronten Platz haben.
    let radius = 2.2;
    if (this.ring) {
      const { pos } = this.slotsOf(def, d.n);
      let r = 0;
      for (const t of KINDS) for (const v of pos[t]) r = Math.max(r, Math.hypot(v.x, v.z));
      radius = Math.max(r + 3.4, (5.5 * fronts.length) / (2 * Math.PI), 4);
    }
    fronts.forEach((f, i) => {
      const angle = Math.PI + (this.ring ? (i * 2 * Math.PI) / fronts.length : 0);
      this.groups.push({ side: 'a', force: f.force, n: 0, figs: empty(), hex: f.hex, label: f.label, angle, start: radius, center: false, tag: undefined });
    });
    this.setArmy(def, d.n, false);
    fronts.forEach((f, i) => this.setArmy(this.groups[i + 1]!, f.n, false));
    // Bäume, die im Weg stünden, ausblenden.
    const spots = this.groups.flatMap((g) => KINDS.flatMap((t) => this.slotsOf(g, g.n).pos[t]));
    for (const tr of this.trees) tr.visible = !spots.some((v) => Math.hypot(v.x - tr.position.x, v.z - tr.position.z) < 2.2);
    this.fit = this.fitTo;
    this.fitH = this.fitHTo;
    this.layout();
    this.run(true);
    battleNoise(true);
  }

  /**
   * Ein Wurf: jede Front schießt nacheinander ihren Pfeil, wer den Vergleich
   * gewinnt, trifft; erst beim Einschlag fällt der getroffene Soldat.
   */
  roll(r: StageRoll, after: StageAfter, fast = false): void {
    if (!this.ok || this.over) return;
    this.flush();
    const seq = this.seq;
    const shots = this.shots(r);
    const gap = fast ? 260 : 520;
    const flight = fast ? 0.25 : 0.42;
    const t0 = 150;
    shots.forEach((s, i) =>
      this.later(t0 + i * gap, () => {
        this.volley(s.from, fast);
        void this.arrow(s.from, s.to, flight).then(() => {
          if (seq !== this.seq || !this.groups.includes(s.to)) return;
          scream(0);
          this.setArmy(s.to, s.to.n - s.loss, true);
        });
      }),
    );
    const end = t0 + Math.max(0, shots.length - 1) * gap + flight * 1000 + 120;
    this.settle = () => this.reconcile(after);
    this.later(end, () => {
      const s = this.settle;
      this.settle = null;
      s?.();
      if (r.aLoss !== r.dLoss && !fast) window.setTimeout(() => cheer(false, r.aLoss < r.dLoss ? -0.5 : 0.5), 300);
    });
  }

  /** Kampfende: lauter Jubel des Siegers, Lärm verebbt (erst nach den letzten Pfeilen). */
  finish(winner: SideKey | null): void {
    if (!this.ok || this.over) return;
    this.over = true;
    const done = () =>
      window.setTimeout(() => {
        if (winner) cheer(true, winner === 'a' ? -0.3 : 0.3);
        battleNoise(false);
      }, 700);
    if (this.settle) this.afterShots.push(done);
    else done();
  }

  /** Ansicht weg: Lärm aus, Zeichnen anhalten. */
  hide(): void {
    if (!this.ok) return;
    this.flush();
    battleNoise(false);
    this.key = '';
    this.run(false);
  }

  dispose(): void {
    this.hide();
    this.observer.disconnect();
    this.renderer?.dispose();
  }

  private run(on: boolean): void {
    if (!this.renderer || on === this.running) return;
    this.running = on;
    this.renderer.setAnimationLoop(on ? (now) => this.frame(now) : null);
  }

  private layout(): void {
    const r = this.renderer;
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    if (!r || !w || !h) return;
    r.setSize(w, h, false);
    const hw = Math.max(this.fit, (this.fitH * w) / h);
    const hh = (hw * h) / w;
    Object.assign(this.cam, { left: -hw, right: hw, top: hh, bottom: -hh });
    this.cam.updateProjectionMatrix();
  }

  private frame(now: number): void {
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i]!;
      const k = (now - tw.t0) / tw.dur;
      if (k < 0) continue;
      tw.fn(Math.min(1, k));
      if (k >= 1) {
        this.tweens.splice(i, 1);
        tw.res();
      }
    }
    if (Math.abs(this.fit - this.fitTo) > 0.01) {
      this.fit += (this.fitTo - this.fit) * 0.05;
      this.layout();
    }
    if (Math.abs(this.fitH - this.fitHTo) > 0.01) {
      this.fitH += (this.fitHTo - this.fitH) * 0.05;
      this.layout();
    }
    const sway = still() ? 0 : Math.sin(now / 5000) * 1.2;
    this.cam.position.set(sway, 17, 21);
    this.cam.lookAt(0, 0, 0);
    this.renderer!.render(this.scene, this.cam);
  }
}
