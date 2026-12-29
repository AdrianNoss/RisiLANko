import { conquestName, missionText, place, t, tn, tNodes } from './i18n.ts';
import { BOT_NAMES, colorById, teamName } from './constants.ts';
import type { Connection } from './connection.ts';
import { $, h } from './dom.ts';
import { BattleStage, type Force } from './battle3d.ts';
import { die3d } from './die3d.ts';
import { figures } from './figures.ts';
import { closeSummary, openSummary } from './summary.ts';
import { floatWin, type FloatWin } from './floatwin.ts';
import type { GameMap } from './map.ts';
import { loadMapInto } from './mapview.ts';
import { attachZoom } from './mapzoom.ts';
import { STAGE_NAMES, say, silence, type NarratorMoment } from './narrator.ts';
import { fanfare, soundOff, soundOn, victoryMusic } from './sound.ts';
import { celebrate } from './celebration.ts';
import { unitArt } from './cardart.ts';
import { Ranking } from './beamer.ts';
import type { Attack, Card, CardSymbol, Gate, GameEvent, GameView, LiveBattle, LobbyState, Orders, Pact, PublicPlayer, TerritoryState } from './protocol.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Nach so vielen ms ohne Würfeln blinkt „ROLL JETZT!“ */
const ROLL_NOW_AFTER = 10_000;
/** … spätestens so viele ms vor dem automatischen Wurf */
const ROLL_NOW_BEFORE_AUTO = 3000;
/** Merker in der Wiedergabe: die Bewegungsphase wurde schon angesagt (höher als jede Kampfstufe). */
const MOVE_STAGE = 99;
/** Was ein gewähltes Gebiet in der Planung bedeutet: Angriff von dort, Vorstoß von dort oder Verschieben. */
type Pick = 'attack' | 'surge' | 'move';
type Board = Record<string, TerritoryState>;

const PLACE_HELP = t('Klick auf ein eigenes Gebiet setzt eine Armee, Umschalt-Klick alle übrigen, Strg-Klick fünf. Rechtsklick nimmt eine zurück, Umschalt-Rechtsklick alle.');

const SYMBOL_NAMES = { soldat: t('Soldat'), reiter: t('Reiter'), kanone: t('Kanone'), joker: t('Joker') } as const;

interface PendingAmount {
  kind: Pick;
  from: string;
  to: string;
  max: number;
  /** Bereits geplante Armeen; dann ist 0 erlaubt und bricht den Befehl ab. */
  current?: number;
}

interface Playback {
  key: string;
  board: Board;
  index: number;
  timer: number | undefined;
  stage: number;
  log: HTMLElement[];
  done: boolean;
  /** Live-Auflösung: Kämpfe wurden schon live gezeigt und werden nicht nachgespielt. */
  live: boolean;
  /** Wartet auf weitere Schritte vom Server. */
  idle: boolean;
}

/** Spielbildschirm: Karte, Befehle in der Planung und Rückblick der Auflösung. */
export class GameScreen {
  private view!: GameView;
  private deadline = 0;
  private gate: Gate | null = null;
  /** Ansage der neuen Phase, die wartet, bis das offene Tor bestätigt ist. */
  private announce: NarratorMoment | null = null;
  /** Schon angesagtes Tor, damit jede Ansage nur einmal kommt. */
  private gateKey = '';
  private lobby: LobbyState | null = null;
  private map: GameMap | null = null;
  private mapId = '';
  private svg: SVGSVGElement | null = null;
  private adjacency = new Map<string, Set<string>>();
  private names = new Map<string, string>();

