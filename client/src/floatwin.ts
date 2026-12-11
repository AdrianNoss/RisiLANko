import { h } from './dom.ts';

const STORAGE_PREFIX = 'risilanko.win.';

/**
 * Schwebendes, einklappbares Fenster über der Karte. Der Kopf klappt es auf
 * und zu, die Taste key ebenfalls. Der Zustand bleibt im Browser gespeichert.
 */
export interface FloatWin {
  root: HTMLElement;
  body: HTMLElement;
  toggle(open?: boolean): void;
  /** Kurzer Zusatz im Kopf, z. B. "2/5 bereit"; leer blendet ihn aus. */
  setBadge(text: string, done?: boolean): void;
  /** Überblick: Fenster vorübergehend einklappen, ohne die gespeicherte Wahl zu ändern. */
  overview(on: boolean): void;
  destroy(): void;
}

export function floatWin(opts: { id: string; title: string; key: string; side: 'left' | 'right' | 'bottom' | 'bottom-right'; bodyId?: string; bodyTag?: 'div' | 'ol'; defaultOpen?: boolean }): FloatWin {
  const body = h(opts.bodyTag ?? 'div', { class: 'win-body', id: opts.bodyId });
  const head = h(
    'button',
    { type: 'button', class: 'win-head', title: `${opts.title} ein- oder ausklappen (Taste ${opts.key.toUpperCase()})` },
    h('span', { class: 'win-title' }, opts.title),
    h('span', { class: 'win-badge', hidden: true }),
    h('span', { class: 'win-key' }, opts.key.toUpperCase()),
    h('span', { class: 'win-chevron', 'aria-hidden': 'true' }),
  );
  const root = h('section', { class: `panel float-win win-${opts.side}`, 'aria-label': opts.title }, head, body);

  const stored = localStorage.getItem(STORAGE_PREFIX + opts.id);
  let open = stored ? stored !== 'closed' : opts.defaultOpen !== false;
  let overview = false;
  const apply = () => {
    const shown = open && !overview;
    root.classList.toggle('collapsed', !shown);
    head.setAttribute('aria-expanded', String(shown));
    body.hidden = !shown;
  };
  const toggle = (next = !open) => {
    if (overview) {
      // Im Überblick klappt ein Klick das Fenster einfach wieder auf.
      overview = false;
      if (open) return apply();
      next = true;
    }
    open = next;
    localStorage.setItem(STORAGE_PREFIX + opts.id, open ? 'open' : 'closed');
    apply();
  };
  head.addEventListener('click', () => toggle());
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== opts.key) return;
    e.preventDefault();
    toggle();
  };
  document.addEventListener('keydown', onKey);
  apply();
  const badge = head.querySelector('.win-badge') as HTMLElement;
  const setBadge = (text: string, done = false) => {
    badge.textContent = text;
    badge.hidden = !text;
    badge.classList.toggle('done', done);
  };
  const setOverview = (on: boolean) => {
    if (overview === on) return;
    overview = on;
    apply();
  };
  return { root, body, toggle, setBadge, overview: setOverview, destroy: () => document.removeEventListener('keydown', onKey) };
}
