import { h } from './dom.ts';
import { lang, t, tn } from './i18n.ts';
import type { Leaderboard, LeaderEntry } from './protocol.ts';

/**
 * Rangliste des Abends: alle Partien seit dem letzten Zurücksetzen im
 * Admin-Panel, Feldherren am Namen erkannt. Dazu Titel wie „Rambo des
 * Abends“. Wird auf der Startseite und nach jeder Partie gezeigt.
 */

export const RAMBO_EXPLAINED = (): string => t('Ein Rambo ist eine einzelne Armee, die mindestens drei Gegner besiegt, bevor sie selbst fällt.');

export interface Title {
  key: string;
  icon: string;
  title: string;
  /** Alle Feldherren mit dem Bestwert (Gleichstand) */
  names: string[];
  detail: string;
}

/** Alle mit dem höchsten Wert, nur wenn der Wert mindestens min ist. */
function best(players: LeaderEntry[], value: (e: LeaderEntry) => number, min = 1): { names: string[]; value: number; first?: LeaderEntry } {
  const top = Math.max(0, ...players.map(value));
  if (top < min) return { names: [], value: 0 };
  const all = players.filter((e) => value(e) === top);
  return { names: all.map((e) => e.name), value: top, first: all[0] };
}

function ramboWhere(e: LeaderEntry): string {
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

let dialog: HTMLDialogElement | null = null;

/** Öffnet die Rangliste als Dialog, z. B. aus der Auswertung heraus. */
export async function openLeaderboard(highlight: string[] = []): Promise<void> {
  let body: HTMLElement;
  try {
    body = leaderboardContent(await fetchLeaderboard(), { highlight });
  } catch (err) {
    body = h('p', { class: 'error' }, (err as Error).message);
  }
  dialog?.remove();
  const d = h(
    'dialog',
    { class: 'summary-dialog lb-dialog', 'aria-labelledby': 'lb-title' },
    h(
      'form',
      { method: 'dialog' },
      h('div', { class: 'sum-head' }, h('h2', { id: 'lb-title', tabindex: '-1', autofocus: true }, t('Rangliste des Abends')), h('button', { type: 'submit', class: 'icon-btn', 'aria-label': t('Schließen') }, '×')),
      body,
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
