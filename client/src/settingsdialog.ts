import { segmentRow } from './controls.ts';
import { h } from './dom.ts';
import { type Lang, lang, setLang, t } from './i18n.ts';
import { narratorSettings } from './narrator.ts';
import { masterSettings, soundSettings } from './sound.ts';

/**
 * Einstellungsdialog für Ton: Gesamtschalter, Sprecher (mit Sprache),
 * Schlachtlärm und Musik. Alles bleibt pro Browser gespeichert. Der Knopf
 * sitzt in der App-Leiste, die Spielleiste bleibt frei.
 */
let dialog: HTMLDialogElement | null = null;

function build(): HTMLDialogElement {
  const sound = soundSettings();
  const section = (title: string, rows: HTMLElement[]) => h('section', { class: 'settings-section' }, h('h3', {}, title), ...rows);
  const d = h(
    'dialog',
    { class: 'settings-dialog', 'aria-labelledby': 'settings-title' },
    h(
      'form',
      { method: 'dialog' },
      h('h2', { id: 'settings-title' }, t('Einstellungen')),
      section(t('Ton'), masterSettings()),
      section(t('Sprecher'), narratorSettings()),
      section(t('Schlachtlärm'), sound.sfx),
      section(t('Musik'), sound.music),
      h('section', { class: 'settings-section settings-lang' }, h('h3', {}, t('Sprache')), segmentRow<Lang>(t('Sprache der Oberfläche'), [['de', 'Deutsch'], ['en', 'English']], lang(), (v) => setLang(v))),
      h('p', { class: 'hint' }, t('Gilt nur für diesen Browser und bleibt gespeichert.')),
      h('div', { class: 'dialog-actions' }, h('button', { type: 'submit', class: 'primary', value: 'ok' }, t('Fertig'))),
    ),
  );
  // Klick auf den abgedunkelten Hintergrund schließt.
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  return d;
}

export function openSettings(): void {
  dialog ??= build();
  if (!dialog.open) dialog.showModal();
}

/** Zahnrad-Knopf für die App-Leiste. */
export function settingsButton(): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'icon-btn settings-btn', title: t('Einstellungen (Ton, Sprecher, Musik)'), 'aria-label': t('Einstellungen'), onclick: openSettings },
    h('span', { 'aria-hidden': 'true' }, '⚙'),
  );
}
