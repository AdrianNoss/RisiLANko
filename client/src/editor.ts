import { t, tServer } from './i18n.ts';
import './style.css';
import { $, h } from './dom.ts';
import type { Continent, GameMap, Link, Territory } from './map.ts';
import { attachZoom } from './mapzoom.ts';

/**
 * Karteneditor: Aus einer fertigen SVG-Grafik (etwa aus Inkscape) wird eine
 * spielbare Karte. Gebiete sind Elemente der Grafik mit id; der Editor
 * ordnet ihnen Namen, Kontinent, Beschriftungsposition und Nachbarn zu, färbt
 * sie nach Kontinent und speichert map.json und map.svg über den Server.
 */

const PASSWORD_KEY = 'risilanko.admin';
const DRAFT_KEY = 'risilanko.editor.draft';
const SVG_NS = 'http://www.w3.org/2000/svg';
const SHAPES = new Set(['path', 'polygon', 'polyline', 'rect', 'circle', 'ellipse', 'g', 'use']);
const PALETTE = ['#d8bd6a', '#b9c97f', '#d9a27a', '#c9b5d6', '#9fc2c4', '#e0c98f', '#c7a3a0', '#a8b89a', '#d6c4a8', '#b0b8d0'];

interface Draft {
  map: GameMap;
  svg: string;
  /** Farbe je Kontinent-id, wird beim Speichern in die Grafik geschrieben */
  colors: Record<string, string>;
  /** id der Karte, aus der der Entwurf stammt, und ob sie hochgeladen ist */
  source?: { id: string; uploaded: boolean };
  /** Seewege als gestrichelte Linien in die Grafik zeichnen */
  drawSea: boolean;
}

type Mode = 'select' | 'links' | 'label';

const headers = (extra: Record<string, string> = {}) => ({ 'X-Admin-Password': sessionStorage.getItem(PASSWORD_KEY) ?? '', ...extra });

async function errorText(res: Response): Promise<{ text: string; problems: string[] }> {
  try {
    const data = (await res.json()) as { error?: string; problems?: string[] };
    return { text: data.error ? tServer(data.error) : t('Server antwortet mit {n}.', { n: res.status }), problems: data.problems ?? [] };
  } catch {
    return { text: t('Server antwortet mit {n}.', { n: res.status }), problems: [] };
  }
}

function slug(s: string): string {
  const map: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
  const out = s
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => map[c] ?? c)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return out.slice(0, 40) || 'gebiet';
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

/** Erstes Füllfarbe eines Elements (Attribut, Stil oder erstes Kind). */
function fillOf(el: Element): string {
  const own = el.getAttribute('fill') || (el as SVGElement).style?.fill;
  if (own && own !== 'none') return own;
  const child = el.querySelector('[fill]');
  return child?.getAttribute('fill') ?? '';
}

/**
 * Eine Fläche: ohne Text darin und mit Füllung. Linien, Beschriftungen und
 * Legenden der Grafik werden so keine Gebiete.
 */
function isArea(el: Element): boolean {
  if (el.querySelector('text')) return false;
  const shape = el.localName === 'g' ? el.querySelector('path,polygon,rect,circle,ellipse') : el;
  if (!shape) return false;
  return getComputedStyle(shape).fill !== 'none';
}

