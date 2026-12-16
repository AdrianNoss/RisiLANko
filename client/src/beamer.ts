import { localName, t } from './i18n.ts';
import { colorById, teamName } from './constants.ts';
import { h } from './dom.ts';
import { sessionUrl } from './home.ts';
import { loadMapInto } from './mapview.ts';
import type { LobbyState, PublicPlayer, SessionInfo } from './protocol.ts';

/**
 * Beamer-Modus: /s/<id>?beamer zeigt eine laufende Partie für alle im Raum.
 * Der Beamer meldet sich nur als Zuschauer an (siehe Connection), sieht also
 * genau das, was alle sehen: keine Karten, keine geplanten Befehle, keine
 * geheimen Pakte und keine Missionen. Statt der Bedienleisten steht rechts
 * eine große Live-Rangliste.
 */
export const isBeamer = new URLSearchParams(location.search).has('beamer');

export function beamerUrl(sessionId: string): string {
  return `${sessionUrl(sessionId)}?beamer`;
}

/** Knopf in der App-Leiste: öffnet den Beamer in einem neuen Fenster. */
export function beamerButton(sessionId: string): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'text beamer-link', title: t('Zuschauer- und Beamer-Ansicht in neuem Fenster öffnen'), onclick: () => window.open(beamerUrl(sessionId), '_blank', 'noopener') },
    t('Beamer'),
  );
}

/**
 * Browser spielen Ton erst nach einem Klick ab, und Vollbild geht auch nur
 * per Klick. Der Startschirm holt beides mit einem Klick nach.
 */
export function beamerStart(onStart: () => void): HTMLElement {
  const overlay = h(
    'div',
    { class: 'beamer-start', role: 'dialog', 'aria-label': t('Beamer starten') },
    h(
      'div',
      { class: 'beamer-start-card panel' },
      h('h2', {}, t('Beamer-Ansicht')),
      h('p', {}, t('Zeigt die Partie für alle im Raum: große Karte, Kämpfe, Ansagen und Live-Rangliste. Geheimes wie Karten, geplante Angriffe, geheime Pakte und Missionen bleibt verborgen.')),
      h('button', { type: 'button', class: 'primary beamer-go' }, t('Vollbild mit Ton starten')),
      h('button', { type: 'button', class: 'text beamer-window' }, t('Im Fenster bleiben')),
    ),
  );
  const go = (full: boolean) => {
    if (full) void document.documentElement.requestFullscreen?.().catch(() => undefined);
    overlay.remove();
    onStart();
  };
  overlay.querySelector('.beamer-go')!.addEventListener('click', () => go(true));
  overlay.querySelector('.beamer-window')!.addEventListener('click', () => go(false));
  return overlay;
}

