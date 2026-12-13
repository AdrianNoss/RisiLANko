import { h } from './dom.ts';
import { t } from './i18n.ts';

/** Projektseite auf GitHub. */
export const REPO_URL = 'https://github.com/AdrianNoss/RisiLANko';
export const AUTHOR = 'Adrian Noss';
export const VERSION = __APP_VERSION__;

/**
 * Info-Dialog: Version, Autor und Link zur Projektseite. Der Knopf sitzt in
 * der App-Leiste neben dem Zahnrad.
 */
let dialog: HTMLDialogElement | null = null;

function build(): HTMLDialogElement {
  const row = (label: string, value: Node | string) => h('div', { class: 'info-row' }, h('dt', {}, label), h('dd', {}, value));
  const d = h(
    'dialog',
    { class: 'settings-dialog info-dialog', 'aria-labelledby': 'info-title' },
    h(
      'form',
      { method: 'dialog' },
      h('h2', { id: 'info-title' }, 'RisiLANko'),
      h('p', { class: 'hint' }, t('Rundenbasiertes Eroberungsspiel für LAN-Partys.')),
      h(
        'dl',
        { class: 'info-list' },
        row(t('Version'), VERSION),
        row(t('Autor'), AUTHOR),
        row('GitHub', h('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer' }, REPO_URL.replace('https://', ''))),
      ),
      h('div', { class: 'dialog-actions' }, h('button', { type: 'submit', class: 'primary', value: 'ok' }, t('Schließen'))),
    ),
  );
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  return d;
}

export function openInfo(): void {
  dialog ??= build();
  if (!dialog.open) dialog.showModal();
}

/** Info-Knopf für die App-Leiste. */
export function infoButton(): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'icon-btn info-btn', title: t('Info (Version, Autor, GitHub)'), 'aria-label': t('Info'), onclick: openInfo },
    h('span', { 'aria-hidden': 'true' }, 'ⓘ'),
  );
}
