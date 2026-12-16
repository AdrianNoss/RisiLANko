import { h } from './dom.ts';
import { lang, t, tn } from './i18n.ts';
import type { FameEntry, HallOfFame, Leaderboard, LeaderEntry } from './protocol.ts';

/**
 * Rangliste des Abends: alle Partien seit dem letzten Zurücksetzen im
 * Admin-Panel, Feldherren am Namen erkannt. Dazu Titel wie „Rambo des
 * Abends“. Wird auf der Startseite und nach jeder Partie gezeigt.
 */

export const RAMBO_EXPLAINED = (): string => t('Ein Rambo ist eine einzelne Armee, die mindestens fünf Gegner besiegt, bevor sie selbst fällt.');

export interface Title {
  key: string;
  icon: string;
  title: string;
  /** Alle Feldherren mit dem Bestwert (Gleichstand) */
  names: string[];
  detail: string;
}

/** Alle mit dem höchsten Wert, nur wenn der Wert mindestens min ist. */
function best<E extends { name: string }>(players: E[], value: (e: E) => number, min = 1): { names: string[]; value: number; first?: E } {
  const top = Math.max(0, ...players.map(value));
  if (top < min) return { names: [], value: 0 };
  const all = players.filter((e) => value(e) === top);
  return { names: all.map((e) => e.name), value: top, first: all[0] };
}

function ramboWhere(e: LeaderEntry | FameEntry): string {
  return (lang() === 'en' && e.bestRamboWhereEn) || e.bestRamboWhere || '';
}

/** Titel des Abends; Titel ohne Träger fallen weg. */
export function titles(lb: Leaderboard): Title[] {
  const p = lb.players;
  const out: Title[] = [];
  const rambo = best(p, (e) => e.bestRambo, 3);
  if (rambo.first) {
    const where = ramboWhere(rambo.first);
    out.push({
      key: 'rambo',
      icon: '🎖',
      title: t('Rambo des Abends'),
      names: rambo.names,
      detail:
        rambo.names.length === 1 && where
          ? t('Eine Armee allein besiegte {n} Gegner in {where}.', { n: rambo.value, where })
          : t('Eine Armee allein besiegte {n} Gegner.', { n: rambo.value }),
    });
  }
  const wins = best(p, (e) => e.wins);
  if (wins.first) out.push({ key: 'wins', icon: '👑', title: t('Feldherr des Abends'), names: wins.names, detail: tn(wins.value, '{n} Sieg', '{n} Siege') });
  const conq = best(p, (e) => e.conquered);
  if (conq.first) out.push({ key: 'conquered', icon: '⚑', title: t('Eroberer des Abends'), names: conq.names, detail: tn(conq.value, '{n} Gebiet erobert', '{n} Gebiete erobert') });
  const elim = best(p, (e) => e.eliminated);
  if (elim.first) out.push({ key: 'eliminated', icon: '⚔', title: t('Scharfrichter des Abends'), names: elim.names, detail: tn(elim.value, '{n} Feldherr ausgeschaltet', '{n} Feldherren ausgeschaltet') });
  const losses = best(p, (e) => e.losses);
  if (losses.first) out.push({ key: 'losses', icon: '🕯', title: t('Pechvogel des Abends'), names: losses.names, detail: tn(losses.value, '{n} Armee verloren', '{n} Armeen verloren') });
  return out;
}

/** Reihenfolge der Rangliste: Siege, dann Eroberungen, dann vernichtete Armeen. */
export function ranked(lb: Leaderboard): LeaderEntry[] {
  return [...lb.players].sort((a, b) => b.wins - a.wins || b.conquered - a.conquered || b.kills - a.kills || a.name.localeCompare(b.name));
}

function titleCards(list: Title[]): HTMLElement {
  return h(
    'div',
    { class: 'lb-titles' },
    ...list.map((x) =>
      h(
        'div',
        { class: `lb-title lb-${x.key}` },
        h('span', { class: 'lb-icon', 'aria-hidden': 'true' }, x.icon),
        h('span', { class: 'lb-title-name' }, x.title),
        h('b', { class: 'lb-holder' }, x.names.join(', ')),
        h('span', { class: 'lb-detail' }, x.detail),
      ),
    ),
  );
}

