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
  destroy(): void;
}

export function floatWin(opts: { id: string; title: string; key: string; side: 'left' | 'right' | 'bottom'; bodyId?: string; bodyTag?: 'div' | 'ol' }): FloatWin {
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

  let open = localStorage.getItem(STORAGE_PREFIX + opts.id) !== 'closed';
  const apply = () => {
    root.classList.toggle('collapsed', !open);
    head.setAttribute('aria-expanded', String(open));
    body.hidden = !open;
  };
  const toggle = (next = !open) => {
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
  return { root, body, toggle, setBadge, destroy: () => document.removeEventListener('keydown', onKey) };
}
