import { h } from './dom.ts';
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
      h('h2', { id: 'settings-title' }, 'Einstellungen'),
      section('Ton', masterSettings()),
      section('Sprecher', narratorSettings()),
      section('Schlachtlärm', sound.sfx),
      section('Musik', sound.music),
      h('p', { class: 'hint' }, 'Gilt nur für diesen Browser und bleibt gespeichert.'),
      h('div', { class: 'dialog-actions' }, h('button', { type: 'submit', class: 'primary', value: 'ok' }, 'Fertig')),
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
    { type: 'button', class: 'icon-btn settings-btn', title: 'Einstellungen (Ton, Sprecher, Musik)', 'aria-label': 'Einstellungen', onclick: openSettings },
    h('span', { 'aria-hidden': 'true' }, '⚙'),
  );
}