/** Inhalt der Rangliste. compact: ohne Spalten für Verluste und Partien. */
export function leaderboardContent(lb: Leaderboard, opts: { compact?: boolean; highlight?: string[] } = {}): HTMLElement {
  if (!lb.games) {
    return h('div', { class: 'lb-body' }, h('p', { class: 'hint' }, t('Noch keine Partie entschieden. Nach jeder Partie landen hier Siege, Eroberungen und Titel.')), h('p', { class: 'hint lb-explain' }, RAMBO_EXPLAINED()));
  }
  const mark = new Set((opts.highlight ?? []).map((n) => n.trim().toLowerCase()));
  const compact = !!opts.compact;
  const cols: [string, (e: LeaderEntry) => string][] = [
    ...(!compact ? ([[t('Partien'), (e) => String(e.games)]] as [string, (e: LeaderEntry) => string][]) : []),
    [t('Siege'), (e) => String(e.wins)],
    [t('Gebiete erobert'), (e) => String(e.conquered)],
    [t('Armeen vernichtet'), (e) => String(e.kills)],
    ...(!compact
      ? ([
          [t('Armeen verloren'), (e) => String(e.losses)],
          [t('Feldherren ausgeschaltet'), (e) => String(e.eliminated)],
        ] as [string, (e: LeaderEntry) => string][])
      : []),
    [t('Rambos'), (e) => String(e.rambos)],
    [t('Bester Rambo'), (e) => (e.bestRambo ? t('{n} Gegner', { n: e.bestRambo }) : '–')],
  ];
  const table = h(
    'table',
    { class: 'sum-table lb-table' },
    h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, t('Feldherr')), ...cols.map(([label]) => h('th', {}, label)))),
    h(
      'tbody',
      {},
      ...ranked(lb).map((e, i) =>
        h('tr', { class: mark.has(e.name.trim().toLowerCase()) ? 'lb-me' : '' }, h('td', {}, String(i + 1)), h('td', {}, e.name), ...cols.map(([, get]) => h('td', {}, get(e)))),
      ),
    ),
  );
  return h(
    'div',
    { class: 'lb-body' },
    h('p', { class: 'hint' }, tn(lb.games, 'Bisher {n} entschiedene Partie heute Abend.', 'Bisher {n} entschiedene Partien heute Abend.')),
    titleCards(titles(lb)),
    h('div', { class: 'lb-scroll' }, table),
    h('p', { class: 'hint lb-explain' }, RAMBO_EXPLAINED()),
  );
}

export async function fetchLeaderboard(): Promise<Leaderboard> {
  const res = await fetch('/api/leaderboard');
  if (!res.ok) throw new Error(t('Server antwortet mit {n}.', { n: res.status }));
  return (await res.json()) as Leaderboard;
}

// ---- Ewige Bestenliste über alle Abende ----

function mapName(hf: HallOfFame, id: string): string {
  const m = hf.maps.find((x) => x.id === id);
  if (!m) return id;
  return (lang() === 'en' && m.nameEn) || m.name || id;
}

/** Karte, auf der der Feldherr am meisten gespielt hat (bei Gleichstand die insgesamt beliebtere). */
export function favoriteMap(hf: HallOfFame, e: FameEntry): string {
  const order = (id: string) => {
    const i = hf.maps.findIndex((m) => m.id === id);
    return i < 0 ? hf.maps.length : i;
  };
  const ids = Object.entries(e.maps ?? {}).sort(([a, x], [b, y]) => y - x || order(a) - order(b));
  return ids.length ? mapName(hf, ids[0]![0]) : '–';
}