/** Ecke oben rechts: Vollbild umschalten (auch Taste F). */
export function beamerCorner(extra: HTMLElement[]): HTMLElement {
  const full = h('button', { type: 'button', class: 'icon-btn', title: t('Vollbild an/aus (F)'), 'aria-label': t('Vollbild an/aus') }, '⛶');
  full.addEventListener('click', toggleFullscreen);
  return h('div', { class: 'beamer-corner' }, ...extra, full);
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

document.addEventListener('keydown', (e) => {
  if (!isBeamer || e.key.toLowerCase() !== 'f' || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
  toggleFullscreen();
});

let lobbyMapId = '';

/** Vor der Partie: wie man beitritt, wer schon sitzt, welche Karte gespielt wird. */
export function renderBeamerLobby(main: HTMLElement, lobby: LobbyState | null, session: SessionInfo | null): void {
  let box = main.querySelector<HTMLElement>('.beamer-lobby');
  if (!box) {
    lobbyMapId = '';
    box = h('div', { class: 'beamer-lobby' }, h('section', { class: 'panel beamer-lobby-info' }), h('section', { class: 'panel beamer-lobby-map' }, h('h2', { class: 'beamer-map-title' }), h('div', { class: 'map', id: 'beamer-map' })));
    main.replaceChildren(box);
  }
  const info = box.querySelector<HTMLElement>('.beamer-lobby-info')!;
  if (!lobby || !session) {
    info.replaceChildren(h('p', { class: 'hint' }, t('Warte auf den Server …')));
    return;
  }
  const seated = lobby.seats.filter((s) => s !== null);
  info.replaceChildren(
    h('h2', {}, session.name),
    h('p', { class: 'beamer-join-label' }, t('Mitspielen:')),
    h('p', { class: 'beamer-join-url' }, sessionUrl(session.id)),
    h(
      'ol',
      { class: 'beamer-seats' },
      ...seated.map((s) => {
        const color = colorById(s!.color);
        return h(
          'li',
          { style: `--player: ${color?.hex ?? '#888'}` },
          h('span', { class: 'crest' }, color?.crest.slice(0, 1) ?? '?'),
          h('span', { class: 'beamer-seat-name' }, s!.name),
          lobby.variant.teams ? h('span', { class: 'beamer-seat-team' }, teamName(s!.team)) : '',
          h('span', { class: 'beamer-seat-state' }, s!.bot ? t('KI-Gegner') : !s!.connected ? t('getrennt') : s!.ready || s!.playerId === lobby.hostId ? t('bereit') : t('wählt …')),
        );
      }),
    ),
    h('p', { class: 'hint' }, seated.length ? t('{n} von {max} Plätzen besetzt. Die Partie beginnt, sobald der Gastgeber startet.', { n: seated.length, max: lobby.seats.length }) : t('Noch sitzt niemand. Die Partie beginnt, sobald der Gastgeber startet.')),
  );
  const current = lobby.maps.find((m) => m.id === lobby.mapId);
  box.querySelector('.beamer-map-title')!.textContent = current ? t('Karte: {name}', { name: localName(current) }) : t('Karte');
  if (lobby.mapId && lobby.mapId !== lobbyMapId) {
    lobbyMapId = lobby.mapId;
    void loadMapInto(box.querySelector<HTMLElement>('#beamer-map')!, lobby.mapId).catch(() => (lobbyMapId = ''));
  }
}

export type RankRow = PublicPlayer & { offline: boolean; continents: string[] };

/**
 * Live-Rangliste: sortiert nach Punkten (Rundenlimit), sonst nach Gebieten
 * und Armeen. Pfeile zeigen, wie viele Gebiete seit Rundenbeginn dazukamen.
 * Wer den Platz wechselt, gleitet an die neue Stelle.
 */
export class Ranking {
  readonly el = h('aside', { class: 'beamer-ranking panel', 'aria-label': t('Live-Rangliste') });
  /** Gebiete je Feldherr zu Beginn der Runde */
  private roundStart = new Map<string, number>();
  private round = -1;

  update(rows: RankRow[], opts: { round: number; rounds: boolean; teams: boolean; planning: boolean; finished: boolean; winners: string[]; pactWith: (id: string) => string }): void {
    if (opts.round !== this.round) {
      this.round = opts.round;
      this.roundStart = new Map(rows.map((r) => [r.id, r.territories]));
    }
    const sorted = [...rows].sort(
      (a, b) =>
        Number(a.eliminated) - Number(b.eliminated) ||
        (opts.rounds ? b.score - a.score : 0) ||
        b.territories - a.territories ||
        b.armies - a.armies ||
        a.name.localeCompare(b.name),
    );
    const before = new Map<string, number>();
    for (const li of this.el.querySelectorAll<HTMLElement>('li[data-id]')) before.set(li.dataset.id!, li.getBoundingClientRect().top);

    const active = rows.filter((r) => !r.eliminated && !r.offline);
    const ready = active.filter((r) => r.submitted).length;
    let rank = 0;
    this.el.replaceChildren(
      h(
        'header',
        { class: 'beamer-ranking-head' },
        h('h2', {}, opts.finished ? t('Endstand') : t('Rangliste')),
        opts.planning && active.length ? h('span', { class: ready === active.length ? 'bar-count done' : 'bar-count' }, t('{a}/{b} bereit', { a: ready, b: active.length })) : '',
      ),
      h(
        'div',
        { class: `beamer-ranking-cols${opts.rounds ? ' with-score' : ''}`, 'aria-hidden': 'true' },
        h('span', {}, ''),
        h('span', {}, t('Feldherr')),
        h('span', { title: t('Gebiete') }, t('Geb.')),
        h('span', { title: t('Armeen') }, t('Arm.')),
        opts.rounds ? h('span', { title: t('Punkte') }, t('Pkt.')) : '',
      ),
      h(
        'ol',
        { class: `beamer-ranking-list${opts.rounds ? ' with-score' : ''}` },
        ...sorted.map((p) => {
          if (!p.eliminated) rank++;
          const color = colorById(p.color);
          const start = this.roundStart.get(p.id);
          const diff = start === undefined || p.eliminated ? 0 : p.territories - start;
          const won = opts.winners.includes(p.id);
          const pact = p.eliminated ? '' : opts.pactWith(p.id);
          return h(
            'li',
            { 'data-id': p.id, class: `beamer-rank${p.eliminated ? ' out' : ''}${won ? ' won' : ''}`, style: `--player: ${color?.hex ?? '#888'}` },
            h('span', { class: 'beamer-rank-no' }, p.eliminated ? '✝' : won ? '♛' : String(rank)),
            h(
              'span',
              { class: 'beamer-rank-name' },
              h('span', { class: 'crest' }, color?.crest.slice(0, 1) ?? '?'),
              h(
                'span',
                { class: 'beamer-rank-text' },
                h('b', {}, p.name),
                h(
                  'small',
                  {},
                  [
                    opts.teams && p.team ? teamName(p.team) : '',
                    p.bot ? t('KI') : '',
                    p.continents.join(', '),
                    pact,
                    p.breaches ? t('Paktbrecher ×{n}', { n: p.breaches }) : '',
                    p.offline ? t('getrennt') : '',
                    p.eliminated ? t('ausgeschieden') : '',
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ),
              ),
              opts.planning && !p.eliminated && !p.offline ? h('span', { class: `ready-chip${p.submitted ? ' yes' : ''}`, title: p.submitted ? t('Hat den Zug beendet') : t('Plant noch') }, p.submitted ? '✓' : '…') : '',
            ),
            h('span', { class: 'beamer-rank-num' }, p.eliminated ? '–' : String(p.territories), diff ? h('i', { class: diff > 0 ? 'up' : 'down' }, diff > 0 ? `▲${diff}` : `▼${-diff}`) : ''),
            h('span', { class: 'beamer-rank-num' }, p.eliminated ? '–' : p.armiesHidden ? '?' : String(p.armies)),
            opts.rounds ? h('span', { class: 'beamer-rank-num beamer-rank-score' }, p.eliminated ? '–' : String(p.score)) : '',
          );
        }),
      ),
    );
    // Platzwechsel gleiten lassen (FLIP).
    for (const li of this.el.querySelectorAll<HTMLElement>('li[data-id]')) {
      const old = before.get(li.dataset.id!);
      if (old === undefined) continue;
      const dy = old - li.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.2,.7,.2,1)' });
    }
  }
}
