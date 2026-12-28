import { h } from './dom.ts';
import { t } from './i18n.ts';

/** Wappenschild mit Stern, erbt die Textfarbe des Knopfs. */
const SHIELD =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm0 5 1.2 2.9 3.1.3-2.3 2 .7 3.1L12 13.7l-2.7 1.6.7-3.1-2.3-2 3.1-.3L12 7Z"/></svg>';

/**
 * Menüeintrag zum Admin-Panel in der App-Leiste. In einer Session öffnet er
 * einen neuen Tab, damit niemand aus der laufenden Partie fällt.
 */
export function adminButton(inSession: boolean): HTMLElement {
  const a = h(
    'a',
    {
      class: 'admin-btn',
      href: '/admin',
      target: inSession && '_blank',
      rel: inSession && 'noopener',
      title: inSession ? t('Admin-Panel in neuem Tab öffnen') : t('Admin-Panel öffnen'),
      'aria-label': t('Admin-Panel'),
    },
    h('span', { class: 'admin-btn-label' }, t('Admin-Panel')),
  );
  a.insertAdjacentHTML('afterbegin', SHIELD);
  return a;
}
