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
export interface Side {
  hex: string;
  n: number;
}

type Kind = 's' | 'r' | 'c';
type SideKey = 'a' | 'd';
const KINDS: Kind[] = ['s', 'r', 'c'];

interface Army {
  n: number;
  figs: Record<Kind, THREE.Group[]>;
  hex: string;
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

/** Plätze der Figuren: Fußsoldaten vorn, dahinter Reiter, hinten Kanonen. */
function slots(side: SideKey, n: number): Record<Kind, THREE.Vector3[]> {
  const b = split(n);
  const sign = side === 'a' ? -1 : 1;
  const out: Record<Kind, THREE.Vector3[]> = { s: [], r: [], c: [] };
  let x = 2.2;
  for (const t of KINDS) {
    const L = LAYOUT[t];
    let left = b[t];
    if (t === 'c' && left) x += 1;
    while (left > 0) {
      const k = Math.min(L.per, left);
      for (let i = 0; i < k; i++) out[t].push(new THREE.Vector3(sign * x, 0, (i - (k - 1) / 2) * L.dz));
      left -= k;
      x += L.dx;
    }
    if (b[t]) x += 0.4;
  }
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
  private armies: Record<SideKey, Army> = {
    a: { n: 0, figs: { s: [], r: [], c: [] }, hex: '#888' },
    d: { n: 0, figs: { s: [], r: [], c: [] }, hex: '#888' },
  };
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

  private setArmy(side: SideKey, n: number, animate: boolean): void {
    const A = this.armies[side];
    A.n = Math.max(0, n);
    const want = split(A.n);
    const sl = slots(side, A.n);
    for (const t of KINDS) {
      while (A.figs[t].length > want[t]) {
        const f = A.figs[t].pop()!;
        if (animate) this.fall(f);
        else this.drop(f);
      }
      A.figs[t].forEach((f, i) => {
        const to = sl[t][i]!;
        if (!animate) return void f.position.copy(to);
        const from = f.position.clone();
        void this.tween(0.6, (k) => f.position.lerpVectors(from, to, ease(k)), 0.5);
      });
      for (let i = A.figs[t].length; i < want[t]; i++) {
        const f = this.figure(t, A.hex);
        f.rotation.y = side === 'a' ? 0 : Math.PI;
        f.position.copy(sl[t][i]!);
        this.scene.add(f);
        A.figs[t].push(f);
        if (animate) {
          f.scale.setScalar(0.01);
          void this.tween(0.45, (k) => f.scale.setScalar(Math.max(0.01, ease(k))), 0.1);
        }
      }
    }
    let m = 3;
    for (const s of ['a', 'd'] as SideKey[]) for (const t of KINDS) for (const v of slots(s, this.armies[s].n)[t]) m = Math.max(m, Math.abs(v.x));
    this.fitTo = m + 2.2;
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

  private volley(side: SideKey, fast: boolean): void {
    const A = this.armies[side];
    A.figs.c.forEach((f, i) =>
      window.setTimeout(() => {
        const barrel = f.userData.barrel as THREE.Group;
        this.puff(f.localToWorld((f.userData.muzzle as THREE.Vector3).clone()), true);
        cannon();
        void this.tween(0.5, (k) => (barrel.position.x = -Math.sin(k * Math.PI) * 0.25));
      }, i * 180),
    );
    const small = [...A.figs.s, ...A.figs.r];
    const share = fast ? 0.25 : 0.6;
    for (const f of small) {
      if (Math.random() < share) {
        window.setTimeout(() => {
          this.puff(f.localToWorld((f.userData.muzzle as THREE.Vector3).clone()), false);
          musket();
        }, Math.random() * 500);
      }
    }
  }

  // --- Steuerung von außen ---

  /** Läuft gerade der Kampf mit diesem Schlüssel? */
  started(key: string): boolean {
    return this.ok && key === this.key;
  }

  /** Neuer Kampf (key ändert sich) oder derselbe Kampf: dann nichts tun. */
  start(key: string, a: Side, d: Side): void {
    if (!this.ok || key === this.key) return;
    this.key = key;
    this.over = false;
    for (const s of ['a', 'd'] as SideKey[]) {
      for (const t of KINDS) {
        for (const f of this.armies[s].figs[t]) this.drop(f);
        this.armies[s].figs[t] = [];
      }
    }
    this.armies.a.hex = a.hex;
    this.armies.d.hex = d.hex;
    this.setArmy('a', a.n, false);
    this.setArmy('d', d.n, false);
    this.fit = this.fitTo;
    this.layout();
    this.run(true);
    battleNoise(true);
  }

  /** Ein Wurf: Salve, Verluste mit Schreien, kurzer Jubel des Gewinners. */
  roll(aN: number, dN: number, aLoss: number, dLoss: number, fast = false): void {
    if (!this.ok || this.over) return;
    this.volley('a', fast);
    window.setTimeout(() => this.volley('d', fast), 250);
    window.setTimeout(
      () => {
        for (let i = 0; i < Math.min(3, aLoss + dLoss); i++) scream(i * 0.18);
        this.setArmy('a', aN, true);
        this.setArmy('d', dN, true);
        if (aLoss !== dLoss && !fast) window.setTimeout(() => cheer(false, aLoss < dLoss ? -0.5 : 0.5), 450);
      },
      fast ? 350 : 700,
    );
  }

  /** Kampfende: lauter Jubel des Siegers, Lärm verebbt. */
  finish(winner: SideKey | null): void {
    if (!this.ok || this.over) return;
    this.over = true;
    window.setTimeout(() => {
      if (winner) cheer(true, winner === 'a' ? -0.3 : 0.3);
      battleNoise(false);
    }, 900);
  }

  /** Ansicht weg: Lärm aus, Zeichnen anhalten. */
  hide(): void {
    if (!this.ok) return;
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
    const hw = Math.max(this.fit, (3.6 * w) / h);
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
    const sway = still() ? 0 : Math.sin(now / 5000) * 1.2;
    this.cam.position.set(sway, 17, 21);
    this.cam.lookAt(0, 0, 0);
    this.renderer!.render(this.scene, this.cam);
  }
}
