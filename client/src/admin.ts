import './style.css';
import { differences, FORM_PAGES, type FormPageId } from './adminfields.ts';
import { type Form, settingsForm } from './adminform.ts';
import { accessPage, activePreset, hallPage, leaderboardPage, mapsPage, musicPage, type Overview, presetName, presetsPage, type Refresh, sessionsPage } from './adminpages.ts';
import { adminHeaders, askUnsaved, clearNotice, notify, PASSWORD_KEY } from './adminui.ts';
import { $, h } from './dom.ts';
import { lang, t } from './i18n.ts';

type PageId = FormPageId | 'sessions' | 'rangliste' | 'bestenliste' | 'voreinstellungen' | 'karten' | 'musik' | 'zugang';

interface Page {
  title: string;
  intro: string;
  render: (o: Overview, refresh: Refresh) => HTMLElement[];
}

/** Seiten mit eigenem Aufbau; die übrigen stehen in FORM_PAGES. */
const PAGES: Record<Exclude<PageId, FormPageId>, Page> = {
  sessions: { title: t('Sessions'), intro: t('Offene Tische und laufende Partien. Leere Sessions verschwinden nach einer Weile von selbst.'), render: sessionsPage },
  rangliste: { title: t('Rangliste'), intro: t('Alle entschiedenen Partien des Abends, über alle Sessions.'), render: leaderboardPage },
  bestenliste: { title: t('Bestenliste'), intro: t('Siege, Titel und Lieblingskarten über alle Abende.'), render: hallPage },
  voreinstellungen: { title: t('Voreinstellungen'), intro: t('Varianten, Missionen, Regeln, Zeiten und Würfel auf einen Schlag laden oder sichern.'), render: presetsPage },
  // „Karten“ ist als Schlüssel schon mit den Nachschubkarten (cards) belegt.
  karten: { title: lang() === 'en' ? 'Maps' : 'Karten', intro: t('Karten freigeben, hochladen und bearbeiten. Laufende Partien behalten ihre Karte.'), render: mapsPage },
  musik: { title: t('Musik'), intro: t('Eigene Stücke für alle, die Musik eingeschaltet haben.'), render: musicPage },
  zugang: { title: t('Zugang'), intro: t('Wer die Startseite und die Sessions sehen darf.'), render: accessPage },
};

const MENU: [string, PageId[]][] = [
  [t('Spielabend'), ['sessions', 'rangliste', 'bestenliste']],
  [t('Spiel'), ['voreinstellungen', 'varianten', 'missionen', 'regeln', 'zeiten', 'wuerfel']],
  [t('Inhalte'), ['karten', 'musik']],
  [t('Server'), ['zugang', 'grenzen']],
];

const ALL = MENU.flatMap(([, ids]) => ids);
const isForm = (id: PageId): id is FormPageId => id in FORM_PAGES;
const info = (id: PageId): { title: string; intro: string } => (isForm(id) ? FORM_PAGES[id] : PAGES[id]);
const route = (): PageId => ALL.find((id) => id === location.hash.slice(1)) ?? 'sessions';

let overview: Overview | null = null;
let current: PageId = route();
let form: Form | null = null;

// ---- Anmeldung ----

class WrongPassword extends Error {}

async function fetchOverview(password: string): Promise<Overview> {
  const res = await fetch('/api/admin/overview', { headers: { ...adminHeaders(), 'X-Admin-Password': password } });
  if (res.status === 401) throw new WrongPassword(t('Falsches Admin-Passwort.'));
  if (!res.ok) throw new Error(t('Server antwortet mit {n}.', { n: res.status }));
  return (await res.json()) as Overview;
}

function renderLogin(error = ''): void {
  overview = null;
  form = null;
  const input = h('input', { type: 'password', placeholder: t('Admin-Passwort'), 'aria-label': t('Admin-Passwort'), autofocus: true });
  $('#app').replaceChildren(
    h(
      'section',
      { class: 'join panel' },
      h('h2', {}, t('Admin-Panel')),
      h('p', { class: 'hint' }, t('Das Passwort wird beim Start des Containers über RISILANKO_ADMIN_PASSWORD gesetzt.')),
      h(
        'form',
        {
          onsubmit: (e: Event) => {
            e.preventDefault();
            void login(input.value);
          },
        },
        input,
        h('button', { type: 'submit' }, t('Anmelden')),
      ),
      error && h('p', { class: 'error' }, error),
    ),
  );
}

async function login(password: string): Promise<void> {
  try {
    overview = await fetchOverview(password);
    sessionStorage.setItem(PASSWORD_KEY, password);
    current = route();
    render();
  } catch (err) {
    sessionStorage.removeItem(PASSWORD_KEY);
    renderLogin((err as Error).message);
  }
}

const refresh: Refresh = async () => {
  try {
    overview = await fetchOverview(sessionStorage.getItem(PASSWORD_KEY) ?? '');
    render();
  } catch (err) {
    if (err instanceof WrongPassword) renderLogin(err.message);
    else notify(t('Der Server ist nicht erreichbar.'), 'error');
  }
};

/** Was die offene Seite zeigt; Sessions zählen nur auf ihrer eigenen Seite. */
const shown = (o: Overview) => JSON.stringify(current === 'sessions' ? o : { ...o, sessions: o.sessions.length, maps: current === 'karten' ? o.maps : [] });

/**
 * Holt den Stand im Hintergrund. Neu gezeichnet wird nur, wenn sich etwas
 * geändert hat und niemand gerade etwas eingibt oder einen Dialog offen hat.
 */
