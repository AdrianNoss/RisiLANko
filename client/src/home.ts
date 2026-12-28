import { t, tServer } from './i18n.ts';
import { accessKey } from './connection.ts';
import { h } from './dom.ts';
import { rankingView } from './leaderboard.ts';
import type { SessionInfo } from './protocol.ts';

/** Adresse einer Session, zum Teilen im LAN. */
export function sessionUrl(id: string): string {
  return `${location.origin}/s/${id}`;
}

async function readJSON<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ? tServer(data.error) : t('Das hat nicht geklappt.'));
  return data;
}

/**
 * Startseite: alle Sessions mit Schloss bei Passwortschutz, dazu ein Formular
 * für eine neue. Die Liste frischt sich alle paar Sekunden auf.
 */
export async function startHome(root: HTMLElement): Promise<void> {
  // Interner Modus: erst das Server-Passwort, dann die Liste.
  const server = await readJSON<{ internal: boolean; authorized: boolean }>(await fetch('/api/server')).catch(() => ({ internal: false, authorized: true }));
  if (!server.authorized) {
    renderServerGate(root, () => void startHome(root));
    return;
  }
  const list = h('ul', { class: 'session-list', 'aria-live': 'polite' });
  const ranking = rankingView({ compact: true });
  const error = h('p', { class: 'error' });
  const name = h('input', { type: 'text', maxlength: '40', placeholder: t('Name der Session'), 'aria-label': t('Name der Session') });
  const password = h('input', { type: 'password', maxlength: '64', placeholder: t('Passwort (optional)'), 'aria-label': t('Passwort'), autocomplete: 'new-password' });
  const create = async (e: Event) => {
    e.preventDefault();
    error.textContent = '';
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.value, password: password.value }),
      });
      const { id, access } = await readJSON<{ id: string; access: string }>(res);
      localStorage.setItem(accessKey(id), access);
      location.assign(`/s/${id}`);
    } catch (err) {
      error.textContent = (err as Error).message;
    }
  };

  root.replaceChildren(
    h(
      'div',
      { class: 'home' },
      h(
        'section',
        { class: 'panel sessions-panel' },
        h('h2', {}, t('Offene Sessions')),
        list,
        server.internal
          ? h(
              'p',
              { class: 'hint internal-note' },
              t('Interner Server: nur mit Server-Passwort. '),
              h('button', { type: 'button', class: 'text', onclick: async () => { await fetch('/api/server/logout', { method: 'POST' }); location.reload(); } }, t('Abmelden')),
            )
          : '',
      ),
      h(
        'section',
        { class: 'panel create-panel' },
        h('h2', {}, t('Neue Session')),
        h(
          'form',
          { class: 'create-form', onsubmit: create },
          name,
          password,
          h('p', { class: 'hint' }, t('Mit Passwort kommen nur Mitspieler und Zuschauer hinein, die es kennen. Ohne Passwort ist die Session offen für alle im Netz.')),
          h('button', { type: 'submit', class: 'primary' }, t('Session anlegen')),
          error,
        ),
      ),
      h('section', { class: 'panel ranking-panel' }, h('h2', {}, t('Rangliste')), ranking.el),
    ),
  );

  // Rangliste zeichnet nur neu, wenn eine Partie dazukam oder ein neuer Abend begann.
  const refreshRanking = ranking.refresh;
  const refresh = async () => {
    void refreshRanking();
    try {
      const sessions = await readJSON<SessionInfo[]>(await fetch('/api/sessions'));
      list.replaceChildren(...(sessions.length ? sessions.map(sessionItem) : [h('li', { class: 'session-empty hint' }, t('Noch keine Session. Leg rechts eine an.'))]));
    } catch {
      list.replaceChildren(h('li', { class: 'session-empty error' }, t('Server nicht erreichbar.')));
    }
  };
  void refresh();
  const timer = window.setInterval(() => {
    if (!root.contains(list)) window.clearInterval(timer);
    else void refresh();
  }, 3000);
}

