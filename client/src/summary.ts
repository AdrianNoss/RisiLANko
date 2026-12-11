import { colorById, teamName } from './constants.ts';
import { h } from './dom.ts';
import { t } from './i18n.ts';
import { RAMBO_EXPLAINED, openLeaderboard } from './leaderboard.ts';
import type { GameView, Rambo, RoundStats } from './protocol.ts';

/**
 * Auswertung nach Partieende: Rangliste als Tabelle, Verlauf von Gebieten,
 * Armeen und Nachschub je Runde als Linien, Kampfbilanz als Balken. Alle
 * sehen dasselbe. Farben sind die Spielerfarben; weil einige davon ähnlich
 * sind, trägt jede Linie zusätzlich das Wappen-Kürzel und der Name steht in
 * Legende, Tooltip und Tabelle.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

interface Series {
  id: string;
  name: string;
  color: string;
  crest: string;
  values: number[];
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, ...children: Node[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

function text(x: number, y: number, s: string, cls: string, anchor = 'start'): SVGTextElement {
  const el = svg('text', { x, y, class: cls, 'text-anchor': anchor });
  el.textContent = s;
  return el;
}

/** Runde Achsenschritte: 1, 2, 5, 10, 20, 50 … */
function niceStep(max: number, ticks: number): number {
  const raw = Math.max(1, max / ticks);
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const f of [1, 2, 5, 10]) if (f * mag >= raw) return f * mag;
  return 10 * mag;
}

/** Linienverlauf über die Runden mit Fadenkreuz-Tooltip und Hervorhebung per Legende. */
function lineChart(title: string, rounds: number[], series: Series[]): HTMLElement {
  const W = 520;
  const H = 230;
  const m = { l: 40, r: series.length <= 4 ? 96 : 16, t: 12, b: 28 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const maxV = Math.max(1, ...series.flatMap((s) => s.values));
  const step = niceStep(maxV, 5);
  const top = Math.ceil(maxV / step) * step;
  const last = Math.max(1, rounds.length - 1);
  const x = (i: number) => m.l + (i / last) * iw;
  const y = (v: number) => m.t + ih - (v / top) * ih;

  const grid = svg('g', { class: 'sum-grid' });
  for (let v = 0; v <= top; v += step) {
    grid.append(svg('line', { x1: m.l, x2: m.l + iw, y1: y(v), y2: y(v) }), text(m.l - 6, y(v) + 4, String(v), 'sum-axis', 'end'));
  }
  const xStep = niceStep(last, 8);
  for (let i = 0; i <= last; i += xStep) grid.append(text(x(i), H - 8, String(rounds[i] ?? i), 'sum-axis', 'middle'));

  const lines = series.map((s) => {
    const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const g = svg('g', { class: 'sum-series', 'data-id': s.id }, svg('path', { d, stroke: s.color, class: 'sum-line' }));
    // Endpunkt mit Wappen-Kürzel als zweites Merkmal neben der Farbe.
    const li = s.values.length - 1;
    g.append(svg('circle', { cx: x(li), cy: y(s.values[li] ?? 0), r: 7, fill: s.color, class: 'sum-dot' }), text(x(li), y(s.values[li] ?? 0) + 3.5, s.crest, 'sum-dot-label', 'middle'));
    return g;
  });

  // Namen am Linienende, nur bei wenigen Spielern; Überlappungen werden auseinandergeschoben.
  const ends = svg('g', { class: 'sum-ends' });
  if (series.length <= 4) {
    const placed = series.map((s) => ({ s, y: y(s.values.at(-1) ?? 0) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < placed.length; i++) placed[i]!.y = Math.max(placed[i]!.y, placed[i - 1]!.y + 14);
    for (const p of placed) ends.append(text(m.l + iw + 12, p.y + 4, p.s.name, 'sum-end-label'));
  }

  const hair = svg('line', { class: 'sum-hair', y1: m.t, y2: m.t + ih, x1: 0, x2: 0, visibility: 'hidden' });
  const hit = svg('rect', { x: m.l, y: m.t, width: iw, height: ih, class: 'sum-hit', tabindex: 0 });
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'sum-svg', role: 'img', 'aria-label': title }, grid, ...lines, ends, hair, hit);
  const tip = h('div', { class: 'sum-tip', hidden: true });
  const wrap = h('div', { class: 'sum-plot' }, chart, tip);

  const show = (i: number) => {
    i = Math.max(0, Math.min(last, i));
    hair.setAttribute('x1', String(x(i)));
    hair.setAttribute('x2', String(x(i)));
    hair.setAttribute('visibility', 'visible');
    const rows = [...series].sort((a, b) => (b.values[i] ?? 0) - (a.values[i] ?? 0));
    tip.replaceChildren(
      h('div', { class: 'sum-tip-head' }, rounds[i] ? t('Runde {n}', { n: rounds[i]! }) : t('Start')),
      ...rows.map((s) => h('div', { class: 'sum-tip-row' }, h('span', { class: 'sum-key', style: `background:${s.color}` }), h('b', {}, String(s.values[i] ?? 0)), ' ', s.name)),
    );
    tip.hidden = false;
    const rect = chart.getBoundingClientRect();
    const px = (x(i) / W) * rect.width;
    tip.style.left = `${px > rect.width / 2 ? px - tip.offsetWidth - 12 : px + 12}px`;
  };
  let current = last;
  hit.addEventListener('pointermove', (e) => {
    const rect = chart.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    current = Math.round(((vx - m.l) / iw) * last);
    show(current);
  });
  hit.addEventListener('pointerleave', () => {
    tip.hidden = true;
    hair.setAttribute('visibility', 'hidden');
  });
  hit.addEventListener('focus', () => show(current));
  hit.addEventListener('blur', () => (tip.hidden = true));
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(--current < 0 ? (current = 0) : current);
    if (e.key === 'ArrowRight') show(++current > last ? (current = last) : current);
  });

  return h('figure', { class: 'sum-chart' }, h('figcaption', {}, title), wrap);
}