/** Ehrentitel der ewigen Bestenliste; Titel ohne Träger fallen weg. */
export function hallTitles(hf: HallOfFame): Title[] {
  const p = hf.players;
  const out: Title[] = [];
  const wins = best(p, (e) => e.wins);
  if (wins.first) out.push({ key: 'wins', icon: '👑', title: t('Rekordsieger'), names: wins.names, detail: tn(wins.value, '{n} Sieg', '{n} Siege') });
  const ramboTitles = best(p, (e) => e.ramboTitles);
  if (ramboTitles.first) out.push({ key: 'rambo', icon: '🎖', title: t('Ewiger Rambo'), names: ramboTitles.names, detail: tn(ramboTitles.value, '{n}-mal Rambo des Abends', '{n}-mal Rambo des Abends') });
  const rambo = best(p, (e) => e.bestRambo);
  if (rambo.first) {
    const where = ramboWhere(rambo.first);
    out.push({
      key: 'bestrambo',
      icon: '💪',
      title: t('Bester Rambo aller Zeiten'),
      names: rambo.names,
      detail:
        rambo.names.length === 1 && where
          ? t('Eine Armee allein besiegte {n} Gegner in {where}.', { n: rambo.value, where })
          : t('Eine Armee allein besiegte {n} Gegner.', { n: rambo.value }),
    });
  }
  const regular = best(p, (e) => e.evenings, 2);
  if (regular.first) out.push({ key: 'evenings', icon: '🍺', title: t('Stammgast'), names: regular.names, detail: tn(regular.value, '{n} Abend dabei', '{n} Abende dabei') });
  const top = hf.maps[0];
  if (top) {
    const names = hf.maps.filter((m) => m.games === top.games).map((m) => mapName(hf, m.id));
    out.push({ key: 'map', icon: '🗺', title: t('Lieblingskarte'), names, detail: tn(top.games, '{n} Partie', '{n} Partien') });
  }
  return out;
}

/** Reihenfolge der ewigen Bestenliste: Siege, Feldherr-Titel, Rambo-Titel, Eroberungen. */
export function hallRanked(hf: HallOfFame): FameEntry[] {
  return [...hf.players].sort(
    (a, b) => b.wins - a.wins || b.generalTitles - a.generalTitles || b.ramboTitles - a.ramboTitles || b.conquered - a.conquered || a.name.localeCompare(b.name),
  );
}

function times(n: number): string {
  return n ? `${n}×` : '–';
}

/** Inhalt der ewigen Bestenliste. compact: ohne Partien, Siegquote und besten Rambo. */
export function hallContent(hf: HallOfFame, opts: { compact?: boolean; highlight?: string[] } = {}): HTMLElement {
  if (!hf.games) {
    return h('div', { class: 'lb-body' }, h('p', { class: 'hint' }, t('Noch keine Partie entschieden. Die ewige Bestenliste sammelt Siege, Rambo-Titel und Lieblingskarten über alle Abende, auch über „Neuer Abend“ hinweg.')));
  }
  const mark = new Set((opts.highlight ?? []).map((n) => n.trim().toLowerCase()));
  const compact = !!opts.compact;
  type Col = [string, (e: FameEntry) => string];
  const cols: Col[] = [
    [t('Abende'), (e) => String(e.evenings)],
    ...(!compact ? ([[t('Partien'), (e) => String(e.games)]] as Col[]) : []),
    [t('Siege'), (e) => String(e.wins)],
    ...(!compact ? ([[t('Siegquote'), (e) => (e.games ? `${Math.round((100 * e.wins) / e.games)} %` : '–')]] as Col[]) : []),
    [t('Feldherr des Abends'), (e) => times(e.generalTitles)],
    [t('Rambo des Abends'), (e) => times(e.ramboTitles)],
    [t('Rambos'), (e) => String(e.rambos)],
    ...(!compact ? ([[t('Bester Rambo'), (e) => (e.bestRambo ? t('{n} Gegner', { n: e.bestRambo }) : '–')]] as Col[]) : []),
    [t('Lieblingskarte'), (e) => favoriteMap(hf, e)],
  ];
  const table = h(
    'table',
    { class: 'sum-table lb-table' },
    h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, t('Feldherr')), ...cols.map(([label]) => h('th', {}, label)))),
    h(
      'tbody',
      {},
      ...hallRanked(hf).map((e, i) =>
        h('tr', { class: mark.has(e.name.trim().toLowerCase()) ? 'lb-me' : '' }, h('td', {}, String(i + 1)), h('td', {}, e.name), ...cols.map(([, get]) => h('td', {}, get(e)))),
      ),
    ),
  );
  const since = hf.since ? new Date(hf.since).toLocaleDateString(lang() === 'en' ? 'en-GB' : 'de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const count = t('{evenings} mit {games}', { evenings: tn(hf.evenings, '{n} Abend', '{n} Abende'), games: tn(hf.games, '{n} entschiedenen Partie', '{n} entschiedenen Partien') });
  return h(
    'div',
    { class: 'lb-body' },
    h('p', { class: 'hint' }, since ? t('Seit {date}: {count}.', { date: since, count }) : `${count}.`),
    titleCards(hallTitles(hf)),
    h('div', { class: 'lb-scroll' }, table),
    h('p', { class: 'hint lb-explain' }, t('Die Titel des laufenden Abends zählen schon mit. Feldherren werden am Namen erkannt.')),
  );
}