  private draft: Orders = {};
  private draftKey = '';
  private dirty = false;
  private sent = false;
  private selected: string | null = null;
  /** Offene Armeenwahl; beim erneuten Klick auf ein angegriffenes Ziel eine je Angriff dorthin. */
  private pending: PendingAmount[] = [];
  private cardSelection = new Set<number>();
  private playback: Playback | null = null;
  private clock: number;
  private error = '';
  private liveRolls = -1;
  /** Würfel drehen bis zu diesem Zeitpunkt; erst dann zeigen sie Augen und Verluste. */
  private spinUntil = 0;
  private spinStart = 0;
  private spinTimer = 0;
  private spinLanded = 0;
  private spinFinish: (() => void) | null = null;
  private liveStage = 0;
  /** Runde, deren Nachschub-Übersicht ich weggeklickt habe */
  private supplyClosed = -1;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.supplyOpen() && !(e.target as HTMLElement | null)?.closest('input, textarea, select')) {
      this.closeSupply();
      return;
    }
    const inAmount = !!(e.target as HTMLElement | null)?.closest('.amount-dialog');
    if (e.key === 'Escape' && (this.selected || this.pending.length) && (inAmount || !(e.target as HTMLElement | null)?.closest('input, textarea, select'))) {
      this.selected = null;
      this.pending = [];
      this.render();
      return;
    }
    if (e.key === 'Enter' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && this.view && this.isPlanning() && !this.pending.length && !(e.target as HTMLElement | null)?.closest('input, textarea, select, button, a, dialog')) {
      e.preventDefault();
      this.submit();
      return;
    }
    if (e.code !== 'Space' || (e.target as HTMLElement | null)?.closest('input, textarea, select, button')) return;
    if (Date.now() < this.spinUntil) return;
    if (this.myConfirm()) {
      e.preventDefault();
      this.conn.send({ t: 'confirm' });
    } else if (this.myDiceTurn()) {
      e.preventDefault();
      this.conn.send({ t: 'dice', action: 'roll' });
    }
  };

  private readonly windows: FloatWin[];
  private showOrders = false;
  private noBlitz = false;
  /** Wurf, auf den ich gerade warten lasse, und seit wann (für „ROLL JETZT!“) */
  private rollWaitKey = '';
  private rollWaitSince = 0;
  private showMission = false;
  private hideReclaim = false;
  private summaryShown = false;
  private victoryPlayed = false;
  /** Beendet Konfetti und Siegesbanner */
  private endCelebration: (() => void) | null = null;
  /** Öffnet nach der Siegesfeier die Auswertung */
  private celebrationTimer = 0;
  private readonly stage = new BattleStage();
  /** Live-Rangliste, nur im Beamer-Modus */
  private readonly ranking: Ranking | null = null;
  /** Beamer: schließt die Nachschub-Übersicht von selbst */
  private supplyTimer = 0;
  private afterBattle: (() => void)[] = [];
  /** Bündnisse: Formular im Fenster und schon bekannte Pakte und Angebote (für Hinweise). */
  private pactTo = '';
  private pactRounds = 3;
  private pactsKey = '';
  private knownPacts: Map<string, Pact> | null = null;
  private knownOffers = new Set<string>();

  constructor(
    private readonly root: HTMLElement,
    private readonly conn: Connection,
    private readonly playerId: () => string,
    /** Beamer-Modus: nur zuschauen, große Live-Rangliste statt Bedienleisten */
    private readonly beamer = false,
  ) {
    if (beamer) this.ranking = new Ranking();
    // Die Karte füllt den Bildschirm. Feldherren und Befehle stehen als feste
    // Leisten im Streifen über der Karte, Karten und Bericht klappen unten auf.
    const cards = floatWin({ id: 'cards', title: t('Karten'), key: 'k', side: 'bottom', bodyId: 'g-cards' });
    cards.root.classList.add('g-cards');
    const report = floatWin({ id: 'report', title: t('Bericht'), key: 'r', side: 'bottom-right', bodyId: 'g-report', defaultOpen: false });
    report.root.classList.add('g-report');
    const pacts = floatWin({ id: 'pacts', title: t('Bündnisse'), key: 'b', side: 'bottom-right', bodyId: 'g-pacts', defaultOpen: false });
    pacts.root.classList.add('g-pacts');
    this.windows = [cards, report, pacts];
    root.replaceChildren(
      h(
        'div',
        { class: 'game' },
        h('section', { class: 'g-map' }, h('div', { id: 'g-map', class: 'map' }), h('div', { id: 'g-battle', class: 'battle', hidden: true }, this.stage.ok ? this.stage.el : '', h('div', { id: 'g-battle-ui' })), h('div', { id: 'g-gate', class: 'gate-card panel', hidden: true }), h('div', { id: 'g-supply', class: 'supply-card panel', role: 'dialog', 'aria-label': t('Nachschub'), hidden: true })),
        // Streifen über der Karte: links Feldherren, Mitte Runde, rechts Befehle.
        // Ein Flex-Layout teilt den Platz, damit sich nichts überlappt.
        h(
          'div',
          { class: 'top-strip' },
          h('div', { class: 'strip-side strip-left' }, h('ol', { id: 'g-players', class: 'top-bar top-left panel', 'aria-label': t('Feldherren') })),
          h('header', { class: 'game-bar panel' }, h('span', { id: 'g-round' }), h('span', { id: 'g-phase' }), h('span', { id: 'g-clock', class: 'clock' }), h('span', { id: 'g-pause' }), h('span', { id: 'g-narrator', class: 'narrator' })),
          h('div', { class: 'strip-side strip-right' }, h('div', { class: 'top-bar top-right panel g-side', 'aria-label': t('Befehle') }, h('div', { id: 'g-side', class: 'bar-row' }), h('div', { id: 'g-pops', class: 'bar-pops' }))),
        ),
        h('div', { class: 'bottom-dock' }, ...this.windows.map((w) => w.root)),
        this.ranking ? this.ranking.el : '',
      ),
    );
    if (beamer) root.querySelector('.game')!.classList.add('beamer-game');
    this.clock = window.setInterval(() => this.renderClock(), 250);
    soundOn();
    document.addEventListener('keydown', this.onKey);
    this.stripSize.observe(root.querySelector('.strip-left')!);
  }

  // Der Platz der Feldherren hängt an Fenster, Ansage und Befehlen. Erst im nächsten
  // Bild anpassen, sonst meldet der Browser eine Schleife.
  private readonly stripSize = new ResizeObserver(() => requestAnimationFrame(() => {
    const list = document.getElementById('g-players');
    if (list) this.fitPlayers(list);
    this.fitHint();
  }));

  destroy(): void {
    window.clearInterval(this.clock);
    document.removeEventListener('keydown', this.onKey);
    this.stripSize.disconnect();
    closeSummary();
    window.clearTimeout(this.celebrationTimer);
    window.clearTimeout(this.supplyTimer);
    this.endCelebration?.();
    for (const w of this.windows) w.destroy();
    silence();
    this.stage.dispose();
    soundOff();
    if (this.playback?.timer) window.clearTimeout(this.playback.timer);
  }

  setLobby(lobby: LobbyState): void {
    this.lobby = lobby;
    if (this.view) this.renderPlayers();
  }

  showError(message: string): void {
    this.error = message;
    this.sent = false;
    this.renderSide();
  }

  update(view: GameView, deadline: number, gate: Gate | null = null, noBlitz = false): void {
    this.noBlitz = noBlitz;
    this.view = view;
    this.deadline = deadline;
    this.gate = gate;
    this.error = '';
    // Überblick: Fenster einklappen, damit alle die ganze Karte sehen.
    const overview = !!gate && gate.kind !== 'result';
    for (const w of this.windows) w.overview(overview);

    const key = `${view.phase}:${view.round}`;
    if (key !== this.draftKey) {
      this.draftKey = key;
      this.draft = structuredClone(view.you?.orders ?? {});
      this.dirty = false;
      this.sent = !!view.you?.orders;
      this.selected = null;
      this.pending = [];
      this.cardSelection.clear();
      const announce: Partial<Record<string, NarratorMoment>> = { planning: 'planning', placement: 'placement', reinforce: 'reinforce', move: 'move' };
      this.announce = announce[view.phase] ?? null;
    }
    this.narrateGate();
    this.notePacts();

    void this.ensureMap(view.mapId).then(() => {
      const ended = view.phase === 'resolving' || view.phase === 'review' || view.phase === 'finished';
      if (ended && view.events && this.playback?.key !== String(view.round)) this.startPlayback(view);
      const pb = this.playback;
      if (pb?.idle && (view.events?.length ?? 0) > pb.index) {
        pb.idle = false;
        this.step();
      } else if (pb?.idle && view.phase !== 'resolving') {
        this.finishPlayback();
      }
      if (!ended && this.playback && !this.playback.done) this.skipPlayback();
      this.render();
    });
  }

  // --- Karte ---

  private async ensureMap(mapId: string): Promise<void> {
    if (this.mapId === mapId && this.map) return;
    this.mapId = mapId;
    const container = $('#g-map');
    this.map = await loadMapInto(container, mapId);
    this.svg = container.querySelector('svg');
    if (this.svg) attachZoom(container, this.svg);
    this.adjacency.clear();
    this.names.clear();
    for (const t of this.map.territories) {
      this.adjacency.set(t.id, new Set());
      this.names.set(t.id, t.name);
    }
    for (const l of this.map.links) {
      this.adjacency.get(l.a)?.add(l.b);
      this.adjacency.get(l.b)?.add(l.a);
    }
    this.prepareSvg();
  }

  private prepareSvg(): void {
    const svg = this.svg;
    if (!svg || !this.map) return;
    const defs = document.createElementNS(SVG_NS, 'defs');
    defs.innerHTML = ['attack', 'surge', 'move', 'enemy']
      .map((k) => `<marker id="arrow-${k}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="arrowhead-${k}"/></marker>`)
      .join('');
    svg.prepend(defs);
    const arrows = document.createElementNS(SVG_NS, 'g');
    arrows.setAttribute('id', 'g-arrows');
    const labels = document.createElementNS(SVG_NS, 'g');
    labels.setAttribute('id', 'g-labels');
    svg.append(arrows, labels);

    for (const t of this.map.territories) {
      const shape = svg.querySelector<SVGElement>(`#${CSS.escape(t.svgId)}`);
      if (!shape) continue;
      shape.dataset.territory = t.id;
      shape.addEventListener('click', (e) => this.onTerritory(t.id, e as MouseEvent));
      shape.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!(e as MouseEvent).shiftKey) this.onTerritoryRight(t.id);
      });
      // Umschalt-Rechtsklick über mousedown: Firefox schickt dafür kein contextmenu.
      shape.addEventListener('mousedown', (e) => {
        if (e.button === 2 && e.shiftKey) this.onTerritoryRight(t.id, true);
      });
      const token = document.createElementNS(SVG_NS, 'circle');
      token.setAttribute('cx', String(t.labelPos[0]));
      token.setAttribute('cy', String(t.labelPos[1]));
      token.setAttribute('r', '17');
      token.setAttribute('class', 'army-token');
      token.dataset.token = t.id;
      labels.append(token);
      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', String(t.labelPos[0]));
      text.setAttribute('y', String(t.labelPos[1] + 6));
      text.setAttribute('class', 'army-count');
      text.dataset.territory = t.id;
      labels.append(text);
      const plus = document.createElementNS(SVG_NS, 'text');
      plus.setAttribute('x', String(t.labelPos[0] + 24));
      plus.setAttribute('y', String(t.labelPos[1] - 18));
      plus.setAttribute('class', 'army-plus');
      plus.dataset.plus = t.id;
      labels.append(plus);
    }
  }

  private board(): Board {
    if (this.playback && !this.playback.done) return this.playback.board;
    return this.view.territories;
  }

  private paintMap(): void {
    const svg = this.svg;
    if (!svg || !this.map) return;
    const board = this.board();
    const colors = new Map(this.view.players.map((p) => [p.id, colorById(p.color)?.hex ?? '#888']));
    const planning = this.isPlanning();
    const targets = this.selectableTargets();
    for (const t of this.map.territories) {
      const st = board[t.id];
      const shape = svg.querySelector<SVGElement>(`#${CSS.escape(t.svgId)}`);
      if (!shape || !st) continue;
      // Flächen behalten die Kontinentfarbe, der Besitzer steht auf der Marke
      const color = colors.get(st.owner) ?? '#d9c9a3';
      const token = svg.querySelector<SVGCircleElement>(`circle[data-token="${t.id}"]`);
      if (token) token.style.fill = color;
      shape.classList.toggle('mine', st.owner === this.playerId());
      shape.classList.toggle('selected', planning && this.selected === t.id);
      shape.classList.toggle('target', planning && targets.has(t.id));
      shape.classList.toggle('pact-target', planning && targets.has(t.id) && this.pactActiveWith(st.owner));
      const live = this.view.phase === 'resolving' ? this.view.live : undefined;
      shape.classList.toggle('fighting', !!live && (live.target === t.id || live.from.includes(t.id)));
      const blink = !!this.gate?.territories?.includes(t.id) && this.gate.kind !== 'stage';
      shape.classList.toggle('blink', blink);
      token?.classList.toggle('blink', blink);
      // Hervorgehobene Gebiete nach vorn, damit Nachbarn ihren Rand nicht verdecken
      if (shape.matches('.selected, .target, .fighting, .blink') && shape.nextElementSibling) shape.parentNode?.appendChild(shape);
      const label = svg.querySelector<SVGTextElement>(`text.army-count[data-territory="${t.id}"]`);
      if (label) label.textContent = st.hidden ? '?' : String(st.armies);
      shape.classList.toggle('fog', !!st.hidden);
      token?.classList.toggle('fog', !!st.hidden);
      const plus = svg.querySelector<SVGTextElement>(`text[data-plus="${t.id}"]`);
      const add = planning ? (this.draft.reinforce?.[t.id] ?? 0) : 0;
      if (plus) plus.textContent = add > 0 ? `+${add}` : '';
    }
    this.paintArrows();
  }

  private paintArrows(): void {
    const layer = this.svg?.querySelector('#g-arrows');
    if (!layer || !this.map) return;
    const pos = new Map(this.map.territories.map((t) => [t.id, t.labelPos]));
    const width = this.svg?.viewBox.baseVal.width || 2000;
    const segment = (x1: number, y1: number, x2: number, y2: number, cls: string, cut1: boolean, cut2: boolean, arrow: boolean) => {
      // Pfeil an den Kreisrändern beginnen und enden lassen
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const r = 20;
      const l = document.createElementNS(SVG_NS, 'line');
      l.setAttribute('x1', String(x1 + (cut1 ? (dx / len) * r : 0)));
      l.setAttribute('y1', String(y1 + (cut1 ? (dy / len) * r : 0)));
      l.setAttribute('x2', String(x2 - (cut2 ? (dx / len) * r : 0)));
      l.setAttribute('y2', String(y2 - (cut2 ? (dy / len) * r : 0)));
      l.setAttribute('class', `order-arrow ${cls}`);
      if (arrow) l.setAttribute('marker-end', `url(#arrow-${cls})`);
      return l;
    };
    const line = (a: string, b: string, cls: string, label: string) => {
      const p1 = pos.get(a);
      const p2 = pos.get(b);
      if (!p1 || !p2) return null;
      const g = document.createElementNS(SVG_NS, 'g');
      const t = document.createElementNS(SVG_NS, 'text');
      t.setAttribute('class', `arrow-label ${cls}`);
      t.textContent = label;
      if (Math.abs(p2[0] - p1[0]) > width / 2) {
        // Seeweg über den Kartenrand: in zwei Hälften zeichnen
        const leftward = p2[0] > p1[0];
        const span = leftward ? p1[0] + (width - p2[0]) : width - p1[0] + p2[0];
        const yEdge = p1[1] + ((p2[1] - p1[1]) * (leftward ? p1[0] : width - p1[0])) / span;
        const e1 = leftward ? 0 : width;
        const e2 = leftward ? width : 0;
        g.append(segment(p1[0], p1[1], e1, yEdge, cls, true, false, false), segment(e2, yEdge, p2[0], p2[1], cls, false, true, true));
        t.setAttribute('x', String((p1[0] + e1) / 2));
        t.setAttribute('y', String((p1[1] + yEdge) / 2 - 6));
      } else {
        g.append(segment(p1[0], p1[1], p2[0], p2[1], cls, true, true, true));
        t.setAttribute('x', String((p1[0] + p2[0]) / 2));
        t.setAttribute('y', String((p1[1] + p2[1]) / 2 - 6));
      }
      g.append(t);
      return g;
    };
    const nodes: SVGElement[] = [];
    if (this.isPlanning()) {
      for (const a of this.draft.attacks ?? []) nodes.push(line(a.from, a.to, 'attack', String(a.armies))!);
      for (const s of this.draft.surges ?? []) nodes.push(line(s.from, s.to, 'surge', String(s.armies))!);
      const m = this.draft.move;
      if (m) nodes.push(line(m.from, m.to, 'move', String(m.armies))!);
    } else if (this.playback && !this.playback.done) {
      const march = this.view.events?.find((e) => e.kind === 'march');
      const marched = this.view.events?.indexOf(march!) ?? -1;
      if (march && (this.playback.index > marched || this.gate?.kind === 'attacks')) {
        for (const a of march.attacks ?? []) nodes.push(line(a.from, a.to, 'enemy', String(a.armies))!);
      }
    }
    layer.replaceChildren(...nodes.filter(Boolean));
  }

  // --- Planung ---

  private isPlanning(): boolean {
    const p = this.view.phase;
    return (p === 'planning' || p === 'placement' || p === 'reinforce' || p === 'move') && !this.gate && !!this.view.you && !this.me()?.eliminated;
  }

  /** Setzen die Befehle gerade nur Armeen (Aufstellung oder Verstärkung)? */
  private isPlacing(): boolean {
    return this.view.phase === 'placement' || this.view.phase === 'reinforce';
  }

  private me(): PublicPlayer | undefined {
    return this.view.players.find((p) => p.id === this.playerId());
  }

  private owner(id: string): string | undefined {
    return this.view.territories[id]?.owner;
  }

  /** Eigener Spieler oder im selben Team. */
  private allied(owner: string | undefined): boolean {
    const me = this.playerId();
    if (!owner) return false;
    if (owner === me) return true;
    if (!this.view.variant?.teams) return false;
    const mine = this.me()?.team;
    return !!mine && this.player(owner)?.team === mine;
  }

  private tradeValue(): number {
    const cards = new Map((this.view.you?.cards ?? []).map((c) => [c.id, c]));
    let sum = 0;
    for (const set of this.draft.trades ?? []) {
      sum += this.setTotal(set.map((id) => cards.get(id)));
    }
    return sum;
  }

  /** Armeen eines Satzes samt Gebietsbonus für jede Karte mit einem eigenen Gebiet, wie auf dem Server; 0 wenn ungültig. */
  private setTotal(cards: (Card | undefined)[]): number {
    const value = this.setValue(cards.map((c) => c?.symbol));
    const own = cards.filter((c) => c?.territory && this.owner(c.territory) === this.playerId()).length;
    return value > 0 ? value + own * this.view.rules.territoryBonus : 0;
  }

  /** Wert eines Satzes wie auf dem Server: drei gleiche Einheiten oder je eine; Joker stehen für jede. */
  private setValue(symbols: (string | undefined)[]): number {
    const r = this.view.rules;
    if (symbols.length !== 3 || symbols.some((s) => !s)) return 0;
    const n = (s: string) => symbols.filter((x) => x === s).length;
    const jokers = n('joker');
    let best = 0;
    for (const [unit, value] of [['soldat', r.setSoldiers], ['reiter', r.setRiders], ['kanone', r.setCannons]] as const) {
      if (n(unit) + jokers === 3) best = Math.max(best, value);
    }
    const units = ['soldat', 'reiter', 'kanone'];
    if (units.every((u) => n(u) <= 1) && units.filter((u) => n(u) === 1).length + jokers === 3) best = Math.max(best, r.setMixed);
    return best;
  }

  /** Bester Satz samt Gebietsbonus aus den noch nicht eingetauschten Karten, für den Hinweis im Fensterkopf. */
  private bestSetValue(cards: Card[]): number {
    let best = 0;
    for (let i = 0; i < cards.length; i++)
      for (let j = i + 1; j < cards.length; j++)
        for (let k = j + 1; k < cards.length; k++) best = Math.max(best, this.setTotal([cards[i], cards[j], cards[k]]));
    return best;
  }

  private budget(): number {
    return (this.view.you?.budget ?? 0) + this.tradeValue();
  }

  /** Höchstens so viele Armeen pro Gebiet in der Verstärkung (0 = ohne Grenze), wie auf dem Server. */
  private reinforceCap(): number {
    const cap = this.view.rules.reinforceCap ?? 0;
    if (this.view.phase !== 'reinforce' || cap <= 0) return 0;
    const me = this.playerId();
    const own = Object.values(this.view.territories).filter((t) => t.owner === me).length;
    return own > 0 ? Math.max(cap, Math.ceil(this.budget() / own)) : 0;
  }

  private placed(): number {
    return Object.values(this.draft.reinforce ?? {}).reduce((a, b) => a + b, 0);
  }

  /** Armeen, die aus einem Gebiet noch abgezogen werden können (eine bleibt). */
  private free(id: string): number {
    return Math.max(0, this.rawFree(id));
  }

  private rawFree(id: string): number {
    const st = this.view.territories[id];
    if (!st) return 0;
    let n = st.armies + (this.draft.reinforce?.[id] ?? 0) - 1;
    for (const a of this.draft.attacks ?? []) if (a.from === id) n -= a.armies;
    if (this.draft.move?.from === id) n -= this.draft.move.armies;
    return n;
  }

  private connectedOwn(from: string, to: string): boolean {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === to) return true;
      for (const next of this.adjacency.get(cur) ?? []) {
        if (!seen.has(next) && this.allied(this.owner(next))) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  }

  private attackedTargets(): Set<string> {
    return new Set((this.draft.attacks ?? []).map((a) => a.to));
  }

  /** Bedeutung des gewählten Gebiets: in der Bewegungsphase Verschieben, sonst Angriff aus einem eigenen oder Vorstoß aus einem angegriffenen Gebiet. */
  private pick(): Pick {
    if (this.view.phase === 'move') return 'move';
    return this.selected && this.owner(this.selected) !== this.playerId() && this.attackedTargets().has(this.selected) ? 'surge' : 'attack';
  }

  /** Armeen, die nach einer Eroberung für einen Vorstoß aus diesem Gebiet bereitstehen (eine bleibt). */
  private surgeMax(from: string): number {
    return (this.draft.attacks ?? []).filter((a) => a.to === from).reduce((s, a) => s + a.armies, 0) - 1;
  }

  private selectableTargets(): Set<string> {
    const set = new Set<string>();
    const from = this.selected;
    if (!from) return set;
    const me = this.playerId();
    const pick = this.pick();
    if (pick === 'attack') {
      for (const n of this.adjacency.get(from) ?? []) if (!this.allied(this.owner(n))) set.add(n);
    } else if (pick === 'surge') {
      for (const n of this.adjacency.get(from) ?? []) if (n !== from && (this.owner(n) === me || !this.allied(this.owner(n)))) set.add(n);
    } else {
      for (const t of Object.keys(this.view.territories)) if (t !== from && this.allied(this.owner(t)) && this.connectedOwn(from, t)) set.add(t);
    }
    return set;
  }

  private changed(): void {
    this.dirty = true;
    this.sent = false;
    this.error = '';
    this.render();
  }

  private onTerritory(id: string, e: MouseEvent): void {
    if (!this.isPlanning()) return;
    const me = this.playerId();
    if (this.isPlacing()) {
      if (this.owner(id) !== me) return;
      const cap = this.reinforceCap();
      const here = this.draft.reinforce?.[id] ?? 0;
      const room = Math.min(this.budget() - this.placed(), cap > 0 ? cap - here : Infinity);
      // Umschalt: alle übrigen Armeen, Strg (Mac: Cmd): fünf.
      const n = Math.min(e.shiftKey ? room : e.ctrlKey || e.metaKey ? 5 : 1, room);
      if (n <= 0) {
        if (cap > 0 && here >= cap) {
          this.error = t('Auf ein Gebiet passen in der Verstärkung höchstens {n} Armeen.', { n: cap });
          this.renderSide();
        }
        return;
      }
      this.draft.reinforce = { ...this.draft.reinforce, [id]: (this.draft.reinforce?.[id] ?? 0) + n };
      this.changed();
      return;
    }
    // Kontextsensitiv: erst das Ausgangsgebiet, dann das Ziel, dann die Armeen.
    // Ein erneuter Klick auf ein angegriffenes Gebiet plant von dort einen Vorstoß.
    this.error = '';
    if (this.selected) {
      if (id === this.selected) {
        this.selected = null;
        this.pending = [];
        this.render();
        return;
      }
      if (this.selectableTargets().has(id)) {
        this.askAmount(this.selected, id, e.shiftKey);
        return;
      }
    }
    this.pending = [];
    const own = this.owner(id) === me;
    if (this.view.phase !== 'move' && !own && this.attackedTargets().has(id)) {
      // Die geplanten Angriffe auf dieses Ziel lassen sich hier ändern, 0 bricht sie ab.
      this.pending = (this.draft.attacks ?? []).filter((a) => a.to === id).map((a) => ({ kind: 'attack' as const, from: a.from, to: id, max: this.free(a.from) + a.armies, current: a.armies }));
      if (this.surgeMax(id) < 1) {
        this.selected = null;
        this.error = t('Für einen Vorstoß aus {place} muss der Angriff mindestens 2 Armeen haben, eine bleibt nach der Eroberung stehen.', { place: this.tName(id) });
      } else if ((this.draft.surges ?? []).length >= this.view.rules.maxSurges && !(this.draft.surges ?? []).some((s) => s.from === id)) {
        this.selected = null;
        this.error = t('Höchstens {n} Vorstöße pro Runde.', { n: this.view.rules.maxSurges });
      } else {
        this.selected = id;
      }
    } else if (own && this.free(id) + (this.view.phase === 'move' && this.draft.move?.from === id ? this.draft.move.armies : 0) > 0) {
      this.selected = id;
    } else {
      this.selected = null;
    }
    this.render();
  }

  /** Öffnet die Armeenwahl für den Befehl vom gewählten Gebiet zum Ziel; all = gleich mit allen Armeen. */
  private askAmount(from: string, to: string, all = false): void {
    const kind = this.pick();
    let max: number;
    let current: number | undefined;
    if (kind === 'surge') {
      max = this.surgeMax(from);
      current = (this.draft.surges ?? []).find((s) => s.from === from && s.to === to)?.armies;
    } else if (kind === 'move') {
      max = this.free(from) + (this.draft.move?.from === from ? this.draft.move.armies : 0);
      current = this.draft.move?.from === from && this.draft.move.to === to ? this.draft.move.armies : undefined;
    } else {
      current = (this.draft.attacks ?? []).find((a) => a.from === from && a.to === to)?.armies;
      max = this.free(from) + (current ?? 0);
    }
    if (max <= 0) return;
    this.pending = [{ kind, from, to, max, current }];
    this.selected = null;
    if (all) {
      this.confirmAmount(this.pending[0]!, max);
      return;
    }
    this.render();
  }

  private onTerritoryRight(id: string, all = false): void {
    if (!this.isPlanning()) return;
    if (!this.isPlacing()) {
      if (this.selected || this.pending.length) {
        this.selected = null;
        this.pending = [];
        this.render();
      }
      return;
    }
    const n = this.draft.reinforce?.[id] ?? 0;
    if (n <= 0) return;
    const before = this.draft.reinforce;
    const next = { ...before };
    // Umschalt-Rechtsklick nimmt so viele zurück, wie noch frei sind.
    const take = all ? Math.max(1, Math.min(n, this.rawFree(id))) : 1;
    if (n <= take) delete next[id];
    else next[id] = n - take;
    this.draft.reinforce = next;
    // Angriffe dürfen nicht mehr Armeen binden, als im Gebiet stehen.
    if (this.rawFree(id) < 0) {
      this.draft.reinforce = before;
      this.error = t('Diese Armee ist schon für einen Angriff oder das Verschieben eingeplant.');
      this.render();
      return;
    }
    this.changed();
  }

  private confirmAmount(p: PendingAmount, amount: number): void {
    const n = Math.max(p.current ? 0 : 1, Math.min(p.max, Math.floor(amount) || 0));
    if (n === 0) {
      // 0 Armeen: den geplanten Befehl abbrechen.
      this.pending = [];
      this.selected = null;
      if (p.kind === 'attack') {
        const a = (this.draft.attacks ?? []).find((x) => x.from === p.from && x.to === p.to);
        if (a) this.removeAttack(a);
        else this.render();
      } else {
        if (p.kind === 'surge') this.draft.surges = (this.draft.surges ?? []).filter((s) => !(s.from === p.from && s.to === p.to));
        else this.draft.move = null;
        this.changed();
      }
      return;
    }
    if (p.kind === 'attack') {
      const rest = (this.draft.attacks ?? []).filter((a) => !(a.from === p.from && a.to === p.to));
      this.draft.attacks = [...rest, { from: p.from, to: p.to, armies: n }];
      // Weniger Angreifer: Vorstöße aus dem Ziel auf das noch Mögliche kürzen.
      const room = this.surgeMax(p.to);
      this.draft.surges = (this.draft.surges ?? []).flatMap((s) => (s.from !== p.to ? [s] : room < 1 ? [] : [{ ...s, armies: Math.min(s.armies, room) }]));
    } else if (p.kind === 'surge') {
      const rest = (this.draft.surges ?? []).filter((s) => !(s.from === p.from && s.to === p.to));
      if (rest.length >= this.view.rules.maxSurges) {
        this.error = t('Höchstens {n} Vorstöße pro Runde.', { n: this.view.rules.maxSurges });
        this.pending = [];
        this.render();
        return;
      }
      this.draft.surges = [...rest, { from: p.from, to: p.to, armies: n }];
    } else {
      this.draft.move = { from: p.from, to: p.to, armies: n };
    }
    this.pending = [];
    // Ändert sich ein Angriff, passt die Vorstoß-Auswahl aus dem Ziel womöglich nicht mehr.
    if (p.kind === 'attack' && this.selected === p.to) this.selected = null;
    this.changed();
  }

  private removeAttack(a: Attack): void {
    this.draft.attacks = (this.draft.attacks ?? []).filter((x) => x !== a);
    // Vorstöße aus einem nicht mehr angegriffenen Gebiet entfallen.
    const targets = this.attackedTargets();
    this.draft.surges = (this.draft.surges ?? []).filter((s) => targets.has(s.from));
    this.changed();
  }

  private submit(): void {
    this.conn.send({ t: 'orders', orders: this.draft });
    this.dirty = false;
    this.sent = true;
    this.render();
  }

  // --- Rückblick ---

  private startPlayback(view: GameView): void {
    if (this.playback?.timer) window.clearTimeout(this.playback.timer);
    this.playback = {
      key: String(view.round),
      board: structuredClone(view.before ?? view.territories),
      index: 0,
      timer: undefined,
      stage: 0,
      log: [],
      done: false,
      live: view.phase === 'resolving',
      idle: false,
    };
    this.step();
  }

  private skipPlayback(): void {
    const pb = this.playback;
    if (!pb) return;
    if (pb.timer) window.clearTimeout(pb.timer);
    const events = this.view.events ?? [];
    while (pb.index < events.length) {
      const ev = events[pb.index++]!;
      this.apply(ev);
      pb.log.push(this.describe(ev));
    }
    this.finishPlayback();
  }

  private finishPlayback(): void {
    const pb = this.playback;
    if (!pb) return;
    pb.done = true;
    pb.idle = false;
    if (!this.view.live) this.hideBattle();
    if (this.view.phase === 'finished' && this.view.winner) this.narrate(this.conquered() ? 'victory' : 'decided', { name: this.winnerNames(), map: this.conquestName(), mapId: this.mapId });
    this.render();
  }

  private apply(ev: GameEvent): void {
    const pb = this.playback!;
    for (const c of ev.changes ?? []) pb.board[c.territory] = { owner: c.owner, armies: c.armies, hidden: c.hidden };
  }

  private step(): void {
    const pb = this.playback;
    if (!pb) return;
    const events = this.view.events ?? [];
    if (pb.index >= events.length) {
      if (this.view.phase === 'resolving') {
        pb.idle = true;
        return;
      }
      this.finishPlayback();
      return;
    }
    const ev = events[pb.index]!;
    const heldBefore = this.continentsHeld(pb.board);
    let wait = 600;
    switch (ev.kind) {
      case 'reinforce':
        this.narrate('reinforce');
        wait = pb.live ? 500 : 1200;
        break;
      case 'march':
        wait = pb.live ? 500 : 1400;
        break;
      case 'clash':
      case 'battle':
      case 'spoils':
        if (ev.stage && ev.stage !== pb.stage) {
          pb.stage = ev.stage;
          if (ev.stage !== this.liveStage) this.narrate(`stage${ev.stage}` as NarratorMoment);
        }
        if (pb.live || (ev.kind === 'spoils' && !ev.opponent)) {
          wait = pb.live ? 300 : 700;
          break;
        }
        this.animateBattle(ev, () => {
          // Rückblick: Fenster zu, dann erst "… ist gefallen".
          $('#g-battle').hidden = true;
          this.apply(ev);
          this.announceContinents(heldBefore, pb.board);
          pb.log.push(this.describe(ev));
          pb.index++;
          this.render();
          pb.timer = window.setTimeout(() => this.step(), 500);
        });
        this.render();
        return;
      case 'move':
        if (pb.stage !== MOVE_STAGE) {
          pb.stage = MOVE_STAGE;
          this.narrate('move');
        }
        wait = 700;
        break;
      case 'card':
        wait = 0;
        break;
      case 'eliminated':
        this.narrateAfterBattle('eliminated', { name: this.playerName(ev.player) });
        wait = 1600;
        break;
      case 'breach':
        this.narrate('breach', { name: this.playerName(ev.player), victim: this.playerName(ev.opponent) });
        wait = pb.live ? 1200 : 2000;
        break;
      case 'victory':
        wait = 0;
        break;
    }
    this.apply(ev);
    this.announceContinents(heldBefore, pb.board);
    pb.log.push(this.describe(ev));
    pb.index++;
    this.render();
    pb.timer = window.setTimeout(() => this.step(), wait);
  }

  private continentsHeld(board: Board): Map<string, string> {
    const held = new Map<string, string>();
    if (!this.map) return held;
    for (const c of this.map.continents) {
      const ts = this.map.territories.filter((t) => t.continent === c.id);
      const owner = board[ts[0]!.id]?.owner;
      if (owner && ts.every((t) => board[t.id]?.owner === owner)) held.set(c.id, owner);
    }
    return held;
  }

  private announceContinents(before: Map<string, string>, board: Board): void {
    for (const [continent, owner] of this.continentsHeld(board)) {
      if (before.get(continent) !== owner) {
        const continentName = this.map?.continents.find((c) => c.id === continent)?.name ?? continent;
        this.narrateAfterBattle('continent', { name: this.playerName(owner), continent, continentName });
      }
    }
  }

  /** Ansagen wie "Europa ist gefallen" warten, bis das Schlachtfenster zu ist. */
  private narrateAfterBattle(moment: NarratorMoment, vars: Record<string, string> = {}): void {
    if (this.battleOpen()) this.afterBattle.push(() => this.narrate(moment, vars));
    else this.narrate(moment, vars);
  }

  /** Ist der gezeigte Kampf vorbei, so dass das Fenster zugehen wird? */
  private battleOver(): boolean {
    const live = this.view.phase === 'resolving' ? this.view.live : undefined;
    if (live) return this.gate?.kind === 'battle' || this.gate?.kind === 'stage';
    return !this.playback || this.playback.live || this.playback.done;
  }

  private battleOpen(): boolean {
    const box = document.getElementById('g-battle');
    return !!box && !box.hidden;
  }

  /** Schlachtfenster ist zu: aufgeschobene Ansagen jetzt sprechen. */
  private flushAfterBattle(): void {
    if (this.battleOpen()) return;
    const runs = this.afterBattle;
    this.afterBattle = [];
    for (const fn of runs) fn();
  }

  private animateBattle(ev: GameEvent, done: () => void): void {
    $('#g-battle').hidden = false;
    const box = $('#g-battle-ui');
    const rolls = ev.rolls ?? [];
    let a = ev.armies ?? 0;
    let d = ev.defenders ?? 0;
    const attacker = this.player(ev.player);
    const defender = this.player(ev.opponent);
    const joint = (ev.joint ?? []).map((j) => ({ ...j }));
    // Armeen je Front (Startgebiet), wenn der Server sie mitschickt.
    const parts = ev.parts ? [...ev.parts] : joint.every((j) => j.parts) && joint.length ? joint.flatMap((j) => j.parts!) : undefined;
    const title = this.battleTitle(ev.kind, ev.surge, ev.from ?? [], ev.target, joint.length > 0);
    const side = (p: PublicPlayer | undefined, n: number, dice: number[], loss: number, colors: number[] = [], label?: string) =>
      h(
        'div',
        { class: 'battle-side', style: `--player: ${colorById(p?.color ?? '')?.hex ?? '#888'}` },
        h('div', { class: 'battle-name' }, label ?? p?.name ?? t('Neutral'), h('b', {}, ` ${n}`)),
        this.stage.ok ? '' : figures(n, colorById(p?.color ?? '')?.hex ?? '#888'),
        h('div', { class: 'dice' }, ...dice.map((v, i) => die3d(v, colors[i], 'landing', this.view?.rules.diceFaces, i))),
        loss > 0 ? h('div', { class: 'loss' }, `−${loss}`) : '',
      );
    const draw = (roll?: (typeof rolls)[number]) => {
      box.replaceChildren(
        h('div', { class: 'battle-title' }, title),
        h('div', { class: 'battle-sides' }, side(attacker, a, roll?.a ?? [], roll?.aLoss ?? 0, roll?.ac, this.jointLabel(joint)), h('div', { class: 'battle-vs' }, t('gegen')), side(defender, d, roll?.d ?? [], roll?.dLoss ?? 0, roll?.dc)),
      );
    };
    const hex = (p?: PublicPlayer) => colorById(p?.color ?? '')?.hex ?? '#888';
    this.stage.start(`event-${this.playback!.index}-${ev.target}`, this.stageForces(ev.kind, ev.player, ev.from ?? [], a, joint, ev.parts), { hex: hex(defender), n: d, label: defender?.name ?? t('Neutral') });
    draw();
    // Mehrere Fronten schießen nacheinander und brauchen dafür mehr Zeit.
    const shooters = Math.max(1, joint.length ? joint.reduce((n, j) => n + j.from.length, 0) : (ev.from ?? []).length);
    const perRoll = Math.max(250 + 260 * (shooters - 1), Math.min(900 + 520 * (shooters - 1), 6000 / Math.max(1, rolls.length)));
    let i = 0;
    const tick = () => {
      if (i >= rolls.length) {
        const winner = this.player(ev.winner);
        this.stage.finish(ev.spoils || (ev.winner && ev.winner === ev.player) ? 'a' : ev.winner && ev.winner === ev.opponent ? 'd' : null);
        const result = ev.spoils ? t('{place} ist gefallen. Die Sieger kämpfen um die Beute.', { place: this.tName(ev.target) }) : winner ? t('{name} siegt.', { name: winner.name }) : t('Beide Heere sind aufgerieben.');
        box.append(h('div', { class: 'battle-result' }, result));
        this.playback!.timer = window.setTimeout(done, 700);
        return;
      }
      const roll = rolls[i++]!;
      a = Math.max(0, a - roll.aLoss);
      d = Math.max(0, d - roll.dLoss);
      roll.al?.forEach((loss, k) => {
        if (joint[k]) joint[k].armies = Math.max(0, joint[k].armies - loss);
      });
      roll.fl?.forEach((loss, k) => {
        if (parts && k < parts.length) parts[k] = Math.max(0, parts[k]! - loss);
      });
      this.stage.roll(roll, { forces: joint.length ? joint.map((j) => j.armies) : [a], parts: parts && [...parts], d }, perRoll < 500);
      draw(roll);
      this.playback!.timer = window.setTimeout(tick, perRoll);
    };
    this.playback!.timer = window.setTimeout(tick, 400);
  }

  private describe(ev: GameEvent): HTMLElement {
    const name = (id?: string) => {
      const p = this.player(id);
      return h('b', { style: `color: ${colorById(p?.color ?? '')?.hex ?? 'inherit'}` }, p?.name ?? '—');
    };
    switch (ev.kind) {
      case 'reinforce':
        return h('li', {}, t('Verstärkungen eingesetzt.'));
      case 'march':
        return h('li', {}, t('{n} Angriffe rücken aus.', { n: ev.attacks?.length ?? 0 }));
      case 'clash':
        return h('li', {}, ...(ev.winner ? tNodes('Grenzgefecht {a} gegen {b}: {w} gewinnt.', { a: name(ev.player), b: name(ev.opponent), w: name(ev.winner) }) : tNodes('Grenzgefecht {a} gegen {b}: beide aufgerieben.', { a: name(ev.player), b: name(ev.opponent) })));
      case 'spoils':
        return ev.opponent
          ? h('li', {}, ...(ev.winner ? tNodes('Kriegsbeute um {place}: {a} gegen {b}, {w} gewinnt.', { place: this.tName(ev.target), a: name(ev.player), b: name(ev.opponent), w: name(ev.winner) }) : tNodes('Kriegsbeute um {place}: {a} gegen {b}, beide aufgerieben.', { place: this.tName(ev.target), a: name(ev.player), b: name(ev.opponent) })))
          : h('li', {}, ...tNodes('{a} nimmt {place}.', { a: name(ev.player), place: this.tName(ev.target) }));
      case 'battle':
        if (ev.joint?.length) {
          const who = ev.joint.flatMap((j, i) => [i > 0 ? ', ' : '', name(j.player), ` (${j.armies})`]);
          return h('li', {}, ...tNodes('Masseninvasion von {who} auf {place} ({d}), {result}', { who: h('span', {}, ...who), place: this.tName(ev.target), d: ev.defenders ?? 0, result: ev.spoils ? t('gefallen.') : ev.winner === ev.opponent ? t('abgewehrt.') : t('erobert.') }));
        }
        return h('li', {}, ...tNodes('{stage}: {a} ({n}) auf {place} ({d}), {result}', { stage: this.attackName(ev.kind, ev.surge, ev.from ?? [], false), a: name(ev.player), n: ev.armies ?? 0, place: this.tName(ev.target), d: ev.defenders ?? 0, result: ev.retreat ? t('Rückzug.') : ev.winner === ev.player ? t('erobert.') : t('abgewehrt.') }));
      case 'move':
        return h('li', {}, ...tNodes(ev.retreat ? '{a} zieht {n} nach {place} zurück.' : '{a} zieht {n} nach {place}.', { a: name(ev.player), n: ev.armies ?? 0, place: this.tName(ev.target) }));
      case 'card':
        return h('li', {}, ...tNodes('{a} zieht eine Nachschubkarte.', { a: name(ev.player) }));
      case 'eliminated':
        return h('li', { class: 'big' }, ...tNodes('{a} scheidet aus.', { a: name(ev.player) }));
      case 'breach':
        return h('li', { class: 'big breach' }, ...tNodes('Verrat! {a} bricht den Pakt mit {b} und greift {place} an.', { a: name(ev.player), b: name(ev.opponent), place: this.tName(ev.target) }));
      case 'victory':
        return h('li', { class: 'big' }, ...tNodes('{a} gewinnt die Partie!', { a: name(ev.player) }));
    }
  }

  private battleTitle(kind: string, surge: boolean | undefined, from: string[], target: string | undefined, joint: boolean): string {
    if (kind === 'clash') return t('Grenzgefecht zwischen {a} und {b}', { a: this.tName(target), b: this.tName(from[0]) });
    if (kind === 'spoils') return t('Kriegsbeute: Kampf um {place}', { place: this.tName(target) });
    const prefix = this.attackName(kind, surge, from, joint);
    return `${prefix}: ${from.map((f) => this.tName(f)).join(' + ')} → ${this.tName(target)}`;
  }

  /** Angriffsart wie im Vorbild: Normaler Angriff, Grenzgefecht, Masseninvasion, Kriegsbeute, Vorstoß. */
  private attackName(kind: string, surge: boolean | undefined, from: string[], joint: boolean): string {
    if (kind === 'clash') return STAGE_NAMES[1] ?? t('Grenzgefecht');
    if (kind === 'spoils') return STAGE_NAMES[2] ?? t('Kriegsbeute');
    if (surge) return STAGE_NAMES[5] ?? t('Vorstoß');
    if (joint || from.length > 1) return STAGE_NAMES[3] ?? t('Masseninvasion');
    return STAGE_NAMES[4] ?? t('Angriff');
  }

  /** Namen aller Angreifer eines gemeinsamen Angriffs mit ihren Armeen. */
  private jointLabel(joint: { player: string; armies: number }[]): string | undefined {
    if (joint.length === 0) return undefined;
    return joint.map((j) => `${this.playerName(j.player)} ${j.armies}`).join(' + ') + ' =';
  }

  /** Angreifer für die 3D-Ansicht: jeder Feldherr mit seinen Fronten (Startgebieten). */
  private stageForces(kind: string, attacker: string | undefined, from: string[], armies: number, joint?: { player: string; from: string[]; armies: number; parts?: number[] }[], parts?: number[]): Force[] {
    const hex = (id?: string) => colorById(this.player(id)?.color ?? '')?.hex ?? '#888';
    if (joint?.length) return joint.map((j) => ({ hex: hex(j.player), n: j.armies, label: this.playerName(j.player), sources: Math.max(1, j.from.length), parts: j.parts }));
    return [{ hex: hex(attacker), n: armies, label: this.player(attacker)?.name ?? t('Neutral'), sources: kind === 'battle' ? Math.max(1, from.length) : 1, parts: kind === 'battle' ? parts : undefined }];
  }

  private hideBattle(): void {
    const box = document.getElementById('g-battle');
    if (box) box.hidden = true;
    this.stopSpin();
    this.stage.hide();
    this.flushAfterBattle();
  }

  // --- Übergänge: Blinken, Ansagen, Bestätigen ---

  /** Muss ich gerade das offene Tor bestätigen? */
  private myConfirm(): boolean {
    const me = this.playerId();
    return !!this.gate?.players?.some((p) => p.id === me && !p.ready);
  }

  private confirmButton(label: string): HTMLElement {
    return h('button', { class: 'primary confirm-button', onclick: () => this.conn.send({ t: 'confirm' }) }, label);
  }

  /** Wer am Tor noch bestätigen muss, als Namen. */
  private gateWaitingFor(): string {
    return (this.gate?.players ?? []).filter((p) => !p.ready).map((p) => this.playerName(p.id)).join(', ');
  }

  /** Sagt Phasen und Kämpfe an, jede Ansage einmal und erst, wenn sie dran ist. */
  private narrateGate(): void {
    const gate = this.gate;
    if (this.battleOpen() && this.battleOver()) {
      // Das Schlachtfenster geht gleich zu: erst aufgeschobene Ansagen, dann die neue.
      $('#g-battle').hidden = true;
      this.flushAfterBattle();
    }
    if (!gate) {
      this.gateKey = '';
      if (this.announce) {
        this.narrate(this.announce);
        this.announce = null;
      }
      return;
    }
    const live = this.view.live;
    const key = `${this.view.round}:${gate.kind}:${gate.stage ?? 0}:${(gate.territories ?? []).join('+')}:${live?.attacker ?? ''}`;
    if (key === this.gateKey) return;
    this.gateKey = key;
    if (gate.kind === 'stage' && gate.stage) {
      this.liveStage = gate.stage;
      if (this.playback) this.playback.stage = gate.stage;
      this.narrate(`stage${gate.stage}` as NarratorMoment);
    } else if (gate.kind === 'battle' && live) {
      this.liveStage = live.stage;
      if (this.playback) this.playback.stage = live.stage;
      this.narrate(this.battleMoment(live));
    }
  }

  /** Ansage der Angriffsart vor einem Kampf. */
  private battleMoment(live: LiveBattle): NarratorMoment {
    if (live.kind === 'clash') return 'battleClash';
    if (live.kind === 'spoils') return 'battleSpoils';
    if (live.surge) return 'battleSurge';
    // Masseninvasion: mehrere Feldherren oder mehrere eigene Gebiete gegen ein Ziel.
    if (live.joint?.length || live.from.length > 1) return 'battleJoint';
    return 'battleAttack';
  }

  /** Schmale Leiste oben über der Karte für Überblicke: Verstärkung, Angriffe, Kampfstufe, Kampfansage. */
  private renderGate(): void {
    const box = document.getElementById('g-gate');
    if (!box) return;
    const gate = this.gate;
    if (!gate || gate.kind === 'result') {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    if (gate.kind === 'stage') {
      const titles: Record<number, string> = { 1: t('Grenzgefechte'), 2: t('Kriegsbeute'), 3: t('Masseninvasionen'), 4: t('Normale Angriffe'), 5: t('Vorstöße'), 6: t('Schlussgefechte') };
      box.title = t('Gleich beginnt der erste Kampf.');
      box.replaceChildren(h('h2', {}, titles[gate.stage ?? 4] ?? ''));
      return;
    }
    const players = gate.players ?? [];
    const list = h(
      'ul',
      { class: 'gate-players' },
      ...players.map((p) => {
        const pp = this.player(p.id);
        return h('li', { style: `--player: ${colorById(pp?.color ?? '')?.hex ?? '#888'}` }, h('span', { class: 'gate-name' }, pp?.name ?? ''), h('span', { class: p.ready ? 'ready-chip yes' : 'ready-chip' }, p.ready ? t('✓ bereit') : t('schaut …')));
      }),
    );
    const controls = (label: string, idle: string) =>
      h('div', { class: 'row gate-controls' }, this.myConfirm() ? this.confirmButton(label) : h('span', { class: 'hint' }, this.view.you && players.some((p) => p.id === this.playerId()) ? t('Warte auf die anderen …') : idle), h('span', { class: 'hint gate-countdown' }));
    if (gate.kind === 'battle') {
      const live = this.view.live;
      if (!live) {
        box.hidden = true;
        return;
      }
      const ready = (id: string | undefined) => players.find((p) => p.id === id)?.ready;
      const side = (id: string | undefined, n: number, label?: string) => {
        const pp = this.player(id);
        const r = ready(id);
        return h('span', { class: 'gate-side', style: `--player: ${colorById(pp?.color ?? '')?.hex ?? '#888'}` }, label ?? pp?.name ?? t('Neutral'), h('b', {}, ` ${n}`), r === undefined ? '' : h('span', { class: r ? 'gate-tick yes' : 'gate-tick' }, r ? ' ✓' : ' …'));
      };
      // Kurz halten: die Gebiete blinken auf der Karte, ihre Namen stehen im Tooltip.
      const kind = this.attackName(live.kind, live.surge, live.from, !!live.joint?.length);
      box.title = `${this.battleTitle(live.kind, live.surge, live.from, live.target, !!live.joint?.length)}\n${players.length ? t('Die Kampfansicht öffnet sich, wenn beide Seiten bereit sind.') : t('Gleich beginnt der Kampf.')}`;
      box.replaceChildren(
        h('h2', {}, kind),
        h('span', { class: 'gate-versus' }, side(live.attacker, live.armies, this.jointLabel(live.joint ?? [])), h('span', { class: 'hint' }, ` ${t('gegen')} `), side(live.defender, live.defenders)),
        controls(t('Zum Kampf! (Leertaste)'), t('Die Kontrahenten machen sich bereit …')),
      );
      this.renderClock();
      return;
    }
    if (gate.kind === 'attacks') {
      const count = this.view.events?.find((e) => e.kind === 'march')?.attacks?.length ?? 0;
      box.title = count ? t('{n} Angriffe sind auf der Karte eingezeichnet. Die Kämpfe beginnen, wenn alle bestätigt haben.', { n: count }) : t('Alle geplanten Angriffe sind auf der Karte eingezeichnet. Die Kämpfe beginnen, wenn alle bestätigt haben.');
      const breaches = (this.view.events ?? []).filter((e) => e.kind === 'breach');
      box.replaceChildren(
        h('h2', {}, t('Die Angriffe stehen fest')),
        ...breaches.map((e) => h('span', { class: 'gate-breach', title: t('Verrat! {a} bricht den Pakt mit {b} und greift {place} an.', { a: this.playerName(e.player), b: this.playerName(e.opponent), place: this.tName(e.target) }) }, breakIcon(), t('{a} bricht den Pakt mit {b}', { a: this.playerName(e.player), b: this.playerName(e.opponent) }))),
        list,
        controls(t('Weiter (Leertaste)'), t('Die Feldherren sehen sich die Lage an …')),
      );
      this.renderClock();
      return;
    }
    const title = this.view.phase === 'planning' ? t('Die Verstärkungen stehen') : this.view.round > 1 ? t('Die Truppen sind verschoben') : t('Die Heere stehen');
    box.title = t('Alle neuen Armeen blinken auf der Karte. Es geht weiter, wenn alle bestätigt haben.');
    box.replaceChildren(
      h('h2', {}, title),
      list,
      controls(t('Weiter (Leertaste)'), t('Die Feldherren sehen sich die Lage an …')),
    );
    this.renderClock();
  }

  /** Die Leiste sitzt oben oder unten, je nachdem wo sie weniger blinkende Gebiete verdeckt. */
  private placeGate(): void {
    const box = document.getElementById('g-gate');
    if (!box || box.hidden) return;
    // Blinkende Armeen zählen viel, alle anderen wenig: die Leiste soll möglichst nichts verdecken.
    const tokens = [...document.querySelectorAll('#g-map .army-token')].map((el) => ({ r: el.getBoundingClientRect(), w: el.classList.contains('blink') ? 100 : 1 })).filter((x) => x.r.width > 0);
    const covered = () => {
      const bar = box.getBoundingClientRect();
      return tokens.filter(({ r }) => r.left < bar.right && r.right > bar.left && r.top < bar.bottom + 8 && r.bottom > bar.top - 8).reduce((a, x) => a + x.w, 0);
    };
    box.classList.remove('bottom');
    const top = covered();
    if (top === 0) return;
    box.classList.add('bottom');
    if (covered() >= top) box.classList.remove('bottom');
  }

  // --- Live-Kampf mit Würfeln-Knopf ---

  /** Muss ich gerade würfeln? */
  private myDiceTurn(): boolean {
    const live = this.view?.live;
    if (!live?.waiting || live.blitz) return false;
    const me = this.playerId();
    return (live.attacker === me && !live.attackerReady) || (live.defender === me && !live.defenderReady);
  }

  /**
   * „ROLL JETZT!“ blinkt, wenn ich 10 s lang nicht gewürfelt habe. Würfelt der
   * Server schon früher automatisch, blinkt es 3 s vorher (frühestens nach 2 s).
   */
  private rollNowDue(): boolean {
    if (!this.rollWaitKey || !this.myDiceTurn() || Date.now() < this.spinUntil) return false;
    let at = this.rollWaitSince + ROLL_NOW_AFTER;
    const deadline = this.view?.live?.deadline ?? 0;
    if (deadline && deadline - ROLL_NOW_BEFORE_AUTO < at) at = Math.max(this.rollWaitSince + 2000, deadline - ROLL_NOW_BEFORE_AUTO);
    return Date.now() >= at;
  }

  /** Lässt die Würfel ms lang drehen und ruft dann settle auf. */
  private startSpin(ms: number, settle: () => void): void {
    this.stopSpin();
    this.spinStart = Date.now();
    this.spinUntil = Date.now() + ms;
    this.spinFinish = () => {
      this.stopSpin();
      this.spinLanded = Date.now();
      settle();
    };
    this.spinTimer = window.setTimeout(() => {
      this.spinFinish?.();
      if (this.view) this.renderLive();
    }, ms);
  }

  /** Beendet das Drehen, ohne das Ergebnis nachzureichen. */
  private stopSpin(): void {
    window.clearTimeout(this.spinTimer);
    this.spinFinish = null;
    this.spinUntil = 0;
  }

  private renderLive(): void {
    const box = document.getElementById('g-battle');
    if (!box) return;
    const live = this.view.phase === 'resolving' ? this.view.live : undefined;
    if (!live) {
      this.liveRolls = -1;
      if (!this.playback || this.playback.live || this.playback.done) this.hideBattle();
      return;
    }
    if (live.stage !== this.liveStage) {
      this.liveStage = live.stage;
      if (this.playback?.stage !== live.stage) this.narrate(`stage${live.stage}` as NarratorMoment);
      if (this.playback) this.playback.stage = live.stage;
    }
    if (this.gate?.kind === 'battle' || this.gate?.kind === 'stage') {
      // Erst die Ansagen; die Kampfansicht öffnet sich nach der Bestätigung.
      box.hidden = true;
      this.flushAfterBattle();
      return;
    }
    box.hidden = false;
    const ui = $('#g-battle-ui');
    const me = this.playerId();
    const fresh = live.rolls.length !== this.liveRolls;
    const hexOf = (id?: string) => colorById(this.player(id)?.color ?? '')?.hex ?? '#888';
    const liveKey = `live-${live.kind}-${live.target}-${live.from.join('+')}-${live.attacker}`;
    const last = live.rolls[live.rolls.length - 1];
    if (!this.stage.started(liveKey)) {
      this.stopSpin();
      this.stage.start(liveKey, this.stageForces(live.kind, live.attacker, live.from, live.armies, live.joint, live.parts), { hex: hexOf(live.defender), n: live.defenders, label: this.player(live.defender)?.name ?? t('Neutral') });
    } else if (fresh && last && this.liveRolls >= 0) {
      // Neuer Wurf: erst drehen die Würfel, dann fallen Augen und Verluste.
      this.spinFinish?.();
      const { armies, defenders } = live;
      const forces = live.joint?.length ? live.joint.map((j) => j.armies) : [armies];
      const settle = () => {
        this.stage.roll(last, { forces, parts: live.parts, d: defenders }, !live.waiting);
        if (live.over) this.stage.finish(live.spoils || live.winner === live.attacker ? 'a' : live.winner && live.winner === live.defender ? 'd' : null);
        else if (armies === 0 || defenders === 0) this.stage.finish(armies > 0 ? 'a' : defenders > 0 ? 'd' : null);
      };
      this.startSpin(live.blitz ? 800 : 1300, settle);
    }
    const spinning = Date.now() < this.spinUntil;
    if (!spinning && !fresh) {
      if (live.over) this.stage.finish(live.spoils || live.winner === live.attacker ? 'a' : live.winner && live.winner === live.defender ? 'd' : null);
      else if (live.armies === 0 || live.defenders === 0) this.stage.finish(live.armies > 0 ? 'a' : live.defenders > 0 ? 'd' : null);
    }
    this.liveRolls = live.rolls.length;
    const waitKey = this.myDiceTurn() ? `${liveKey}-${live.rolls.length}` : '';
    if (waitKey !== this.rollWaitKey) {
      this.rollWaitKey = waitKey;
      this.rollWaitSince = Date.now();
    }
    const attacker = this.player(live.attacker);
    const defender = this.player(live.defender);
    const title = this.battleTitle(live.kind, live.surge, live.from, live.target, !!live.joint?.length);
    const side = (p: PublicPlayer | undefined, n: number, dice: number[], loss: number, ready: boolean, colors: number[] = []) => {
      const hex = colorById(p?.color ?? '')?.hex ?? '#888';
      return h(
        'div',
        { class: 'battle-side', style: `--player: ${hex}` },
        h('div', { class: 'battle-name' }, (p?.id === live.attacker ? this.jointLabel(live.joint ?? []) : undefined) ?? p?.name ?? t('Neutral'), h('b', {}, ` ${spinning ? n + loss : n}`)),
        this.stage.ok ? '' : figures(spinning ? n + loss : n, hex),
        h('div', { class: 'dice' }, ...dice.map((v, i) => die3d(v, colors[i], spinning ? 'spinning' : Date.now() - this.spinLanded < 750 ? 'landing' : 'still', this.view?.rules.diceFaces, live.rolls.length * 16 + i, Date.now() - (spinning ? this.spinStart : this.spinLanded)))),
        loss > 0 && !spinning ? h('div', { class: 'loss' }, `−${loss}`) : '',
        live.waiting && !live.blitz ? h('div', { class: ready ? 'ready yes' : 'ready' }, ready ? t('bereit') : t('wartet …')) : '',
      );
    };
    const controls: (HTMLElement | string)[] = [];
    const isA = live.attacker === me;
    const isD = live.defender === me;
    const gate = this.gate;
    let result: HTMLElement | string = '';
    if (spinning) {
      controls.push(h('span', { class: 'hint' }, t('Die Würfel rollen …')));
    } else if (live.over) {
      const winner = this.player(live.winner);
      const retreat = !!winner && winner.id === live.defender && live.armies > 0 && live.defenders > 0;
      result = h(
        'div',
        { class: 'battle-result' },
        live.spoils ? t('{place} ist gefallen. Die Sieger kämpfen um die Beute.', { place: this.tName(live.target) }) : retreat ? t('Rückzug. {name} hält stand.', { name: winner.name }) : winner ? t('{name} siegt.', { name: winner.name }) : t('Beide Heere sind aufgerieben.'),
      );
    }
    if (spinning) {
      // Während die Würfel drehen, gibt es nichts zu klicken.
    } else if (gate?.kind === 'result') {
      if (this.myConfirm()) controls.push(this.confirmButton(t('OK (Leertaste)')));
      else if (gate.players?.length && this.gateWaitingFor()) controls.push(h('span', { class: 'hint' }, t('Warte auf {name} …', { name: this.gateWaitingFor() })));
    } else if (live.waiting && (isA || isD)) {
      controls.push(h('button', { class: 'primary dice-button', disabled: !this.myDiceTurn(), onclick: () => this.conn.send({ t: 'dice', action: 'roll' }) }, this.myDiceTurn() ? t('Würfeln (Leertaste)') : t('Warte auf den Gegner …')));
      if (isA && !live.blitz && !this.noBlitz) controls.push(h('button', { onclick: () => this.conn.send({ t: 'dice', action: 'blitz' }) }, t('Durchkämpfen')));
      if (isA && live.canRetreat) controls.push(h('button', { onclick: () => this.conn.send({ t: 'dice', action: 'retreat' }) }, t('Rückzug')));
    } else if (live.blitz) {
      controls.push(h('span', { class: 'hint' }, t('Es wird durchgekämpft.')));
    } else if (live.waiting) {
      controls.push(h('span', { class: 'hint' }, t('Die Feldherren würfeln …')));
    }
    ui.replaceChildren(
      h('div', { class: 'battle-title' }, title),
      h(
        'div',
        { class: 'battle-sides' },
        side(attacker, live.armies, last?.a ?? [], last?.aLoss ?? 0, live.attackerReady, last?.ac),
        h('div', { class: 'battle-vs' }, t('gegen')),
        side(defender, live.defenders, last?.d ?? [], last?.dLoss ?? 0, live.defenderReady, last?.dc),
      ),
      result,
      h('div', { class: 'battle-controls row' }, ...controls, h('span', { id: 'live-countdown', class: 'hint' })),
      h('div', { id: 'roll-now', class: 'roll-now', hidden: true, 'aria-live': 'assertive' }, t('ROLL JETZT!')),
    );
    this.renderClock();
  }

  // --- Anzeige ---

  private player(id?: string): PublicPlayer | undefined {
    return this.view.players.find((p) => p.id === id);
  }

  private playerName(id?: string): string {
    return this.player(id)?.name ?? '';
  }

  /** Sieger für Ansage und Anzeige: Teamname oder Namen. */
  private winnerNames(): string {
    const ids = this.view.winners?.length ? this.view.winners : this.view.winner ? [this.view.winner] : [];
    if (this.view.variant?.teams && ids.length > 0) {
      const team = this.player(ids[0])?.team;
      if (team && ids.every((id) => this.player(id)?.team === team)) return teamName(team);
    }
    const names = ids.map((id) => this.playerName(id));
    return names.length > 1 ? t('{a} und {b}', { a: names.slice(0, -1).join(', '), b: names.at(-1) ?? '' }) : (names[0] ?? '');
  }

  /** Die gespielte Karte im Siegestext, z. B. "die Welt" oder "das Saarland". */
  private conquestName(): string {
    return this.map ? conquestName(this.map) : t('die Welt');
  }

  /** Alle Übrigen gehören zu den Siegern: die ganze Karte ist erobert. */
  private conquered(): boolean {
    const ids = this.view.winners?.length ? this.view.winners : [this.view.winner ?? ''];
    return this.view.players.filter((p) => !p.eliminated).every((p) => ids.includes(p.id));
  }

  private victoryText(): string {
    const v = this.view.variant;
    const ids = this.view.winners?.length ? this.view.winners : [this.view.winner ?? ''];
    const who = this.winnerNames();
    const plural = ids.length > 1 && !(v?.teams && this.player(ids[0])?.team);
    if (this.conquered()) return v?.teams ? t('{who} hat {map} erobert ({names}).', { who, map: this.conquestName(), names: ids.map((id) => this.playerName(id)).join(', ') }) : t('{who} hat {map} erobert.', { who, map: this.conquestName() });
    if (v?.mode === 'rounds') {
      const score = v.teams ? this.view.players.filter((p) => ids.includes(p.id)).reduce((a, p) => a + p.score, 0) : (this.player(ids[0])?.score ?? 0);
      return t(plural ? 'Nach {n} Runden siegen {who} mit {score} Punkten.' : 'Nach {n} Runden siegt {who} mit {score} Punkten.', { n: v.roundLimit ?? 0, who, score });
    }
    if (v?.mode === 'mission') return t(plural ? '{who} haben ihre geheime Mission erfüllt.' : '{who} hat die geheime Mission erfüllt.', { who });
    return t(plural ? '{who} siegen.' : '{who} siegt.', { who });
  }

  /** Warum die Sieger gewonnen haben, ohne ihre Namen (die stehen groß darüber). */
  private victoryReason(): string {
    const v = this.view.variant;
    const ids = this.view.winners?.length ? this.view.winners : [this.view.winner ?? ''];
    const plural = ids.length > 1;
    if (this.conquered()) return plural ? t('Haben gemeinsam {map} erobert.', { map: this.conquestName() }) : t('Hat {map} erobert.', { map: this.conquestName() });
    if (v?.mode === 'rounds') {
      const score = v.teams ? this.view.players.filter((p) => ids.includes(p.id)).reduce((a, p) => a + p.score, 0) : (this.player(ids[0])?.score ?? 0);
      return t('Nach {n} Runden vorn mit {score} Punkten.', { n: v.roundLimit ?? 0, score });
    }
    if (v?.mode === 'mission') {
      const mission = this.player(ids[0])?.mission;
      return mission ? t('Geheime Mission erfüllt: {mission}', { mission: missionText(mission) }) : t('Geheime Mission erfüllt.');
    }
    return t('Alle anderen Feldherren sind geschlagen.');
  }

  /** Konfettiregen über allem und Siegesbanner mitten über der Karte. */
  private celebrate(): void {
    const host = this.root.querySelector<HTMLElement>('.game');
    if (!host) return;
    this.endCelebration?.();
    const ids = this.view.winners?.length ? this.view.winners : [this.view.winner ?? ''];
    const colors = [...new Set(ids.map((id) => colorById(this.player(id)?.color ?? '')?.hex).filter((c): c is NonNullable<typeof c> => !!c))];
    this.endCelebration = celebrate(host, {
      who: this.winnerNames(),
      why: this.victoryReason(),
      kicker: t('Runde {n} · Die Partie ist entschieden', { n: this.view.round }),
      colors,
    });
  }

  private tName(id?: string): string {
    return (id && this.names.get(id)) || id || '';
  }

  private narrate(moment: NarratorMoment, vars: Record<string, string> = {}): void {
    const el = document.getElementById('g-narrator');
    if (!el) return;
    el.textContent = say(moment, vars);
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  private render(): void {
    if (!this.view || !this.map) return;
    const phaseNames = { placement: t('Startarmeen verteilen'), reinforce: t('Verstärken'), planning: t('Planung'), move: t('Truppen verschieben'), resolving: t('Kämpfe'), review: t('Rückblick'), finished: t('Partie entschieden') };
    const limit = this.view.variant?.mode === 'rounds' ? this.view.variant.roundLimit : 0;
    $('#g-round').textContent = this.view.round > 0 ? (limit ? t('Runde {n} von {max}', { n: this.view.round, max: limit }) : t('Runde {n}', { n: this.view.round })) : t('Aufstellung');
    $('#g-phase').textContent = this.gate?.kind === 'reinforce' ? t('Lage ansehen') : phaseNames[this.view.phase];
    this.renderClock();
    this.renderPause();
    this.renderPlayers();
    this.paintMap();
    this.renderSide();
    this.renderCards();
    this.renderPacts();
    this.renderLive();
    this.renderGate();
    this.placeGate();
    this.renderSupply();
  }

  /** Der Gastgeber kann die Partie jederzeit unterbrechen; sie wird gespeichert und lässt sich später fortsetzen. */
  private renderPause(): void {
    const el = document.getElementById('g-pause');
    if (!el) return;
    const host = this.lobby?.hostId === this.playerId() && this.view.phase !== 'finished';
    el.replaceChildren(
      host
        ? h(
            'button',
            {
              class: 'icon-btn pause-btn',
              title: t('Partie unterbrechen und speichern'),
              'aria-label': t('Partie unterbrechen und speichern'),
              onclick: () => {
                const fighting = this.view.phase === 'resolving' || this.view.phase === 'review';
                const question = fighting
                  ? t('Partie unterbrechen? Sie wird gespeichert und lässt sich später in der Lobby fortsetzen. Weil gerade gekämpft wird, geht es dann mit der Planung dieser Runde weiter.')
                  : t('Partie unterbrechen? Sie wird gespeichert und lässt sich später in der Lobby fortsetzen.');
                if (window.confirm(question)) this.conn.send({ t: 'pauseGame' });
              },
            },
            '⏸',
          )
        : '',
    );
  }

  // --- Nachschub-Übersicht zu Rundenbeginn ---

  /** Zu Beginn jeder Runde, bevor verstärkt wird: wer wie viele Gebiete hält und wie viel Nachschub das bringt. */
  private supplyOpen(): boolean {
    return !!this.view && this.view.phase === 'reinforce' && !this.gate && this.view.round > 0 && this.supplyClosed !== this.view.round;
  }

  private closeSupply(): void {
    this.supplyClosed = this.view.round;
    this.renderSupply();
  }

  private renderSupply(): void {
    const box = document.getElementById('g-supply');
    if (!box) return;
    if (!this.supplyOpen() || !this.map) {
      box.hidden = true;
      return;
    }
    if (this.beamer && box.hidden) {
      // Auf dem Beamer klickt niemand: Die Übersicht bleibt eine Weile stehen.
      const round = this.view.round;
      window.clearTimeout(this.supplyTimer);
      this.supplyTimer = window.setTimeout(() => {
        if (this.view.round === round) this.closeSupply();
      }, 15000);
    }
    box.hidden = false;
    const rows = this.view.players
      .filter((p) => !p.eliminated)
      .map((p) => {
        const continents = this.map!.continents.map((c) => ({ name: c.name, full: c.bonus, share: p.continentBonus?.[c.id] ?? 0 })).filter((c) => c.share > 0);
        return { p, continents, bonus: continents.reduce((n, c) => n + c.share, 0) };
      })
      .sort((a, b) => b.p.income - a.p.income || b.p.territories - a.p.territories || a.p.name.localeCompare(b.p.name));
    const me = this.playerId();
    const min = this.view.rules.minReinforcement ?? 3;
    const close = h('button', { type: 'button', class: 'primary supply-ok' }, t('Verstanden'));
    close.addEventListener('click', () => this.closeSupply());
    const x = h('button', { type: 'button', class: 'supply-x', title: t('Schließen (Esc)'), 'aria-label': t('Schließen') }, '×');
    x.addEventListener('click', () => this.closeSupply());
    box.replaceChildren(
      x,
      h('h2', {}, t('Nachschub für Runde {n}', { n: this.view.round })),
      h(
        'table',
        { class: 'supply-table' },
        h('thead', {}, h('tr', {}, h('th', {}, t('Feldherr')), h('th', {}, t('Gebiete')), h('th', { title: t('Gebiete ÷ 3, mindestens {n}', { n: min }) }, t('÷ 3')), h('th', {}, t('Kontinente')), h('th', {}, t('Nachschub')))),
        h(
          'tbody',
          {},
          ...rows.map(({ p, continents, bonus }) =>
            h(
              'tr',
              { class: p.id === me ? 'mine' : '', style: `--player: ${colorById(p.color)?.hex ?? '#888'}` },
              h('td', { class: 'supply-name' }, p.name),
              h('td', {}, String(p.territories)),
              h('td', {}, String(p.income - bonus)),
              h('td', { title: continents.map((c) => `${c.name} +${c.share < c.full ? t('{n} von {m}', { n: c.share, m: c.full }) : c.share}`).join('\n') }, bonus ? `+${bonus}` : '–'),
              h('td', { class: 'supply-income' }, `+${p.income}`),
            ),
          ),
        ),
      ),
      h('p', { class: 'hint' }, t('Nachschub = Gebiete ÷ 3 (abgerundet, mindestens {n}) plus Bonus für ganze Kontinente. Eingetauschte Karten kommen dazu.', { n: min }), this.view.variant?.teams ? ` ${t('Hält ein Team einen Kontinent gemeinsam, teilt es sich den Bonus nach Gebieten.')}` : ''),
      h('div', { class: 'row supply-controls' }, close),
    );
  }

  private renderClock(): void {
    const liveClock = document.getElementById('live-countdown');
    const live = this.view?.live;
    const gateLeft = this.gate?.deadline ? Math.max(0, Math.ceil((this.gate.deadline - Date.now()) / 1000)) : 0;
    const gateText = this.gate?.deadline && this.gateWaitingFor() ? t('Weiter von selbst in {n} s', { n: gateLeft }) : '';
    if (liveClock && live) liveClock.textContent = live.waiting && live.deadline ? t('Automatisch in {n} s', { n: Math.max(0, Math.ceil((live.deadline - Date.now()) / 1000)) }) : gateText;
    const rollNow = document.getElementById('roll-now');
    if (rollNow) rollNow.hidden = !this.rollNowDue();
    const gateClock = document.querySelector('#g-gate .gate-countdown');
    if (gateClock) gateClock.textContent = gateText;
    const el = document.getElementById('g-clock');
    if (!el) return;
    el.classList.remove('urgent');
    if (!this.deadline) {
      // Phasenzeit 0 im Admin-Panel: Befehlsphase ohne Zeitlimit.
      const p = this.view?.phase;
      const unlimited = (p === 'planning' || p === 'placement' || p === 'reinforce' || p === 'move') && !this.gate;
      el.textContent = unlimited ? '∞' : '';
      el.title = unlimited ? t('Ohne Zeitlimit: weiter, sobald alle fertig sind') : '';
      return;
    }
    el.title = '';
    const left = Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000));
    el.textContent = `${left} s`;
    el.classList.toggle('urgent', left <= 10 && this.isPlanning());
    // Kurz vor Schluss geänderte Befehle automatisch abgeben.
    if (this.isPlanning() && this.dirty && this.deadline - Date.now() < 1500) this.submit();
  }

  private renderPlayers(): void {
    const list = document.getElementById('g-players');
    if (!list || !this.view) return;
    const connected = new Map<string, boolean>();
    for (const s of this.lobby?.seats ?? []) if (s) connected.set(s.playerId, s.connected);
    const planning = (this.view.phase === 'planning' || this.view.phase === 'placement' || this.view.phase === 'reinforce' || this.view.phase === 'move') && !this.gate;
    const rounds = this.view.variant?.mode === 'rounds';
    const stats = (p: PublicPlayer) => this.shownStats(p);
    // Bereitmeldungen: wer seine Befehle abgegeben hat, steht als bereit in der Liste.
    const active = this.view.players.filter((p) => !p.eliminated && connected.get(p.id) !== false);
    const ready = active.filter((p) => p.submitted).length;
    if (this.ranking) {
      const winners = this.view.phase === 'finished' && (!this.playback || this.playback.done) ? (this.view.winners?.length ? this.view.winners : this.view.winner ? [this.view.winner] : []) : [];
      const board = this.playback && !this.playback.done ? this.playback.board : this.view.territories;
      const held = this.continentsHeld(board);
      const continentNames = (id: string) => (this.map?.continents ?? []).filter((c) => held.get(c.id) === id).map((c) => c.name);
      this.ranking.update(
        this.view.players.map((p) => ({ ...stats(p), offline: connected.get(p.id) === false, continents: continentNames(p.id) })),
        { round: this.view.round, rounds, teams: !!this.view.variant?.teams, planning, finished: this.view.phase === 'finished', winners, pactWith: (id) => this.publicPacts(id) },
      );
      return;
    }
    const count = planning && active.length ? h('li', { class: ready === active.length ? 'bar-count done' : 'bar-count', title: t('So viele Feldherren haben ihren Zug beendet') }, t('{a}/{b} bereit', { a: ready, b: active.length })) : '';
    list.replaceChildren(
      count,
      ...this.view.players.map((raw) => {
        const p = stats(raw);
        const color = colorById(p.color);
        const detail = p.eliminated ? t('ausgeschieden') : t('{g} G · {a} A · +{i} · {k} K', { g: p.territories, a: p.armiesHidden ? '?' : p.armies, i: p.income, k: p.cards }) + (rounds ? t(' · {n} P', { n: raw.score }) : '');
        const team = p.team && this.view.variant?.teams ? ` · ${teamName(p.team)}` : '';
        const pact = p.id !== this.playerId() && !p.eliminated ? this.pactWith(p.id) : undefined;
        const pactText = pact ? this.pactSpan(pact, true) : '';
        const breaches = raw.breaches ?? 0;
        const breachText = breaches ? t('Paktbrecher: hat {n}× einen Pakt gebrochen', { n: breaches }) : '';
        return h(
          'li',
          {
            class: `g-player${p.eliminated ? ' out' : ''}${p.id === this.playerId() ? ' mine' : ''}`,
            style: `--player: ${color?.hex ?? '#888'}`,
            title: `${p.name}${raw.bot ? ` (${t('KI-Gegner: {level}', { level: BOT_NAMES[raw.bot] })})` : ''}${team}\n${detail}\n${rounds ? t('Gebiete / Armeen / Nachschub / Karten / Punkte') : t('Gebiete / Armeen / Nachschub / Karten')}${pactText ? `\n${pactText}` : ''}${breachText ? `\n${breachText}` : ''}`,
          },
          h('span', { class: 'crest', 'data-initials': p.name.slice(0, 2) }, color?.crest.slice(0, 1) ?? '?'),
          h('span', { class: 'g-player-name' }, p.name, raw.bot ? h('span', { class: 'bot-mark', title: t('KI-Gegner: {level}', { level: BOT_NAMES[raw.bot] }) }, t('KI')) : ''),
          pact || breaches ? h('span', { class: 'g-player-marks' }, pact ? h('span', { class: 'pact-mark', title: pactText }, linkIcon()) : '', breaches ? h('span', { class: 'breach-mark', title: breachText }, breakIcon(), breaches > 1 ? String(breaches) : '') : '') : '',
          this.playerState(p, connected.get(p.id) === false, planning),
        );
      }),
    );
    this.fitPlayers(list);
  }

  /** Während des Rückblicks zeigen die Zahlen den abgespielten Stand, damit nichts vorweggenommen wird. */
  private shownStats(p: PublicPlayer): PublicPlayer {
    const pb = this.playback && !this.playback.done ? this.playback : null;
    if (!pb) return p;
    let territories = 0;
    let armies = 0;
    let armiesHidden = !!p.armiesHidden;
    for (const st of Object.values(pb.board)) {
      if (st.owner === p.id) {
        territories++;
        armies += st.armies;
        armiesHidden ||= !!st.hidden;
      }
    }
    const pendingCards = (this.view.events ?? []).slice(pb.index).filter((e) => e.kind === 'card' && e.player === p.id).length;
    const pendingOut = (this.view.events ?? []).slice(pb.index).some((e) => e.kind === 'eliminated' && e.player === p.id);
    // Punkte fürs Rundenlimit: Gebiete plus doppelter Bonus gehaltener Kontinente.
    let score = territories;
    for (const [id, owner] of this.continentsHeld(pb.board)) if (owner === p.id) score += 2 * (this.map?.continents.find((c) => c.id === id)?.bonus ?? 0);
    return { ...p, territories, armies, armiesHidden, score, cards: p.cards - pendingCards, eliminated: p.eliminated && !pendingOut };
  }

  /** Beamer: öffentlich bekannte Pakte eines Feldherrn als Text. */
  private publicPacts(id: string): string {
    const partners = (this.view.pacts ?? [])
      .filter((p) => (p.a === id || p.b === id) && p.until >= this.view.round)
      .map((p) => this.playerName(p.a === id ? p.b : p.a));
    return partners.length ? t('Pakt mit {names}', { names: partners.join(', ') }) : '';
  }

  /**
   * Die Feldherrenleiste muss auch bei 10 Spielern in den Streifen passen:
   * erst werden Namen gekürzt, dann nur noch Wappen mit Bereitschaftspunkt
   * gezeigt (Name im Tooltip).
   */
  private fitPlayers(list: HTMLElement): void {
    for (const level of ['', 'fit-short', 'fit-compact', 'fit-tiny']) {
      list.classList.remove('fit-short', 'fit-compact', 'fit-tiny');
      if (level) list.classList.add(level);
      if (list.scrollWidth <= list.clientWidth + 1) return;
    }
  }

  /** Blendet den Klickhinweis aus, wenn nur noch ein, zwei Buchstaben Platz hätten. */
  private fitHint(): void {
    const hint = document.querySelector('#g-side .step-hint');
    hint?.classList.toggle('too-narrow', hint.clientWidth < 64);
  }

  private playerState(p: PublicPlayer, offline: boolean, planning: boolean): HTMLElement | string {
    if (offline) return h('span', { class: 'g-player-state ready-chip offline' }, t('getrennt'));
    if (!planning || p.eliminated) return '';
    return p.submitted
      ? h('span', { class: 'g-player-state ready-chip yes', title: t('Hat den Zug beendet') }, '✓')
      : h('span', { class: 'g-player-state ready-chip', title: t('Plant noch') }, '…');
  }

  /** Befehlsleiste oben rechts, Aufklapper darunter und der Bericht unten. */
  private renderSide(): void {
    const side = document.getElementById('g-side');
    const pops = document.getElementById('g-pops');
    if (!side || !pops || !this.view) return;
    this.renderReport();
    const parts: (HTMLElement | string)[] = [];
    const popups: HTMLElement[] = [];
    if (this.playback && !this.playback.done && !this.playback.live) parts.push(h('button', { class: 'bar-btn', onclick: () => this.skipPlayback() }, t('Überspringen')));
    if (this.view.phase === 'finished') {
      parts.push(h('span', { class: 'bar-victory', title: this.victoryText() }, h('b', {}, t('Sieg')), ' ', this.victoryText()));
      if (this.view.history?.length) parts.push(h('button', { class: 'primary bar-btn', onclick: () => openSummary(this.view, (id) => place(this.tName(id))) }, t('Auswertung anzeigen')));
      // Nach dem letzten Kampf einmal Siegesfeier: Konfetti, Banner und
      // Fanfare, danach die Siegesmusik aus dem Admin-Panel.
      const celebrating = !!this.view.winner && !this.victoryPlayed && (!this.playback || this.playback.done);
      if (celebrating) {
        this.victoryPlayed = true;
        this.celebrate();
        const wait = fanfare();
        if (wait > 0) window.setTimeout(victoryMusic, wait * 1000);
        else victoryMusic();
      }
      // Nach dem letzten Kampf öffnet die Auswertung einmal von selbst,
      // nach der Siegesfeier.
      if (this.view.history?.length && !this.summaryShown && (!this.playback || this.playback.done)) {
        this.summaryShown = true;
        this.celebrationTimer = window.setTimeout(() => {
          this.endCelebration?.();
          openSummary(this.view, (id) => place(this.tName(id)));
        }, celebrating ? 12000 : 1500);
      }
      if (this.lobby?.hostId === this.playerId() && !this.beamer) parts.push(h('button', { class: 'bar-btn', onclick: () => this.conn.send({ t: 'backToLobby' }) }, t('Zurück in die Lobby')));
      const missions = this.view.variant?.mode === 'mission' ? this.view.players.filter((p) => p.mission) : [];
      if (missions.length) {
        parts.push(h('button', { class: 'bar-btn', 'aria-expanded': String(this.showMission), onclick: () => { this.showMission = !this.showMission; this.renderSide(); } }, t('Missionen')));
        if (this.showMission) popups.push(h('div', { class: 'bar-pop' }, h('ul', { class: 'missions' }, ...missions.map((p) => h('li', {}, h('b', {}, p.name), ': ', missionText(p.mission!))))));
      }
    }
    const mission = this.view.you?.mission;
    if (mission && this.view.phase !== 'finished') {
      parts.unshift(h('button', { class: 'bar-btn bar-mission', title: missionText(mission), 'aria-expanded': String(this.showMission), onclick: () => { this.showMission = !this.showMission; this.renderSide(); } }, t('Geheime Mission')));
      if (this.showMission) popups.push(h('div', { class: 'bar-pop mission' }, h('h2', {}, t('Geheime Mission')), h('p', {}, missionText(mission))));
    }
    // Kartenmission: die geforderten Gebiete leuchten, solange der Auftrag offen ist.
    const goals = new Set(this.showMission && this.view.phase !== 'finished' ? (mission?.territories ?? []) : []);
    this.svg?.querySelectorAll('.map-territory').forEach((el) => el.classList.toggle('mission-goal', goals.has(el.getAttribute('data-territory') ?? '')));
    if (this.isPlanning()) this.planningPanel(parts, popups);
    else if (this.beamer) {
      // Der Beamer zeigt keine Bedienung, nur das Ende der Partie.
    } else if (!this.view.you && this.view.phase !== 'finished') {
      parts.push(h('span', { class: 'hint' }, t('Du schaust zu.')));
      this.reclaimPanel(parts, popups);
    }
    else if (this.me()?.eliminated && this.view.phase !== 'finished') parts.push(h('span', { class: 'hint' }, t('Du bist ausgeschieden und schaust zu.')));
    side.replaceChildren(...parts);
    pops.replaceChildren(...popups);
    side.parentElement!.hidden = parts.length === 0 && popups.length === 0;
    this.fitHint();
  }

  /**
   * Wer ohne gespeichertes Token zurückkommt (anderes Gerät, gelöschter
   * Speicher), landet als Zuschauer. Getrennte Feldherren stehen dann zur
   * Auswahl, ein Klick holt den eigenen Platz zurück.
   */
  private reclaimPanel(parts: (HTMLElement | string)[], popups: HTMLElement[]): void {
    const offline = new Set((this.lobby?.seats ?? []).filter((s) => s && !s.connected).map((s) => s!.playerId));
    const seats = this.view.players.filter((p) => !p.eliminated && offline.has(p.id));
    if (!seats.length) return;
    const toggle = () => {
      this.hideReclaim = !this.hideReclaim;
      this.renderSide();
    };
    parts.push(h('button', { class: 'bar-btn primary', 'aria-expanded': String(!this.hideReclaim), onclick: toggle }, t('Platz zurückholen')));
    if (this.hideReclaim) return;
    popups.push(
      h(
        'div',
        { class: 'bar-pop reclaim' },
        h('h2', {}, t('Warst du schon dabei?')),
        h('p', { class: 'hint' }, t('Wähle deinen Feldherrn, dann spielst du an deinem Platz weiter.')),
        h(
          'div',
          { class: 'reclaim-list' },
          ...seats.map((p) =>
            h(
              'button',
              { class: 'reclaim-btn', style: `--player: ${colorById(p.color)?.hex ?? '#888'}`, onclick: () => this.conn.send({ t: 'reclaim', playerId: p.id }) },
              h('span', { class: 'crest' }, colorById(p.color)?.crest.slice(0, 1) ?? '?'),
              p.name,
            ),
          ),
        ),
      ),
    );
  }

  /** Der Bericht der Runde: eigenes Fenster unten, standardmäßig zugeklappt. */
  private renderReport(): void {
    const body = document.getElementById('g-report');
    if (!body) return;
    const log = this.playback?.log ?? [];
    this.windows[1]?.setBadge(log.length ? String(log.length) : '');
    // Neue Einträge nur mitlaufen lassen, wenn niemand gerade weiter oben liest.
    const top = body.scrollTop;
    const atEnd = top + body.clientHeight >= body.scrollHeight - 4;
    body.replaceChildren(log.length ? h('ol', { class: 'g-log' }, ...log.map((el) => el.cloneNode(true) as HTMLElement)) : h('p', { class: 'hint' }, t('Noch kein Bericht in dieser Runde.')));
    body.scrollTop = atEnd ? body.scrollHeight : top;
  }

  /** Hinweis zum nächsten Klick, je nach Phase und Auswahl. */
  private stepHelp(): string {
    const from = this.selected;
    if (this.view.phase === 'move') {
      return from
        ? t('Jetzt das eigene Gebiet anklicken, in das die Truppen aus {place} ziehen sollen.', { place: this.tName(from) })
        : t('Einmal pro Runde: ein eigenes Gebiet anklicken, dann ein eigenes Gebiet, das über eigene Gebiete verbunden ist. Eine Armee bleibt immer stehen.');
    }
    if (!from) return t('Klick auf ein eigenes Gebiet, aus dem du angreifen willst. Ein erneuter Klick auf ein Gebiet, das du schon angreifst, ändert den Angriff (0 bricht ihn ab) und plant von dort einen Vorstoß.');
    if (this.pick() === 'surge') return t('Vorstoß aus {place}: Jetzt das Nachbargebiet anklicken, in das deine Truppen nach der Eroberung weiterziehen. Andere sehen Vorstöße erst im Kampf.', { place: this.tName(from) });
    return t('Jetzt das Gebiet anklicken, das du von {place} aus angreifen willst.', { place: this.tName(from) });
  }

  /** Befehle in einer Zeile; Mengenwahl, Fehler und Befehlsliste klappen darunter auf. */
  private planningPanel(parts: (HTMLElement | string)[], popups: HTMLElement[]): void {
    const placing = this.isPlacing();
    const left = this.budget() - this.placed();
    // Die Phase steht schon in der Rundenanzeige; hier nur, was zu tun ist.
    if (placing) {
      const cap = this.reinforceCap();
      parts.push(h('span', { class: 'budget', title: t(' von {n} Armeen noch zu setzen', { n: this.budget() }).trim() + (cap > 0 ? `\n${t('Höchstens {n} neue Armeen pro Gebiet.', { n: cap })}` : '') }, h('b', {}, String(left)), `/${this.budget()}`, cap > 0 ? h('span', { class: 'hint' }, ` (${t('max. {n} pro Gebiet', { n: cap })})`) : ''));
    }
    const help = placing ? PLACE_HELP : this.stepHelp();
    parts.push(h('span', { class: 'hint step-hint', title: help }, help));
    if (this.selected) parts.push(h('button', { class: 'bar-btn', title: t('Abwählen (Esc)'), onclick: () => { this.selected = null; this.render(); } }, '×'));
    const count = Object.keys(this.draft.reinforce ?? {}).length + (this.draft.trades?.length ?? 0) + (this.draft.attacks?.length ?? 0) + (this.draft.surges?.length ?? 0) + (this.draft.move ? 1 : 0);
    parts.push(
      h('button', { class: 'bar-btn bar-orders', 'aria-expanded': String(this.showOrders), disabled: count === 0, title: t('Geplante Befehle anzeigen'), onclick: () => { this.showOrders = !this.showOrders; this.renderSide(); } }, t('{n} Befehle', { n: count }), h('span', { class: 'win-chevron', 'aria-hidden': 'true' })),
    );
    const done = this.sent && !this.dirty;
    parts.push(h('button', { class: 'primary bar-btn', title: done ? t('Abgegeben. Änderungen sind bis zum Ablauf der Zeit möglich.') : this.dirty ? t('Noch nicht abgegeben.') : '', onclick: () => this.submit() }, done ? t('Erneut abgeben') : t('Befehle abgeben')));
    if (done) parts.push(h('span', { class: 'ready-chip yes', title: t('Abgegeben. Änderungen sind bis zum Ablauf der Zeit möglich.') }, '✓'));
    for (const p of this.pending) popups.push(h('div', { class: 'bar-pop' }, this.amountDialog(p)));
    if (this.error) popups.push(h('div', { class: 'bar-pop' }, h('p', { class: 'error' }, this.error)));
    if (this.showOrders && count > 0) popups.push(h('div', { class: 'bar-pop' }, this.ordersList()));
  }

  private amountDialog(p: PendingAmount): HTMLElement {
    const labels = { attack: t('Angriff'), surge: t('Vorstoß'), move: t('Verschieben') };
    // Beim Ändern eines geplanten Befehls steht der bisherige Wert da, 0 bricht ihn ab.
    const min = p.current ? '0' : '1';
    const value = String(p.current ?? p.max);
    const range = h('input', { type: 'range', min, max: String(p.max), value, 'aria-label': t('Armeen') });
    const num = h('input', { type: 'number', min, max: String(p.max), value, class: 'amount', 'aria-label': t('Armeen') });
    range.addEventListener('input', () => (num.value = range.value));
    num.addEventListener('input', () => (range.value = num.value));
    // Gleich eintippen und mit Enter übernehmen, Esc bricht ab.
    requestAnimationFrame(() => {
      if (num.isConnected && !document.activeElement?.closest('.amount-dialog, .chat-overlay, dialog')) {
        num.focus();
        num.select();
      }
    });
    return h(
      'form',
      {
        class: 'amount-dialog',
        onsubmit: (e: Event) => {
          e.preventDefault();
          this.confirmAmount(p, Number(num.value));
        },
      },
      h('p', {}, h('b', {}, labels[p.kind]), `: ${this.tName(p.from)} → ${this.tName(p.to)}`),
      p.kind !== 'move' && this.breaksPact(p.to) ? h('p', { class: 'pact-warn' }, breakIcon(), this.breakWarning(p.to)) : '',
      h('div', { class: 'row' }, range, num),
      p.current ? h('p', { class: 'hint' }, t('0 Armeen bricht den Befehl ab.')) : '',
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'primary' }, t('Übernehmen')), h('button', { type: 'button', onclick: () => { this.pending = []; this.render(); } }, t('Abbrechen'))),
    );
  }

  /** Eigener Reiter für die Nachschubkarten: Hand, Eintauschen und die Regeln dazu. */
  private renderCards(): void {
    const body = document.getElementById('g-cards');
    const win = this.windows[0];
    if (!body || !win || !this.view) return;
    const cards = this.view.you?.cards ?? [];
    // In der Verstärkung läuft der Tausch über die Befehle (Nachschub sofort),
    // sonst wird sofort eingetauscht und der Nachschub kommt in der nächsten Verstärkung.
    const ph = this.view.phase;
    const reinforcing = ph === 'reinforce' && this.isPlanning();
    const tradeNow = (ph === 'planning' || ph === 'resolving' || ph === 'review' || ph === 'move') && !!this.view.you && !this.me()?.eliminated;
    const planning = reinforcing || tradeNow;
    const traded = new Set(reinforcing ? (this.draft.trades ?? []).flat() : []);
    const open = cards.filter((c) => !traded.has(c.id));
    const selected = [...this.cardSelection].filter((id) => !traded.has(id) && cards.some((c) => c.id === id));
    const byId = new Map(cards.map((c) => [c.id, c]));
    const value = selected.length === 3 ? this.setTotal(selected.map((id) => byId.get(id))) : 0;
    const best = planning ? this.bestSetValue(open) : 0;
    win.setBadge(cards.length ? (best > 0 ? t('⇄ {n} · Satz +{v}', { n: open.length, v: best }) : String(open.length)) : '', best > 0);
    // Tausch möglich: Reiter blinkt, bis eingetauscht ist.
    win.root.classList.toggle('trade-ready', best > 0);
    const banked = this.view.you?.banked ?? 0;

    const r = this.view.rules;
    const card = (c: Card) => {
      const isTraded = traded.has(c.id);
      return h(
        'button',
        {
          class: `card card-${c.symbol}${this.cardSelection.has(c.id) && !isTraded ? ' chosen' : ''}${isTraded ? ' traded' : ''}`,
          disabled: !planning || isTraded,
          title: c.territory ? `${SYMBOL_NAMES[c.symbol]}: ${this.tName(c.territory)}` : t('Joker: zählt als Soldat, Reiter oder Kanone'),
          'aria-pressed': this.cardSelection.has(c.id) ? 'true' : 'false',
          onclick: () => {
            if (this.cardSelection.has(c.id)) this.cardSelection.delete(c.id);
            else if (selected.length < 3) this.cardSelection.add(c.id);
            this.render();
          },
        },
        h('span', { class: 'card-symbol' }, SYMBOL_NAMES[c.symbol]),
        unitArt(c.symbol, 'card-art'),
        h('span', { class: 'card-territory' }, c.territory ? this.tName(c.territory) : t('für jede Einheit')),
        c.territory && this.view.territories[c.territory]?.owner === this.playerId() ? h('span', { class: 'card-owned', title: t('Dein Gebiet: +{n} Armeen beim Eintauschen', { n: r.territoryBonus }) }, `+${r.territoryBonus}`) : '',
      );
    };
    const parts: (HTMLElement | string)[] = [];
    if (cards.length === 0) {
      parts.push(h('p', { class: 'hint' }, this.view.you ? t('Noch keine Karten. Wer in einer Runde ein Gebiet erobert, zieht eine.') : t('Zuschauer haben keine Karten.')));
    } else {
      parts.push(h('div', { class: 'cards' }, ...cards.map(card)));
      if (planning) {
        parts.push(
          h(
            'div',
            { class: 'row trade-row' },
            h(
              'button',
              {
                class: 'primary',
                disabled: value === 0,
                onclick: () => {
                  const set = selected as [number, number, number];
                  this.cardSelection.clear();
                  if (reinforcing) {
                    this.draft.trades = [...(this.draft.trades ?? []), set];
                    this.changed();
                  } else {
                    this.conn.send({ t: 'trade', cards: set });
                    this.render();
                  }
                },
              },
              value > 0 ? (reinforcing ? t('Satz eintauschen (+{n})', { n: value }) : t('Satz eintauschen (+{n} in der nächsten Verstärkung)', { n: value })) : selected.length === 3 ? t('Kein gültiger Satz') : t('Drei Karten wählen ({n}/3)', { n: selected.length }),
            ),
            traded.size ? h('span', { class: 'hint' }, t('Eingetauscht: +{n} Armeen', { n: this.tradeValue() })) : '',
          ),
        );
      }
    }
    if (banked > 0) parts.push(h('p', { class: 'hint banked' }, t('Schon eingetauscht: +{n} Armeen kommen in der nächsten Verstärkung dazu.', { n: banked })));
    const rule = (symbols: CardSymbol[], v: number) =>
      h('li', {}, h('span', { class: 'rule-icons' }, ...symbols.map((s) => unitArt(s, 'rule-art'))), h('b', {}, `+${v}`));
    parts.push(
      h(
        'details',
        { class: 'card-rules' },
        h('summary', {}, t('Eintauschregeln')),
        h(
          'ul',
          {},
          rule(['soldat', 'soldat', 'soldat'], r.setSoldiers),
          rule(['reiter', 'reiter', 'reiter'], r.setRiders),
          rule(['kanone', 'kanone', 'kanone'], r.setCannons),
          rule(['soldat', 'reiter', 'kanone'], r.setMixed),
        ),
        h(
          'p',
          { class: 'hint' },
          t('Ein Joker ersetzt jede Einheit. Für jede eingetauschte Karte, die ein Gebiet von dir zeigt, bekommst du {n} Armeen mehr. Wer eine Runde mit {k} oder mehr Karten beginnt, tauscht automatisch. Eintauschen geht jederzeit; außerhalb der Verstärkung kommt der Nachschub erst in der nächsten Verstärkung.', { n: r.territoryBonus, k: r.forcedTradeAt }),
        ),
      ),
    );
    body.replaceChildren(...parts);
  }

  // --- Bündnisse ---

  /** Pakt (laufend oder kommend) zwischen mir und other. */
  private pactWith(other: string | undefined): Pact | undefined {
    const me = this.playerId();
    if (!other || other === me) return undefined;
    return (this.view.pacts ?? []).find((p) => (p.a === me && p.b === other) || (p.b === me && p.a === other));
  }

  /** Gilt in der laufenden Runde ein Pakt zwischen mir und other? */
  private pactActiveWith(other: string | undefined): boolean {
    const p = this.pactWith(other);
    return !!p && p.since <= this.view.round && this.view.round <= p.until;
  }

  /** Bricht ein Angriff auf dieses Gebiet einen Pakt? */
  private breaksPact(territory: string): boolean {
    const owner = this.owner(territory);
    return owner !== this.playerId() && this.pactActiveWith(owner);
  }

  private breakWarning(territory: string): string {
    return t('{name} ist dein Paktpartner. Ein Angriff bricht den Pakt, und alle sehen es.', { name: this.playerName(this.owner(territory)) });
  }

  /** Laufzeit eines Pakts als Text, auf Wunsch als Pakt mit mir. */
  private pactSpan(p: Pact, withMe = false): string {
    const span = p.since > this.view.round ? t('Runde {a} bis {b}', { a: p.since, b: p.until }) : p.until === this.view.round ? t('nur noch diese Runde') : t('bis Runde {n}', { n: p.until });
    return withMe ? t('Pakt mit dir: {span}', { span }) : span;
  }

  /** Hinweis in der Rundenanzeige, wenn ein Pakt geschlossen wird oder mir einer angeboten wird. */
  private notePacts(): void {
    const me = this.playerId();
    const id = (p: Pact) => `${p.a}|${p.b}|${p.since}`;
    const pacts = new Map((this.view.pacts ?? []).map((p) => [id(p), p]));
    const incoming = (this.view.you?.offers ?? []).filter((o) => o.to === me);
    const offers = new Set(incoming.map((o) => o.from));
    if (this.knownPacts) {
      const fresh = (this.view.pacts ?? []).find((p) => !this.knownPacts!.has(id(p)));
      const offer = incoming.find((o) => !this.knownOffers.has(o.from));
      if (fresh) this.narrate('pact', { a: this.playerName(fresh.a), b: this.playerName(fresh.b) });
      else if (offer) this.note(t('{name} bietet dir einen Waffenstillstand für {n} Runden an (Taste B).', { name: this.playerName(offer.from), n: offer.rounds }));
      else this.notePactEnd(pacts);
    }
    this.knownPacts = pacts;
    this.knownOffers = offers;
  }

  /** Hinweis, wenn mein Partner den Pakt beenden möchte oder wir ihn einvernehmlich beendet haben. */
  private notePactEnd(pacts: Map<string, Pact>): void {
    const me = this.playerId();
    for (const [id, old] of this.knownPacts!) {
      if (old.a !== me && old.b !== me) continue;
      const other = old.a === me ? old.b : old.a;
      const name = this.playerName(other);
      const now = pacts.get(id);
      if (now?.endBy === other && old.endBy !== other) this.note(t('{name} möchte euren Pakt beenden (Taste B).', { name }));
      else if (now && now.until < old.until) this.note(t('Euer Pakt mit {name} endet einvernehmlich nach dieser Runde.', { name }));
      else if (!now && old.until >= this.view.round && !this.player(other)?.eliminated && !this.me()?.eliminated && !this.brokenNow(me, other))
        this.note(t('Euer Pakt mit {name} ist einvernehmlich beendet.', { name }));
    }
  }

  /** Wurde der Pakt zwischen a und b in dieser Runde gebrochen? */
  private brokenNow(a: string, b: string): boolean {
    return (this.view.breaches ?? []).some((x) => x.round === this.view.round && ((x.player === a && x.victim === b) || (x.player === b && x.victim === a)));
  }

  /** Zeigt einen Text in der Rundenanzeige, ohne Sprecher. */
  private note(text: string): void {
    const el = document.getElementById('g-narrator');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }

  /** Fenster Bündnisse: Angebote, laufende Pakte, neues Angebot und alle Paktbrüche. */
  private renderPacts(): void {
    const body = document.getElementById('g-pacts');
    const win = this.windows[2];
    if (!body || !win || !this.view) return;
    // Im Admin-Panel abgeschaltet: kein Bündnisfenster
    win.root.hidden = !!this.view.rules.noPacts;
    if (this.view.rules.noPacts) return;
    const me = this.playerId();
    const you = this.view.you;
    const offers = you?.offers ?? [];
    const incoming = offers.filter((o) => o.to === me);
    const outgoing = offers.filter((o) => o.from === me);
    const pacts = this.view.pacts ?? [];
    const breaches = this.view.breaches ?? [];
    const canAct = !!you && !this.me()?.eliminated && this.view.phase !== 'finished';
    const candidates = canAct ? this.view.players.filter((p) => p.id !== me && !p.eliminated && !this.allied(p.id) && !this.pactWith(p.id) && !outgoing.some((o) => o.to === p.id)) : [];
    if (!candidates.some((p) => p.id === this.pactTo)) this.pactTo = candidates[0]?.id ?? '';
    const secret = !!this.view.rules.secretPacts;
    const mine = pacts.filter((p) => p.a === me || p.b === me);
    const partner = (p: Pact) => (p.a === me ? p.b : p.a);
    const now = this.view.phase === 'placement' || this.view.phase === 'reinforce';
    // Vor der Planung endet ein Pakt sofort, sonst erst mit der Runde (wie im Server).
    const endsNow = (p: Pact) => now || p.since > this.view.round;
    const canEnd = (p: Pact) => canAct && (endsNow(p) || p.until > this.view.round);
    const endAsked = mine.filter((p) => canEnd(p) && p.endBy === partner(p));
    const asked = incoming.length + endAsked.length;
    const askedText = endAsked.length ? tn(asked, '{n} Anfrage', '{n} Anfragen') : tn(asked, '{n} Angebot', '{n} Angebote');
    win.setBadge(asked ? askedText : mine.length ? String(mine.length) : '', asked > 0);

    // Nur neu bauen, wenn sich etwas ändert, sonst schließt eine offene Auswahl.
    const key = JSON.stringify([this.view.round, this.view.phase, canAct, offers, pacts, breaches, candidates.map((p) => p.id), this.pactTo, this.pactRounds, this.view.players.map((p) => p.name)]);
    if (key === this.pactsKey) return;
    this.pactsKey = key;

    const name = (id: string) => {
      const p = this.player(id);
      return h('b', { style: `color: ${colorById(p?.color ?? '')?.hex ?? 'inherit'}` }, p?.name ?? '—');
    };
    const send = (action: 'offer' | 'accept' | 'decline' | 'withdraw' | 'end' | 'keep', to: string, rounds?: number) => this.conn.send({ t: 'pact', action, to, rounds });
    const parts: (HTMLElement | string)[] = [];
    for (const o of incoming) {
      parts.push(
        h(
          'div',
          { class: 'pact-offer' },
          h('p', {}, ...tNodes(o.rounds === 1 ? '{name} bietet dir einen Waffenstillstand für 1 Runde an.' : '{name} bietet dir einen Waffenstillstand für {n} Runden an.', { name: name(o.from), n: o.rounds })),
          h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => send('accept', o.from) }, t('Annehmen')), h('button', { onclick: () => send('decline', o.from) }, t('Ablehnen'))),
        ),
      );
    }
    for (const p of endAsked) {
      const other = partner(p);
      parts.push(
        h(
          'div',
          { class: 'pact-offer pact-end' },
          h('p', {}, ...tNodes(endsNow(p) ? '{name} möchte euren Pakt beenden. Stimmst du zu, endet er sofort.' : '{name} möchte euren Pakt beenden. Stimmst du zu, endet er nach dieser Runde.', { name: name(other) })),
          h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => send('end', other) }, t('Zustimmen')), h('button', { onclick: () => send('keep', other) }, t('Ablehnen'))),
        ),
      );
    }
    const endButton = (p: Pact) =>
      mine.includes(p) && canEnd(p) && !p.endBy
        ? h('button', { title: t('Schlägt deinem Partner vor, den Pakt zu beenden. Er endet nur, wenn beide zustimmen.'), onclick: () => send('end', partner(p)) }, t('Beenden'))
        : '';
    if (pacts.length) {
      parts.push(
        h(
          'ul',
          { class: 'pact-list' },
          ...pacts.map((p) => h('li', { class: mine.includes(p) ? 'mine' : '' }, h('span', {}, linkIcon(), ' ', name(p.a), ' & ', name(p.b), h('span', { class: 'hint' }, ` · ${this.pactSpan(p)}`)), endButton(p))),
        ),
      );
    } else {
      parts.push(h('p', { class: 'hint' }, secret ? t('Du hast keine Pakte.') : t('Noch keine Pakte.')));
    }
    if (secret && this.view.phase !== 'finished') parts.push(h('p', { class: 'hint pact-secret' }, t('Geheime Bündnisse: Pakte anderer Feldherren siehst du erst, wenn einer gebrochen wird.')));
    for (const o of outgoing) {
      parts.push(h('div', { class: 'row pact-out' }, h('span', {}, ...tNodes('Angebot an {name}: {n} Runden, wartet …', { name: name(o.to), n: o.rounds })), h('button', { onclick: () => send('withdraw', o.to) }, t('Zurückziehen'))));
    }
    for (const p of mine.filter((p) => canEnd(p) && p.endBy === me)) {
      parts.push(h('div', { class: 'row pact-out' }, h('span', {}, ...tNodes('Vorschlag an {name}: Pakt beenden, wartet …', { name: name(partner(p)) })), h('button', { onclick: () => send('keep', partner(p)) }, t('Zurückziehen'))));
    }
    if (canAct && candidates.length) {
      const who = h('select', { 'aria-label': t('Feldherr'), onchange: (e: Event) => (this.pactTo = (e.target as HTMLSelectElement).value) }, ...candidates.map((p) => h('option', { value: p.id, selected: p.id === this.pactTo }, p.name)));
      const rounds = h(
        'select',
        { 'aria-label': t('Laufzeit'), onchange: (e: Event) => (this.pactRounds = Number((e.target as HTMLSelectElement).value)) },
        ...Array.from({ length: 10 }, (_, i) => i + 1).map((n) => h('option', { value: String(n), selected: n === this.pactRounds }, n === 1 ? t('1 Runde') : t('{n} Runden', { n }))),
      );
      parts.push(
        h(
          'form',
          { class: 'row pact-form', onsubmit: (e: Event) => { e.preventDefault(); if (this.pactTo) send('offer', this.pactTo, this.pactRounds); } },
          who,
          rounds,
          h('button', { type: 'submit', class: 'primary' }, t('Pakt anbieten')),
        ),
      );
    }
    if (canAct) {
      const rule = secret
        ? now
          ? t('Ein Pakt gilt ab dieser Runde und bleibt geheim. Wer den Partner angreift, bricht ihn, und dann sehen es alle.')
          : t('Ein Pakt gilt ab der nächsten Runde und bleibt geheim. Wer den Partner angreift, bricht ihn, und dann sehen es alle.')
        : now
          ? t('Ein Pakt gilt ab dieser Runde. Wer den Partner angreift, bricht ihn, und alle sehen es.')
          : t('Ein Pakt gilt ab der nächsten Runde. Wer den Partner angreift, bricht ihn, und alle sehen es.');
      parts.push(h('p', { class: 'hint pact-rule' }, rule));
    }
    if (breaches.length) {
      parts.push(
        h('h3', {}, t('Gebrochene Pakte')),
        h('ul', { class: 'pact-breaches' }, ...breaches.map((b) => h('li', {}, breakIcon(), ' ', ...tNodes('Runde {r}: {a} bricht den Pakt mit {b} ({place}).', { r: b.round, a: name(b.player), b: name(b.victim), place: this.tName(b.target) })))),
      );
    }
    body.replaceChildren(...parts);
  }

  private ordersList(): HTMLElement {
    const items: HTMLElement[] = [];
    const remove = (label: string, fn: () => void) => h('button', { class: 'x', title: t('Entfernen'), 'aria-label': t('{what} entfernen', { what: label }), onclick: fn }, '×');
    for (const [id, n] of Object.entries(this.draft.reinforce ?? {})) {
      items.push(h('li', {}, `+${n} ${this.tName(id)}`, remove(t('Verstärkung'), () => {
        const next = { ...this.draft.reinforce };
        delete next[id];
        this.draft.reinforce = next;
        this.changed();
      })));
    }
    for (const [i, set] of (this.draft.trades ?? []).entries()) {
      items.push(h('li', {}, t('Kartentausch ({n} Karten)', { n: set.length }), remove(t('Kartentausch'), () => {
        this.draft.trades = (this.draft.trades ?? []).filter((_, j) => j !== i);
        const room = this.budget() - this.placed();
        if (room < 0) this.draft.reinforce = {};
        this.changed();
      })));
    }
    const breach = (to: string) => (this.breaksPact(to) ? h('span', { class: 'pact-warn', title: this.breakWarning(to) }, ' ', breakIcon(), t('bricht den Pakt')) : '');
    for (const a of this.draft.attacks ?? []) items.push(h('li', { class: 'o-attack' }, t('Angriff {a} → {b}: {n}', { a: this.tName(a.from), b: this.tName(a.to), n: a.armies }), breach(a.to), remove(t('Angriff'), () => this.removeAttack(a))));
    for (const s of this.draft.surges ?? []) {
      items.push(h('li', { class: 'o-surge' }, t('Vorstoß {a} → {b}: bis {n}', { a: this.tName(s.from), b: this.tName(s.to), n: s.armies }), breach(s.to), remove(t('Vorstoß'), () => {
        this.draft.surges = (this.draft.surges ?? []).filter((x) => x !== s);
        this.changed();
      })));
    }
    const m = this.draft.move;
    if (m) items.push(h('li', { class: 'o-move' }, t('Verschieben {a} → {b}: {n}', { a: this.tName(m.from), b: this.tName(m.to), n: m.armies }), remove(t('Verschieben'), () => {
      this.draft.move = null;
      this.changed();
    })));
    const empty = this.isPlacing()
      ? t('Noch keine Befehle. Nicht gesetzte Armeen werden am Ende zufällig verteilt.')
      : this.view.phase === 'move'
        ? t('Noch nichts verschoben. Ohne Befehl bleiben alle Truppen stehen.')
        : t('Noch keine Befehle. Ohne Befehle greifst du in dieser Runde nicht an.');
    return h('ul', { class: 'orders' }, ...(items.length > 0 ? items : [h('li', { class: 'hint' }, empty)]));
  }
}

/** Kettenglied: Zeichen für einen Pakt. */
function linkIcon(): SVGSVGElement {
  return icon('pact-icon', '<path d="M6.5 9.5l3-3" /><path d="M7.8 4.2l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7l-1.1 1.1" /><path d="M8.2 11.8l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7l1.1-1.1" />');
}

/** Gesprengtes Kettenglied: Zeichen für einen gebrochenen Pakt. */
function breakIcon(): SVGSVGElement {
  return icon('breach-icon', '<path d="M7.8 4.2l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7l-1.1 1.1" /><path d="M8.2 11.8l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7l1.1-1.1" /><path d="M6 2.5v1.5M2.5 6h1.5M10 13.5V12M13.5 10H12" />');
}

function icon(cls: string, paths: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', `icon ${cls}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = paths;
  return svg;
}