/** Waagrechte Balken je Spieler, absteigend, Wert am Balkenende. */
function barChart(title: string, series: { name: string; color: string; crest: string; value: number }[]): HTMLElement {
  const max = Math.max(1, ...series.map((s) => s.value));
  const rows = [...series].sort((a, b) => b.value - a.value);
  return h(
    'figure',
    { class: 'sum-chart sum-bars' },
    h('figcaption', {}, title),
    h(
      'div',
      { class: 'sum-bar-list' },
      ...rows.map((s) =>
        h(
          'div',
          { class: 'sum-bar-row', title: `${s.name}: ${s.value}` },
          h('span', { class: 'sum-bar-name' }, h('span', { class: 'sum-crest', style: `background:${s.color}` }, s.crest), s.name),
          h('span', { class: 'sum-bar-track' }, h('span', { class: 'sum-bar', style: `width:${(s.value / max) * 100}%;background:${s.color}` })),
          h('span', { class: 'sum-bar-value' }, String(s.value)),
        ),
      ),
    ),
  );
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Rambos der Partie, der beste zuerst; der beste trägt den Titel „Rambo der Partie“. */
function ramboSection(rambos: Rambo[], who: (id: string) => { name: string; color: string; crest: string }, place: (id: string) => string): HTMLElement {
  const list = [...rambos].sort((a, b) => b.kills - a.kills || a.round - b.round);
  const top = list[0]?.kills ?? 0;
  return h(
    'section',
    { class: 'sum-rambos' },
    h('h3', {}, t('Rambos dieser Partie')),
    h('p', { class: 'hint' }, RAMBO_EXPLAINED()),
    list.length === 0
      ? h('p', { class: 'hint' }, t('Diesmal hat keine Armee allein drei Gegner besiegt.'))
      : h(
          'ol',
          { class: 'sum-rambo-list' },
          ...list.slice(0, 8).map((r) => {
            const p = who(r.player);
            return h(
              'li',
              { class: r.kills === top ? 'top' : '' },
              h('span', { class: 'sum-crest', style: `background:${p.color}` }, p.crest),
              h('b', {}, p.name),
              r.kills === top ? h('small', { class: 'sum-badge' }, t('Rambo der Partie')) : '',
              h(
                'span',
                { class: 'sum-rambo-text' },
                t('{n} Gegner besiegt in {where}, Runde {r}', { n: r.kills, where: place(r.territory), r: r.round }),
                ' · ',
                r.fell ? t('dann gefallen') : t('steht noch'),
              ),
            );
          }),
        ),
  );
}

/** Baut den Inhalt der Auswertung. place liefert den Gebietsnamen zu einer ID. */
export function summaryContent(view: GameView, place: (id: string) => string = (id) => id): HTMLElement {
  const history: RoundStats[] = view.history ?? [];
  const rounds = history.map((r) => r.round);
  const winners = new Set(view.winners?.length ? view.winners : view.winner ? [view.winner] : []);
  const players = view.players.map((p, i) => {
    const c = colorById(p.color);
    const col = (key: keyof Omit<RoundStats, 'round'>) => history.map((r) => r[key][i] ?? 0);
    return {
      p,
      color: c?.hex ?? '#888',
      crest: c?.crest.slice(0, 1) ?? '?',
      territories: col('territories'),
      armies: col('armies'),
      income: col('income'),
      losses: sum(col('losses')),
      kills: sum(col('kills')),
      conquered: sum(col('conquered')),
      lost: sum(col('lost')),
      rambos: (view.rambos ?? []).filter((r) => r.player === p.id).length,
      // Ausgeschieden in Runde: erste Runde mit 0 Gebieten.
      out: history.find((r) => (r.territories[i] ?? 0) === 0)?.round ?? 0,
    };
  });
  // Rangliste: Sieger zuerst, dann wer länger durchhielt, dann mehr Gebiete.
  const survived = (x: { out: number }) => x.out || Number.MAX_SAFE_INTEGER;
  const ranked = [...players].sort(
    (a, b) =>
      Number(winners.has(b.p.id)) - Number(winners.has(a.p.id)) ||
      survived(b) - survived(a) ||
      (b.territories.at(-1) ?? 0) - (a.territories.at(-1) ?? 0) ||
      b.kills - a.kills,
  );
  const series = (key: 'territories' | 'armies' | 'income'): Series[] =>
    players.map((x) => ({ id: x.p.id, name: x.p.name, color: x.color, crest: x.crest, values: x[key] }));
  const bars = (key: 'kills' | 'losses' | 'conquered') => players.map((x) => ({ name: x.p.name, color: x.color, crest: x.crest, value: x[key] }));

  const legend = h(
    'div',
    { class: 'sum-legend', role: 'list' },
    ...players.map((x) =>
      h(
        'button',
        { type: 'button', class: 'sum-legend-item', role: 'listitem', 'data-id': x.p.id },
        h('span', { class: 'sum-crest', style: `background:${x.color}` }, x.crest),
        x.p.name,
      ),
    ),
  );

  const table = h(
    'table',
    { class: 'sum-table' },
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', {}, '#'),
        h('th', {}, t('Feldherr')),
        h('th', {}, t('Gebiete am Ende')),
        h('th', {}, t('Höchststand')),
        h('th', {}, t('Armeen am Ende')),
        h('th', {}, t('Armeen vernichtet')),
        h('th', {}, t('Armeen verloren')),
        h('th', {}, t('Gebiete erobert')),
        h('th', {}, t('Gebiete verloren')),
        h('th', {}, t('Rambos')),
      ),
    ),
    h(
      'tbody',
      {},
      ...ranked.map((x, i) =>
        h(
          'tr',
          { class: winners.has(x.p.id) ? 'winner' : '' },
          h('td', {}, String(i + 1)),
          h(
            'td',
            {},
            h(
              'span',
              { class: 'sum-who' },
            h('span', { class: 'sum-crest', style: `background:${x.color}` }, x.crest),
            x.p.name,
            x.p.team && view.variant?.teams ? h('small', {}, ' ', teamName(x.p.team)) : '',
              winners.has(x.p.id) ? h('small', { class: 'sum-badge' }, t('Sieg')) : x.out ? h('small', {}, ' ', t('raus in Runde {n}', { n: x.out })) : '',
            ),
          ),
          h('td', {}, String(x.territories.at(-1) ?? 0)),
          h('td', {}, String(Math.max(0, ...x.territories))),
          h('td', {}, String(x.armies.at(-1) ?? 0)),
          h('td', {}, String(x.kills)),
          h('td', {}, String(x.losses)),
          h('td', {}, String(x.conquered)),
          h('td', {}, String(x.lost)),
          h('td', {}, String(x.rambos)),
        ),
      ),
    ),
  );

  const body = h(
    'div',
    { class: 'sum-body' },
    h('p', { class: 'hint' }, t('{n} Runden. Fahre über die Linien für die Werte jeder Runde, ein Klick auf einen Namen hebt den Feldherrn hervor.', { n: view.round })),
    table,
    ramboSection(view.rambos ?? [], (id) => {
      const x = players.find((y) => y.p.id === id);
      return { name: x?.p.name ?? '?', color: x?.color ?? '#888', crest: x?.crest ?? '?' };
    }, place),
    legend,
    h(
      'div',
      { class: 'sum-grid-charts sum-lines' },
      lineChart(t('Gebiete je Runde'), rounds, series('territories')),
      lineChart(t('Armeen auf der Karte je Runde'), rounds, series('armies')),
      lineChart(t('Nachschub je Runde'), rounds, series('income')),
    ),
    h(
      'div',
      { class: 'sum-grid-charts' },
      barChart(t('Vernichtete gegnerische Armeen'), bars('kills')),
      barChart(t('Verlorene Armeen'), bars('losses')),
      barChart(t('Eroberte Gebiete'), bars('conquered')),
    ),
  );

  // Hervorheben: Klick auf einen Namen dimmt alle anderen Linien und Balken.
  let focus = '';
  legend.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('.sum-legend-item')?.dataset.id ?? '';
    focus = focus === id ? '' : id;
    body.classList.toggle('sum-focused', !!focus);
    body.querySelectorAll<SVGElement>('.sum-series').forEach((g) => g.classList.toggle('on', g.dataset.id === focus));
    legend.querySelectorAll<HTMLElement>('.sum-legend-item').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === focus)));
  });
  return body;
}

let dialog: HTMLDialogElement | null = null;

/** Öffnet die Auswertung als großen Dialog über dem Spiel. */
export function openSummary(view: GameView, place?: (id: string) => string): void {
  dialog?.remove();
  const d = h(
    'dialog',
    { class: 'summary-dialog', 'aria-labelledby': 'summary-title' },
    h(
      'form',
      { method: 'dialog' },
      h('div', { class: 'sum-head' }, h('h2', { id: 'summary-title', tabindex: '-1', autofocus: true }, t('Auswertung der Partie')), h('button', { type: 'submit', class: 'icon-btn', 'aria-label': t('Schließen') }, '×')),
      summaryContent(view, place),
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { type: 'button', onclick: () => void openLeaderboard(view.players.map((p) => p.name)) }, t('Rangliste des Abends')),
        h('button', { type: 'submit', class: 'primary' }, t('Schließen')),
      ),
    ),
  );
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  dialog = d;
  d.showModal();
}

/** Schließt die Auswertung, z. B. beim Wechsel zurück in die Lobby. */
export function closeSummary(): void {
  dialog?.remove();
  dialog = null;
}
