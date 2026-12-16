import { segmentRow } from './controls.ts';
import { h } from './dom.ts';
import { type Lang, lang, setLang, t } from './i18n.ts';
import { narratorSettings } from './narrator.ts';
import { masterSettings, soundSettings, stepMasterVolume, toggleMaster } from './sound.ts';

/**
 * Einstellungsdialog für Ton: Gesamtschalter, Sprecher (mit Sprache),
 * Schlachtlärm und Musik, dazu die Übersicht der Tastenkürzel. Alles bleibt pro Browser gespeichert. Der Knopf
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
      shortcutSection(),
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

/** Tastenkürzel: [Tasten, Wirkung]. Steht im Dialog und auf der Projektseite. */
export const SHORTCUTS: [string, string][] = [
  [t('Klick'), t('Verstärken: eine Armee setzen')],
  [t('Umschalt-Klick'), t('Verstärken: alle übrigen Armeen setzen')],
  [t('Strg-Klick'), t('Verstärken: fünf Armeen setzen')],
  [t('Rechtsklick'), t('Verstärken: eine Armee zurücknehmen')],
  [t('Umschalt-Rechtsklick'), t('Verstärken: alle Armeen des Gebiets zurücknehmen')],
  [t('Umschalt-Klick aufs Ziel'), t('Angriff, Vorstoß oder Verschieben mit allen verfügbaren Armeen, ohne Nachfrage')],
  [t('Enter'), t('Befehle abgeben')],
  ['Esc', t('Auswahl aufheben, Fenster schließen')],
  [t('Leertaste'), t('Würfeln oder Weiter')],
  ['K / R / B', t('Karten, Bericht, Bündnisse auf- und zuklappen')],
  ['C', t('Feldpost öffnen oder schließen')],
  ['M', t('Ton an oder aus')],
  ['+ / −', t('Gesamtlautstärke lauter oder leiser')],
  ['?', t('Diese Übersicht öffnen')],
];

function shortcutSection(): HTMLElement {
  return h(
    'section',
    { class: 'settings-section settings-keys', id: 'settings-keys' },
    h('h3', {}, t('Tastenkürzel')),
    h('dl', { class: 'key-list' }, ...SHORTCUTS.flatMap(([keys, what]) => [h('dt', {}, h('kbd', {}, keys)), h('dd', {}, what)])),
  );
}

export function openSettings(): void {
  dialog ??= build();
  if (!dialog.open) dialog.showModal();
}

/** Öffnet die Einstellungen bei den Tastenkürzeln. */
export function openShortcuts(): void {
  openSettings();
  dialog?.querySelector('#settings-keys')?.scrollIntoView({ block: 'start' });
}

let toastEl: HTMLElement | null = null;
let toastTimer = 0;
/** Kurzer Hinweis unten in der Mitte, z. B. nach einem Tastenkürzel. */
export function toast(text: string): void {
  if (!toastEl) {
    toastEl = h('div', { class: 'key-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastEl);
  }
  toastEl.textContent = text;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl?.classList.remove('show'), 1400);
}

/** Tasten, die überall gelten: M (Ton), + und - (Lautstärke), ? (Tastenkürzel). */
export function installGlobalKeys(): void {
  document.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement | null)?.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      toast(toggleMaster() ? t('Ton an') : t('Ton aus'));
    } else if (e.key === '+' || e.key === '-') {
      e.preventDefault();
      toast(t('Lautstärke {n} %', { n: Math.round(stepMasterVolume(e.key === '+' ? 0.1 : -0.1) * 100) }));
    } else if (e.key === '?' || e.key === 'F1') {
      e.preventDefault();
      openShortcuts();
    }
  });
}

/** Zahnrad-Knopf für die App-Leiste. */
export function settingsButton(): HTMLElement {
  return h(
    'button',
    { type: 'button', class: 'icon-btn settings-btn', title: t('Einstellungen (Ton, Sprecher, Musik)'), 'aria-label': t('Einstellungen'), onclick: openSettings },
    h('span', { 'aria-hidden': 'true' }, '⚙'),
  );
}