function sessionItem(s: SessionInfo): HTMLElement {
  const status = s.inGame ? (s.round > 0 ? t('Partie läuft, Runde {n}', { n: s.round }) : t('Partie läuft, Aufstellung')) : t('In der Lobby');
  const people = t('{a} von {b} Plätzen', { a: s.players, b: s.seats }) + (s.spectators ? t(', {n} verbunden', { n: s.spectators }) : '');
  return h(
    'li',
    {},
    h(
      'a',
      { class: `session-item${s.inGame ? ' running' : ''}`, href: `/s/${s.id}` },
      h('span', { class: 'session-icon', 'aria-hidden': 'true' }, s.locked ? '🔒' : s.name.slice(0, 1).toUpperCase()),
      h('span', { class: 'session-name' }, s.name, s.locked ? h('span', { class: 'sr-only' }, t(' (mit Passwort)')) : ''),
      h('span', { class: 'session-meta' }, `${s.mapName} · ${people}`),
      h('span', { class: `session-state${s.inGame ? ' running' : ''}` }, status),
    ),
  );
}

/** Passwortabfrage vor einer geschützten Session. onAccess verbindet danach. */
export function renderPasswordGate(root: HTMLElement, id: string, onAccess: () => void, wrong = false): void {
  const input = h('input', { type: 'password', maxlength: '64', placeholder: t('Passwort'), 'aria-label': t('Passwort'), autofocus: true, autocomplete: 'current-password' });
  const error = h('p', { class: 'error' }, wrong ? t('Das gespeicherte Passwort gilt nicht mehr.') : '');
  const submit = async (e: Event) => {
    e.preventDefault();
    error.textContent = '';
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(id)}/access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.value }),
      });
      const { access } = await readJSON<{ access: string }>(res);
      localStorage.setItem(accessKey(id), access);
      onAccess();
    } catch (err) {
      error.textContent = (err as Error).message;
      input.select();
    }
  };
  root.replaceChildren(
    h(
      'section',
      { class: 'join panel' },
      h('h2', {}, t('Diese Session ist geschützt')),
      h('form', { onsubmit: submit }, input, h('button', { type: 'submit', class: 'primary' }, t('Betreten'))),
      error,
      h('p', { class: 'hint' }, h('a', { href: '/' }, t('Zurück zur Übersicht'))),
    ),
  );
  input.focus();
}

/** Hinweis, wenn es die Session nicht (mehr) gibt oder sie geschlossen wurde. */
export function renderGone(root: HTMLElement, message: string): void {
  root.replaceChildren(h('section', { class: 'join panel' }, h('h2', {}, t('Session nicht verfügbar')), h('p', {}, message), h('p', {}, h('a', { href: '/' }, t('Zur Übersicht')))));
}

/** Vom Gastgeber entfernt: Hinweis und Weg zurück, falls es ein Versehen war. */
export function renderKicked(root: HTMLElement, message: string, onRejoin: () => void): void {
  root.replaceChildren(
    h(
      'section',
      { class: 'join panel' },
      h('h2', {}, t('Aus der Lobby entfernt')),
      h('p', {}, message),
      h('p', {}, h('button', { type: 'button', onclick: onRejoin }, t('Neu beitreten'))),
      h('p', {}, h('a', { href: '/' }, t('Zur Übersicht'))),
    ),
  );
}

/** Anmeldung am internen Server. Der Server setzt danach ein Cookie. */
export function renderServerGate(root: HTMLElement, onAccess: () => void): void {
  const input = h('input', { type: 'password', maxlength: '64', placeholder: t('Server-Passwort'), 'aria-label': t('Server-Passwort'), autofocus: true, autocomplete: 'current-password' });
  const error = h('p', { class: 'error' });
  const submit = async (e: Event) => {
    e.preventDefault();
    error.textContent = '';
    try {
      await readJSON(await fetch('/api/server/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value }) }));
      onAccess();
    } catch (err) {
      error.textContent = (err as Error).message;
      input.select();
    }
  };
  root.replaceChildren(
    h(
      'section',
      { class: 'join panel' },
      h('h2', {}, t('Interner Server')),
      h('p', { class: 'hint' }, t('Hier spielen nur Eingeladene. Das Server-Passwort bekommst du vom Admin.')),
      h('form', { onsubmit: submit }, input, h('button', { type: 'submit', class: 'primary' }, t('Anmelden'))),
      error,
    ),
  );
  input.focus();
}