async function background(): Promise<void> {
  const before = overview;
  const page = current;
  try {
    const next = await fetchOverview(sessionStorage.getItem(PASSWORD_KEY) ?? '');
    if (!before || overview !== before || page !== current || form?.dirty() || document.querySelector('dialog[open]') || document.activeElement?.matches('.adm-page input')) return;
    overview = next;
    if (shown(next) !== shown(before)) render();
  } catch {
    // Server gerade nicht erreichbar: beim nächsten Mal wieder versuchen
  }
}

// ---- Aufbau ----

function menu(o: Overview): HTMLElement {
  const preset = activePreset(o);
  const diffs = differences(preset.settings, o.settings);
  const badge = (id: PageId): HTMLElement | '' => {
    if (id === 'sessions') return h('span', { class: 'adm-count' }, String(o.sessions.length));
    const n = diffs.filter((d) => d.page === id).length;
    return n > 0 ? h('span', { class: 'adm-count changed', title: t('{n} geändert gegenüber „{name}“', { n, name: presetName(preset) }) }, String(n)) : '';
  };
  const toggle = h('button', { type: 'button', class: 'adm-menu-btn', 'aria-expanded': 'false', 'aria-controls': 'adm-menu', onclick: () => {
    const open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
  } }, h('span', { 'aria-hidden': 'true' }, '☰'), t('Menü'), h('span', { class: 'adm-menu-current' }, info(current).title));
  const nav = h(
    'nav',
    { class: 'adm-nav', 'aria-label': t('Bereiche') },
    toggle,
    h(
      'div',
      { class: 'adm-menu panel', id: 'adm-menu' },
      ...MENU.map(([title, ids], i) =>
        h(
          'div',
          { class: 'adm-group', role: 'group', 'aria-labelledby': `adm-group-${i}` },
          h('p', { class: 'adm-group-title', id: `adm-group-${i}` }, title),
          ...ids.map((id) => {
            const a = h('a', { href: `#${id}` }, h('span', {}, info(id).title), badge(id));
            if (id === current) a.setAttribute('aria-current', 'page');
            a.addEventListener('click', () => {
              if (id === current) nav.classList.remove('open');
            });
            return a;
          }),
        ),
      ),
      h('a', { class: 'adm-preset', href: '#voreinstellungen' }, h('small', {}, t('Aktive Voreinstellung')), h('b', {}, presetName(preset)), h('small', {}, diffs.length > 0 ? t('{n} geändert', { n: diffs.length }) : t('unverändert'))),
    ),
  );
  return nav;
}

function content(o: Overview): HTMLElement[] {
  form = null;
  if (!isForm(current)) return PAGES[current].render(o, refresh);
  const preset = activePreset(o);
  const inPreset = current !== 'grenzen';
  form = settingsForm({
    page: FORM_PAGES[current],
    settings: o.settings,
    preset: inPreset ? { name: presetName(preset), settings: preset.settings } : null,
    standard: inPreset ? (o.presets.find((p) => p.id === 'standard')?.settings ?? null) : null,
    onSaved: refresh,
  });
  const off = current === 'missionen' && !o.settings.allowMission;
  return [
    ...(off ? [h('p', { class: 'notice' }, t('Geheime Missionen sind ausgeschaltet, deshalb ist hier alles ausgegraut.'), ' ', h('a', { href: '#varianten' }, t('Unter „Varianten“ einschalten')))] : []),
    form.el,
  ];
}

function render(): void {
  if (!overview) return;
  const o = overview;
  const page = info(current);
  document.title = `${page.title} – RisiLANko Admin`;
  $('#app').replaceChildren(
    h(
      'div',
      { class: 'admin' },
      menu(o),
      h(
        'div',
        { class: 'adm-page', 'data-page': current },
        h(
          'header',
          { class: 'adm-head' },
          h('h2', { tabindex: '-1' }, page.title),
          h('p', { class: 'hint' }, page.intro),
          isForm(current) ? h('p', { class: 'adm-applies' }, FORM_PAGES[current].applies) : '',
        ),
        ...content(o),
      ),
    ),
  );
}

// ---- Seitenwechsel ----

let asking = false;

window.addEventListener('hashchange', async () => {
  const next = route();
  if (!overview || next === current || asking) {
    if (asking && next !== current) history.replaceState(null, '', `#${current}`);
    return;
  }
  if (form?.dirty()) {
    // Adresse zurückstellen, bis entschieden ist.
    history.pushState(null, '', `#${current}`);
    asking = true;
    const choice = await askUnsaved();
    asking = false;
    if (choice === 'stay') return;
    if (choice === 'save' && !(await form?.save())) return;
    form = null;
    location.hash = next;
    return;
  }
  current = next;
  clearNotice();
  render();
  window.scrollTo(0, 0);
  $('.adm-head h2').focus({ preventScroll: true });
  await background();
});

window.addEventListener('beforeunload', (e) => {
  if (form?.dirty()) e.preventDefault();
});

// Die Sessions bleiben von selbst aktuell.
window.setInterval(() => {
  if (overview && current === 'sessions' && !document.hidden) void background();
}, 4000);

const footerLink = document.querySelector('.footer a');
if (footerLink) footerLink.textContent = t('Zur Lobby');

const saved = sessionStorage.getItem(PASSWORD_KEY);
if (saved) void login(saved);
else renderLogin();