export async function fetchHallOfFame(): Promise<HallOfFame> {
  const res = await fetch('/api/halloffame');
  if (!res.ok) throw new Error(t('Server antwortet mit {n}.', { n: res.status }));
  return (await res.json()) as HallOfFame;
}

export type RankingTab = 'evening' | 'hall';

/**
 * Umschaltbare Rangliste: „Heute Abend“ oder „Ewige Bestenliste“. refresh()
 * zeichnet nur neu, wenn sich der Stand geändert hat.
 */
export function rankingView(opts: { compact?: boolean; highlight?: string[]; tab?: RankingTab } = {}): { el: HTMLElement; refresh: () => Promise<void> } {
  let tab: RankingTab = opts.tab ?? 'evening';
  let key = '';
  const body = h('div', { class: 'lb-view' });
  const tabs: [RankingTab, string][] = [
    ['evening', t('Heute Abend')],
    ['hall', t('Ewige Bestenliste')],
  ];
  const buttons = tabs.map(([v, label]) =>
    h('button', { type: 'button', class: 'segment', 'data-tab': v, 'aria-pressed': String(v === tab), onclick: () => select(v) }, label),
  );
  const refresh = async () => {
    const want = tab;
    try {
      if (want === 'evening') {
        const lb = await fetchLeaderboard();
        const k = `e/${lb.since ?? ''}/${lb.games}`;
        if (k !== key && tab === want) {
          key = k;
          body.replaceChildren(leaderboardContent(lb, opts));
        }
      } else {
        const hf = await fetchHallOfFame();
        const k = `h/${hf.since ?? ''}/${hf.games}/${hf.evenings}/${hf.players.reduce((n, e) => n + e.generalTitles + e.ramboTitles, 0)}`;
        if (k !== key && tab === want) {
          key = k;
          body.replaceChildren(hallContent(hf, opts));
        }
      }
    } catch (err) {
      if (!key && tab === want) body.replaceChildren(h('p', { class: 'error' }, (err as Error).message));
    }
  };
  const select = (v: RankingTab) => {
    if (v === tab) return;
    tab = v;
    key = '';
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === v)));
    void refresh();
  };
  const el = h('div', { class: 'lb-switch' }, h('div', { class: 'segments lb-tabs', role: 'group', 'aria-label': t('Rangliste') }, ...buttons), body);
  return { el, refresh };
}

let dialog: HTMLDialogElement | null = null;

/** Öffnet die Rangliste als Dialog, z. B. aus der Auswertung heraus. */
export async function openLeaderboard(highlight: string[] = []): Promise<void> {
  const view = rankingView({ highlight });
  await view.refresh();
  dialog?.remove();
  const d = h(
    'dialog',
    { class: 'summary-dialog lb-dialog', 'aria-labelledby': 'lb-title' },
    h(
      'form',
      { method: 'dialog' },
      h('div', { class: 'sum-head' }, h('h2', { id: 'lb-title', tabindex: '-1', autofocus: true }, t('Rangliste')), h('button', { type: 'submit', class: 'icon-btn', 'aria-label': t('Schließen') }, '×')),
      view.el,
      h('div', { class: 'dialog-actions' }, h('button', { type: 'submit', class: 'primary' }, t('Schließen'))),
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