function toHex(color: string): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  const rgb = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(color);
  if (rgb) return `#${[rgb[1], rgb[2], rgb[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  return '';
}

class Editor {
  private d: Draft;
  private svg!: SVGSVGElement;
  private overlay!: SVGGElement;
  private viewBox = '';
  private size: { w: string | null; h: string | null } = { w: null, h: null };
  private mode: Mode = 'select';
  private selected = '';
  private linkType: 'land' | 'sea' = 'land';
  private side!: HTMLElement;
  private canvas!: HTMLElement;
  private problems: string[] | null = null;
  private status = h('p', { class: 'hint', role: 'status' });
  private modeBar!: HTMLElement;

  constructor(d: Draft) {
    this.d = d;
  }

  mount(): void {
    this.canvas = h('div', { class: 'map ed-canvas' });
    this.side = h('aside', { class: 'ed-side' });
    this.modeBar = h('div', { class: 'ed-modes row' });
    $('#app').replaceChildren(
      h(
        'div',
        { class: 'editor' },
        h('div', { class: 'ed-main' }, this.modeBar, this.canvas, h('p', { class: 'hint' }, t('Mausrad zoomt, Ziehen verschiebt. Elemente der Grafik mit gestricheltem Rand sind noch keinem Gebiet zugeordnet.'))),
        this.side,
      ),
    );
    this.loadSvg();
    this.render();
  }

  // --- Grafik ---

  private loadSvg(): void {
    const doc = new DOMParser().parseFromString(this.d.svg, 'image/svg+xml');
    const root = doc.documentElement;
    if (root.nodeName !== 'svg' || doc.querySelector('parsererror')) throw new Error(t('Die Datei ist keine gültige SVG-Grafik.'));
    const svg = document.importNode(root, true) as unknown as SVGSVGElement;
    this.size = { w: svg.getAttribute('width'), h: svg.getAttribute('height') };
    if (!svg.getAttribute('viewBox')) {
      const w = parseFloat(this.size.w ?? '1000') || 1000;
      const hh = parseFloat(this.size.h ?? '600') || 600;
      svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    }
    this.viewBox = svg.getAttribute('viewBox') ?? '';
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.classList.add('map-svg');
    this.svg = svg;
    this.overlay = document.createElementNS(SVG_NS, 'g') as SVGGElement;
    this.overlay.id = 'ed-overlay';
    svg.append(this.overlay);
    this.canvas.replaceChildren(svg);
    attachZoom(this.canvas, svg);
    svg.addEventListener('click', (e) => this.onClick(e as MouseEvent));
    svg.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.select('');
    });
  }

  /** Elemente, die ein Gebiet sein können: mit id, ohne weitere ids darin. */
  private candidates(): Element[] {
    return [...this.svg.querySelectorAll('[id]')].filter(
      (el) => SHAPES.has(el.localName) && !el.closest('#ed-overlay') && el.id !== 'seewege' && !el.querySelector('[id]') && !el.closest('defs,clipPath,mask,pattern') && isArea(el),
    );
  }

  private candidateAt(target: EventTarget | null): Element | null {
    let el = target instanceof Element ? target : null;
    while (el && el !== this.svg) {
      if (el.id && SHAPES.has(el.localName) && !el.querySelector('[id]')) return el;
      el = el.parentElement;
    }
    return null;
  }

  private toMap(clientX: number, clientY: number): [number, number] {
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return [0, 0];
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return [Math.round(p.x), Math.round(p.y)];
  }

  private centerOf(el: Element): [number, number] {
    const r = el.getBoundingClientRect();
    return this.toMap(r.left + r.width / 2, r.top + r.height / 2);
  }

  private bySvg(svgId: string): Territory | undefined {
    return this.d.map.territories.find((x) => x.svgId === svgId);
  }

  private territory(id: string): Territory | undefined {
    return this.d.map.territories.find((x) => x.id === id);
  }

  private onClick(e: MouseEvent): void {
    const el = this.candidateAt(e.target);
    const tr = el ? this.bySvg(el.id) : undefined;
    if (this.mode === 'label') {
      const cur = this.territory(this.selected);
      if (!cur) return;
      cur.labelPos = this.toMap(e.clientX, e.clientY);
      this.changed();
      return;
    }
    if (this.mode === 'links') {
      const cur = this.territory(this.selected);
      if (!cur || !tr) {
        if (tr) this.select(tr.id);
        return;
      }
      if (tr.id === cur.id) return;
      this.toggleLink(cur.id, tr.id);
      return;
    }
    if (!el) {
      this.select('');
      return;
    }
    if (tr) this.select(tr.id);
    else this.select(`svg:${el.id}`);
  }

  private toggleLink(a: string, b: string): void {
    const links = this.d.map.links;
    const i = links.findIndex((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    if (i >= 0) {
      if (links[i]!.type !== this.linkType) links[i]!.type = this.linkType;
      else links.splice(i, 1);
    } else links.push({ a, b, type: this.linkType });
    this.changed();
  }

  private select(id: string): void {
    this.selected = id;
    this.render();
  }

  /** Gebiet aus einem Element der Grafik anlegen. */
  private createTerritory(svgId: string): void {
    const el = this.svg.getElementById(svgId);
    if (!el) return;
    const taken = new Set(this.d.map.territories.map((x) => x.id));
    const base = slug(svgId.replace(/^t-/, ''));
    const id = uniqueId(base, taken);
    const name = id.replace(/-\d+$/, '').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    if (this.d.map.continents.length === 0) this.addContinent();
    const continent = this.d.map.continents[0]!.id;
    this.d.map.territories.push({ id, name, continent, svgId, labelPos: this.centerOf(el) });
    this.selected = id;
    this.changed();
  }

  /** Alle freien Elemente auf einmal anlegen. */
  private createAll(): void {
    for (const el of this.candidates()) if (!this.bySvg(el.id)) this.createTerritory(el.id);
    this.selected = '';
    this.changed();
  }

  private removeTerritory(id: string): void {
    this.d.map.territories = this.d.map.territories.filter((x) => x.id !== id);
    this.d.map.links = this.d.map.links.filter((l) => l.a !== id && l.b !== id);
    this.selected = '';
    this.changed();
  }

  private renameTerritory(tr: Territory, next: string): void {
    const id = slug(next);
    if (id === tr.id) return;
    if (this.territory(id)) {
      this.flash(t('Die id „{id}“ ist schon vergeben.', { id }), true);
      return;
    }
    for (const l of this.d.map.links) {
      if (l.a === tr.id) l.a = id;
      if (l.b === tr.id) l.b = id;
    }
    tr.id = id;
    this.selected = id;
    this.changed();
  }

  private addContinent(): void {
    const taken = new Set(this.d.map.continents.map((c) => c.id));
    const id = uniqueId('kontinent', taken);
    this.d.map.continents.push({ id, name: t('Neuer Kontinent'), bonus: 2 });
    this.d.colors[id] = PALETTE[this.d.map.continents.length % PALETTE.length]!;
  }

  private changed(): void {
    this.problems = null;
    this.saveDraft();
    this.render();
  }

  private saveDraft(): void {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...this.d, svg: this.serialize() }));
    } catch {
      // zu groß für den Speicher des Browsers: dann eben ohne Entwurf
    }
  }

  private flash(msg: string, error = false): void {
    this.status.className = error ? 'error' : 'hint saved';
    this.status.textContent = msg;
  }

  // --- Anzeige ---

  private render(): void {
    this.paint();
    this.renderModes();
    this.renderSide();
  }

  /** Farben, Markierungen, Verbindungen und Beschriftungspunkte zeichnen. */
  private paint(): void {
    const assigned = new Map(this.d.map.territories.map((x) => [x.svgId, x]));
    for (const el of this.candidates()) {
      const tr = assigned.get(el.id);
      el.classList.toggle('ed-free', !tr);
      el.classList.toggle('ed-territory', !!tr);
      el.classList.toggle('ed-selected', !!tr && tr.id === this.selected || this.selected === `svg:${el.id}`);
      const cur = this.territory(this.selected);
      const linked = !!tr && !!cur && this.d.map.links.some((l) => (l.a === cur.id && l.b === tr.id) || (l.b === cur.id && l.a === tr.id));
      el.classList.toggle('ed-linked', linked);
      if (tr) this.applyColor(el, this.d.colors[tr.continent]);
    }
    const ns = (tag: string, attrs: Record<string, string | number>) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };
    const parts: Element[] = [];
    const pos = new Map(this.d.map.territories.map((x) => [x.id, x.labelPos]));
    for (const l of this.d.map.links) {
      const a = pos.get(l.a);
      const b = pos.get(l.b);
      if (!a || !b) continue;
      const active = l.a === this.selected || l.b === this.selected;
      parts.push(ns('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: `ed-link ed-${l.type}${active ? ' active' : ''}` }));
    }
    for (const x of this.d.map.territories) parts.push(ns('circle', { cx: x.labelPos[0], cy: x.labelPos[1], r: x.id === this.selected ? 7 : 4, class: `ed-dot${x.id === this.selected ? ' active' : ''}` }));
    this.overlay.replaceChildren(...parts);
  }

  private applyColor(el: Element, color: string | undefined): void {
    if (!color) return;
    if (el.localName === 'g') {
      el.setAttribute('fill', color);
      el.querySelectorAll('[fill]').forEach((c) => {
        if (c.getAttribute('fill') !== 'none') c.setAttribute('fill', color);
      });
    } else el.setAttribute('fill', color);
    const st = (el as SVGElement).style;
    if (st?.fill) st.fill = color;
  }

  private renderModes(): void {
    const btn = (m: Mode, label: string, title: string) =>
      h('button', { type: 'button', class: this.mode === m ? 'primary' : '', title, onclick: () => { this.mode = m; this.render(); } }, label);
    const type = h('select', { 'aria-label': t('Art der Verbindung'), onchange: (e: Event) => { this.linkType = (e.target as HTMLSelectElement).value as 'land' | 'sea'; } }, h('option', { value: 'land' }, t('Landgrenze')), h('option', { value: 'sea' }, t('Seeweg')));
    type.value = this.linkType;
    const hints: Record<Mode, string> = {
      select: t('Klick auf ein Element: Gebiet wählen oder anlegen. Rechtsklick hebt die Auswahl auf.'),
      links: t('Erst ein Gebiet wählen, dann Nachbarn anklicken: Klick verbindet, zweiter Klick trennt.'),
      label: t('Klick auf die Karte setzt die Position für Armeezahl und Beschriftung des gewählten Gebiets.'),
    };
    this.modeBar.replaceChildren(
      btn('select', t('Auswählen'), hints.select),
      btn('links', t('Nachbarn'), hints.links),
      btn('label', t('Beschriftung'), hints.label),
      this.mode === 'links' ? type : '',
      h('small', { class: 'hint' }, hints[this.mode]),
    );
  }

  private renderSide(): void {
    const m = this.d.map;
    const free = this.candidates().filter((el) => !this.bySvg(el.id)).length;
    const lonely = m.territories.filter((x) => !m.links.some((l) => l.a === x.id || l.b === x.id)).length;
    const meta = h(
      'section',
      { class: 'panel' },
      h('h2', {}, t('Karte')),
      this.text(t('Name'), m.name, (v) => (m.name = v)),
      this.text(t('Name auf Englisch'), m.names?.en ?? '', (v) => (m.names = v ? { ...m.names, en: v } : undefined)),
      this.text(t('id (Kleinbuchstaben, Ziffern, -)'), m.id, (v) => (m.id = slug(v))),
      this.num(t('Höchstens Spieler'), m.maxPlayers, 2, 10, (v) => (m.maxPlayers = v)),
      h('p', { class: 'hint' }, t('{t} Gebiete, {c} Kontinente, {l} Verbindungen. Frei in der Grafik: {f}. Ohne Nachbarn: {n}.', { t: m.territories.length, c: m.continents.length, l: m.links.length, f: free, n: lonely })),
      free > 0 ? h('button', { type: 'button', onclick: () => this.createAll() }, t('Alle freien Elemente als Gebiete anlegen')) : '',
    );
    this.side.replaceChildren(this.selectionPanel(), meta, this.continentsPanel(), this.checkPanel());
  }

  private text(label: string, value: string, set: (v: string) => void): HTMLElement {
    const input = h('input', { type: 'text', value, maxlength: '60' });
    input.addEventListener('change', () => {
      set(input.value.trim());
      this.changed();
    });
    return h('label', { class: 'setting' }, h('span', {}, label), input);
  }

  private num(label: string, value: number, min: number, max: number, set: (v: number) => void): HTMLElement {
    const input = h('input', { type: 'number', min: String(min), max: String(max), value: String(value) });
    input.addEventListener('change', () => {
      set(Math.max(min, Math.min(max, Number(input.value) || min)));
      this.changed();
    });
    return h('label', { class: 'setting' }, h('span', {}, label), input);
  }

  private selectionPanel(): HTMLElement {
    if (this.selected.startsWith('svg:')) {
      const svgId = this.selected.slice(4);
      return h(
        'section',
        { class: 'panel' },
        h('h2', {}, t('Element „{id}“', { id: svgId })),
        h('p', { class: 'hint' }, t('Dieses Element der Grafik ist noch kein Gebiet.')),
        h('button', { type: 'button', class: 'primary', onclick: () => this.createTerritory(svgId) }, t('Als Gebiet anlegen')),
      );
    }
    const tr = this.territory(this.selected);
    if (!tr) return h('section', { class: 'panel' }, h('h2', {}, t('Gebiet')), h('p', { class: 'hint' }, t('Klick auf ein Element der Karte, um es als Gebiet anzulegen oder zu bearbeiten.')));
    const cont = h('select', { 'aria-label': t('Kontinent') }, ...this.d.map.continents.map((c) => h('option', { value: c.id }, c.name)));
    cont.value = tr.continent;
    cont.addEventListener('change', () => {
      tr.continent = cont.value;
      this.changed();
    });
    const neighbours = this.d.map.links
      .filter((l) => l.a === tr.id || l.b === tr.id)
      .map((l) => {
        const other = this.territory(l.a === tr.id ? l.b : l.a);
        return h('li', {}, other?.name ?? '?', ' ', h('small', { class: 'hint' }, l.type === 'sea' ? t('Seeweg') : t('Landgrenze')), ' ', h('button', { type: 'button', class: 'text', onclick: () => { this.d.map.links = this.d.map.links.filter((x) => x !== l); this.changed(); } }, '✕'));
      });
    return h(
      'section',
      { class: 'panel' },
      h('h2', {}, tr.name),
      this.text(t('Name'), tr.name, (v) => (tr.name = v || tr.name)),
      this.text(t('Name auf Englisch'), tr.names?.en ?? '', (v) => (tr.names = v ? { ...tr.names, en: v } : undefined)),
      (() => {
        const el = this.text(t('id'), tr.id, () => undefined);
        const input = el.querySelector('input')!;
        input.addEventListener('change', () => this.renameTerritory(tr, input.value), { capture: true });
        return el;
      })(),
      h('label', { class: 'setting' }, h('span', {}, t('Kontinent')), cont),
      h('p', { class: 'hint' }, t('Element in der Grafik: {id}. Beschriftung bei {x}, {y}.', { id: tr.svgId, x: tr.labelPos[0], y: tr.labelPos[1] })),
      h('h3', {}, t('Nachbarn ({n})', { n: neighbours.length })),
      neighbours.length ? h('ul', { class: 'ed-neighbours' }, ...neighbours) : h('p', { class: 'hint' }, t('Noch keine. Modus „Nachbarn“ wählen und angrenzende Gebiete anklicken.')),
      h('button', { type: 'button', class: 'text', onclick: () => { if (window.confirm(t('Gebiet „{name}“ entfernen? Das Element bleibt in der Grafik.', { name: tr.name }))) this.removeTerritory(tr.id); } }, t('Gebiet entfernen')),
    );
  }

  private continentsPanel(): HTMLElement {
    const rows = this.d.map.continents.map((c: Continent) => {
      const name = h('input', { type: 'text', value: c.name, maxlength: '40', 'aria-label': t('Name') });
      name.addEventListener('change', () => {
        c.name = name.value.trim() || c.name;
        this.changed();
      });
      const en = h('input', { type: 'text', value: c.names?.en ?? '', maxlength: '40', placeholder: t('englisch'), 'aria-label': t('Name auf Englisch') });
      en.addEventListener('change', () => {
        c.names = en.value.trim() ? { en: en.value.trim() } : undefined;
        this.changed();
      });
      const bonus = h('input', { type: 'number', min: '0', max: '20', value: String(c.bonus), class: 'dice-num', 'aria-label': t('Bonus') });
      bonus.addEventListener('change', () => {
        c.bonus = Math.max(0, Math.min(20, Number(bonus.value) || 0));
        this.changed();
      });
      const color = h('input', { type: 'color', value: this.d.colors[c.id] || '#d8bd6a', 'aria-label': t('Farbe') });
      color.addEventListener('change', () => {
        this.d.colors[c.id] = color.value;
        this.changed();
      });
      const count = this.d.map.territories.filter((x) => x.continent === c.id).length;
      const del = h('button', {
        type: 'button',
        class: 'text',
        disabled: count > 0 || this.d.map.continents.length === 1,
        title: count > 0 ? t('Erst die Gebiete einem anderen Kontinent zuordnen.') : '',
        onclick: () => {
          this.d.map.continents = this.d.map.continents.filter((x) => x !== c);
          this.changed();
        },
      }, '✕');
      const assign = h('button', {
        type: 'button',
        class: 'text',
        disabled: !this.territory(this.selected),
        title: t('Gewähltes Gebiet diesem Kontinent zuordnen'),
        onclick: () => {
          const tr = this.territory(this.selected);
          if (tr) tr.continent = c.id;
          this.changed();
        },
      }, '←');
      return h('tr', {}, h('td', {}, color), h('td', {}, name, en), h('td', {}, bonus), h('td', { class: 'num' }, String(count)), h('td', {}, assign, del));
    });
    return h(
      'section',
      { class: 'panel' },
      h('h2', {}, t('Kontinente')),
      h('table', { class: 'ed-continents' }, h('thead', {}, h('tr', {}, h('th', {}, t('Farbe')), h('th', {}, t('Name')), h('th', {}, t('Bonus')), h('th', {}, t('Gebiete')), h('th', {}))), h('tbody', {}, ...rows)),
      h('button', { type: 'button', onclick: () => { this.addContinent(); this.changed(); } }, t('Kontinent hinzufügen')),
      h('small', { class: 'hint' }, t('Die Farbe färbt die Gebiete in der Grafik. Der Bonus sind die Zusatzarmeen für einen ganz gehaltenen Kontinent.')),
    );
  }

  private checkPanel(): HTMLElement {
    const sea = h('input', { type: 'checkbox' });
    sea.checked = this.d.drawSea;
    sea.addEventListener('change', () => {
      this.d.drawSea = sea.checked;
      this.saveDraft();
    });
    const sameUploaded = !!this.d.source?.uploaded && this.d.source.id === this.d.map.id;
    const list = this.problems === null ? '' : this.problems.length === 0 ? h('p', { class: 'hint saved' }, t('Keine Fehler gefunden. Die Karte ist spielbar.')) : h('ul', { class: 'error ed-problems' }, ...this.problems.map((p) => h('li', {}, p)));
    return h(
      'section',
      { class: 'panel' },
      h('h2', {}, t('Prüfen und speichern')),
      h('label', { class: 'flag' }, sea, ' ', t('Seewege als gestrichelte Linien in die Grafik zeichnen')),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', onclick: () => void this.check() }, t('Prüfen')),
        h('button', { type: 'button', class: 'primary', onclick: () => void this.save(sameUploaded) }, sameUploaded ? t('Speichern (ersetzt „{id}“)', { id: this.d.map.id }) : t('Als neue Karte speichern')),
        h('button', { type: 'button', class: 'text', onclick: () => this.download() }, t('map.json herunterladen')),
      ),
      list,
      this.status,
      h('p', { class: 'hint' }, t('Der Entwurf bleibt in diesem Browser gespeichert, bis du einen neuen beginnst.')),
      h('div', { class: 'row' }, h('a', { href: '/admin#karten' }, t('Zurück zum Admin-Panel')), h('button', { type: 'button', class: 'text', onclick: () => { if (window.confirm(t('Entwurf verwerfen und neu beginnen?'))) { localStorage.removeItem(DRAFT_KEY); void start(); } } }, t('Neuer Entwurf'))),
    );
  }

  // --- Speichern ---

  /** Grafik ohne Editor-Zutaten, mit ursprünglicher Größe. */
  private serialize(): string {
    const clone = this.svg.cloneNode(true) as SVGSVGElement;
    clone.querySelector('#ed-overlay')?.remove();
    clone.querySelectorAll('.ed-free,.ed-territory,.ed-selected,.ed-linked').forEach((el) => {
      el.classList.remove('ed-free', 'ed-territory', 'ed-selected', 'ed-linked');
      if (!el.getAttribute('class')) el.removeAttribute('class');
    });
    clone.classList.remove('map-svg');
    if (!clone.getAttribute('class')) clone.removeAttribute('class');
    clone.setAttribute('viewBox', this.viewBox);
    if (this.size.w) clone.setAttribute('width', this.size.w);
    if (this.size.h) clone.setAttribute('height', this.size.h);
    clone.querySelector('#seewege')?.remove();
    if (this.d.drawSea) {
      const g = document.createElementNS(SVG_NS, 'g');
      g.id = 'seewege';
      g.setAttribute('fill', 'none');
      g.setAttribute('stroke', '#3a4c55');
      g.setAttribute('stroke-width', '2');
      g.setAttribute('stroke-dasharray', '3 7');
      g.setAttribute('stroke-linecap', 'round');
      g.setAttribute('pointer-events', 'none');
      const pos = new Map(this.d.map.territories.map((x) => [x.id, x.labelPos]));
      for (const l of this.d.map.links.filter((x: Link) => x.type === 'sea')) {
        const a = pos.get(l.a);
        const b = pos.get(l.b);
        if (!a || !b) continue;
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', String(a[0]));
        line.setAttribute('y1', String(a[1]));
        line.setAttribute('x2', String(b[0]));
        line.setAttribute('y2', String(b[1]));
        g.append(line);
      }
      // unter die Gebiete, damit Klicks dort ankommen
      clone.insertBefore(g, clone.firstElementChild?.nextSibling ?? null);
    }
    return new XMLSerializer().serializeToString(clone);
  }

  private body(replace = false): string {
    const m = this.d.map;
    const clean: GameMap = {
      id: m.id,
      name: m.name,
      ...(m.names?.en ? { names: { en: m.names.en } } : {}),
      maxPlayers: m.maxPlayers,
      continents: m.continents,
      territories: m.territories,
      links: m.links,
    };
    return JSON.stringify({ map: clean, svg: this.serialize(), replace });
  }

  private async check(): Promise<void> {
    this.flash(t('Prüfe …'));
    const res = await fetch('/api/admin/editor/check', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: this.body() });
    if (!res.ok) return this.flash((await errorText(res)).text, true);
    this.problems = ((await res.json()) as { problems: string[] }).problems;
    this.status.textContent = '';
    this.renderSide();
  }

  private async save(replace: boolean): Promise<void> {
    this.flash(t('Speichere …'));
    const res = await fetch('/api/admin/editor/save', { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: this.body(replace) });
    if (!res.ok) {
      const e = await errorText(res);
      this.problems = e.problems.length ? e.problems : null;
      this.renderSide();
      return this.flash(e.text, true);
    }
    this.d.source = { id: this.d.map.id, uploaded: true };
    this.problems = [];
    this.saveDraft();
    this.renderSide();
    this.flash(t('Gespeichert. Die Karte „{name}“ steht im Admin-Panel unter Karten und ist freigegeben.', { name: this.d.map.name }));
  }

  private download(): void {
    const raw = JSON.parse(this.body()) as { map: GameMap };
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(raw.map, null, 2)], { type: 'application/json' })), download: 'map.json' });
    a.click();
  }
}

// --- Start ---

async function fromMap(id: string, uploaded: boolean): Promise<Draft> {
  const [j, s] = await Promise.all([
    fetch(`/api/admin/maps/${encodeURIComponent(id)}/map.json`, { headers: headers() }),
    fetch(`/api/admin/maps/${encodeURIComponent(id)}/map.svg`, { headers: headers() }),
  ]);
  if (!j.ok || !s.ok) throw new Error(t('Karte konnte nicht geladen werden.'));
  const map = (await j.json()) as GameMap;
  const svg = await s.text();
  // Farben aus der Grafik lesen: erstes Gebiet je Kontinent
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const colors: Record<string, string> = {};
  for (const tr of map.territories) {
    if (colors[tr.continent]) continue;
    const el = doc.getElementById(tr.svgId);
    const c = el ? toHex(fillOf(el)) : '';
    if (c) colors[tr.continent] = c;
  }
  map.continents.forEach((c, i) => (colors[c.id] ??= PALETTE[i % PALETTE.length]!));
  if (!uploaded) {
    // eingebaute Karte: als Kopie unter neuer id
    map.id = `${map.id}-kopie`;
    map.name = t('{name} (Kopie)', { name: map.name });
  }
  return { map, svg, colors, source: { id, uploaded }, drawSea: false };
}

function fromSvg(svg: string, fileName: string): Draft {
  const base = slug(fileName.replace(/\.svg$/i, ''));
  return {
    map: { id: base, name: fileName.replace(/\.svg$/i, ''), maxPlayers: 8, continents: [{ id: 'kontinent', name: t('Neuer Kontinent'), bonus: 2 }], territories: [], links: [] },
    svg,
    colors: { kontinent: PALETTE[0]! },
    drawSea: true,
  };
}

function open(d: Draft): void {
  try {
    new Editor(d).mount();
  } catch (err) {
    void start((err as Error).message);
  }
}

async function start(error = ''): Promise<void> {
  const pw = sessionStorage.getItem(PASSWORD_KEY);
  if (!pw) {
    const input = h('input', { type: 'password', placeholder: t('Admin-Passwort'), 'aria-label': t('Admin-Passwort'), autofocus: true });
    $('#app').replaceChildren(
      h(
        'section',
        { class: 'join panel' },
        h('h2', {}, t('Karteneditor')),
        h('form', { onsubmit: (e: Event) => { e.preventDefault(); sessionStorage.setItem(PASSWORD_KEY, input.value); void start(); } }, input, h('button', { type: 'submit' }, t('Anmelden'))),
      ),
    );
    return;
  }
  const res = await fetch('/api/admin/overview', { headers: headers() });
  if (res.status === 401) {
    sessionStorage.removeItem(PASSWORD_KEY);
    return start();
  }
  const o = (await res.json()) as { maps: { id: string; name: string; uploaded: boolean }[] };
  const wanted = new URLSearchParams(location.search).get('map');
  if (wanted && !error) {
    const m = o.maps.find((x) => x.id === wanted);
    history.replaceState(null, '', '/admin/editor');
    if (m) {
      try {
        return open(await fromMap(m.id, m.uploaded));
      } catch (err) {
        error = (err as Error).message;
      }
    }
  }
  let draft: Draft | null = null;
  try {
    draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
  } catch {
    draft = null;
  }
  const pick = h('select', { 'aria-label': t('Vorlage') }, ...o.maps.map((m) => h('option', { value: m.id }, m.name, m.uploaded ? '' : t(' (eingebaut, wird kopiert)'))));
  const file = h('input', { type: 'file', accept: '.svg,image/svg+xml', 'aria-label': t('SVG-Grafik') });
  const msg = h('p', { class: 'error' }, error);
  $('#app').replaceChildren(
    h(
      'div',
      { class: 'admin' },
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, t('Neue Karte aus einer SVG-Grafik')),
        h('p', { class: 'hint' }, t('Zeichne die Karte in einem Grafikprogramm wie Inkscape. Jedes Gebiet ist ein eigener Pfad oder eine Gruppe mit eigener id. Der Editor macht daraus Gebiete, Kontinente und Nachbarn.')),
        h('form', { class: 'row', onsubmit: async (e: Event) => {
          e.preventDefault();
          const f = file.files?.[0];
          if (!f) return;
          if (f.size > 20 << 20) return void (msg.textContent = t('Die Grafik ist größer als 20 MB.'));
          open(fromSvg(await f.text(), f.name));
        } }, file, h('button', { type: 'submit', class: 'primary' }, t('Öffnen'))),
      ),
      h(
        'section',
        { class: 'panel' },
        h('h2', {}, t('Vorhandene Karte bearbeiten')),
        h('p', { class: 'hint' }, t('Hochgeladene Karten lassen sich ersetzen. Eingebaute Karten öffnet der Editor als Kopie unter neuer id.')),
        h('form', { class: 'row', onsubmit: async (e: Event) => {
          e.preventDefault();
          const m = o.maps.find((x) => x.id === pick.value);
          if (!m) return;
          try {
            open(await fromMap(m.id, m.uploaded));
          } catch (err) {
            msg.textContent = (err as Error).message;
          }
        } }, pick, h('button', { type: 'submit' }, t('Öffnen'))),
      ),
      draft
        ? h('section', { class: 'panel' }, h('h2', {}, t('Entwurf fortsetzen')), h('p', { class: 'hint' }, t('„{name}“ mit {n} Gebieten, zuletzt in diesem Browser bearbeitet.', { name: draft.map.name, n: draft.map.territories.length })), h('button', { type: 'button', class: 'primary', onclick: () => open(draft) }, t('Fortsetzen')))
        : '',
      msg,
    ),
  );
}

const subtitle = document.querySelector('.topbar small');
if (subtitle) subtitle.textContent = t('Karteneditor');
const footerLink = document.querySelector('.footer a');
if (footerLink) footerLink.textContent = t('Zum Admin-Panel');
void start();
