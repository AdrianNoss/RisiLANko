import { accessKey } from './connection.ts';
import { h } from './dom.ts';
import type { SessionInfo } from './protocol.ts';

/** Adresse einer Session, zum Teilen im LAN. */
export function sessionUrl(id: string): string {
  return `${location.origin}/s/${id}`;
}

async function readJSON<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'Das hat nicht geklappt.');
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
  const error = h('p', { class: 'error' });
  const name = h('input', { type: 'text', maxlength: '40', placeholder: 'Name der Session', 'aria-label': 'Name der Session' });
  const password = h('input', { type: 'password', maxlength: '64', placeholder: 'Passwort (optional)', 'aria-label': 'Passwort', autocomplete: 'new-password' });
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
        h('h2', {}, 'Offene Sessions'),
        list,
        server.internal
          ? h(
              'p',
              { class: 'hint internal-note' },
              'Interner Server: nur mit Server-Passwort. ',
              h('button', { type: 'button', class: 'text', onclick: async () => { await fetch('/api/server/logout', { method: 'POST' }); location.reload(); } }, 'Abmelden'),
            )
          : '',
      ),
      h(
        'section',
        { class: 'panel create-panel' },
        h('h2', {}, 'Neue Session'),
        h(
          'form',
          { class: 'create-form', onsubmit: create },
          name,
          password,
          h('p', { class: 'hint' }, 'Mit Passwort kommen nur Mitspieler und Zuschauer hinein, die es kennen. Ohne Passwort ist die Session offen für alle im Netz.'),
          h('button', { type: 'submit', class: 'primary' }, 'Session anlegen'),
          error,
        ),
      ),
    ),
  );

  const refresh = async () => {
    try {
      const sessions = await readJSON<SessionInfo[]>(await fetch('/api/sessions'));
      list.replaceChildren(...(sessions.length ? sessions.map(sessionItem) : [h('li', { class: 'session-empty hint' }, 'Noch keine Session. Leg rechts eine an.')]));
    } catch {
      list.replaceChildren(h('li', { class: 'session-empty error' }, 'Server nicht erreichbar.'));
    }
  };
  void refresh();
  const timer = window.setInterval(() => {
    if (!root.contains(list)) window.clearInterval(timer);
    else void refresh();
  }, 3000);
}

function sessionItem(s: SessionInfo): HTMLElement {
  const status = s.inGame ? (s.round > 0 ? `Partie läuft, Runde ${s.round}` : 'Partie läuft, Aufstellung') : 'In der Lobby';
  const people = `${s.players} von ${s.seats} Plätzen${s.spectators ? `, ${s.spectators} verbunden` : ''}`;
  return h(
    'li',
    {},
    h(
      'a',
      { class: `session-item${s.inGame ? ' running' : ''}`, href: `/s/${s.id}` },
      h('span', { class: 'session-icon', 'aria-hidden': 'true' }, s.locked ? '🔒' : s.name.slice(0, 1).toUpperCase()),
      h('span', { class: 'session-name' }, s.name, s.locked ? h('span', { class: 'sr-only' }, ' (mit Passwort)') : ''),
      h('span', { class: 'session-meta' }, `${s.mapName} · ${people}`),
      h('span', { class: `session-state${s.inGame ? ' running' : ''}` }, status),
    ),
  );
}

/** Passwortabfrage vor einer geschützten Session. onAccess verbindet danach. */
export function renderPasswordGate(root: HTMLElement, id: string, onAccess: () => void, wrong = false): void {
  const input = h('input', { type: 'password', maxlength: '64', placeholder: 'Passwort', 'aria-label': 'Passwort', autofocus: true, autocomplete: 'current-password' });
  const error = h('p', { class: 'error' }, wrong ? 'Das gespeicherte Passwort gilt nicht mehr.' : '');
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
      h('h2', {}, 'Diese Session ist geschützt'),
      h('form', { onsubmit: submit }, input, h('button', { type: 'submit', class: 'primary' }, 'Betreten')),
      error,
      h('p', { class: 'hint' }, h('a', { href: '/' }, 'Zurück zur Übersicht')),
    ),
  );
  input.focus();
}

/** Hinweis, wenn es die Session nicht (mehr) gibt oder sie geschlossen wurde. */
export function renderGone(root: HTMLElement, message: string): void {
  root.replaceChildren(h('section', { class: 'join panel' }, h('h2', {}, 'Session nicht verfügbar'), h('p', {}, message), h('p', {}, h('a', { href: '/' }, 'Zur Übersicht'))));
}

/** Anmeldung am internen Server. Der Server setzt danach ein Cookie. */
export function renderServerGate(root: HTMLElement, onAccess: () => void): void {
  const input = h('input', { type: 'password', maxlength: '64', placeholder: 'Server-Passwort', 'aria-label': 'Server-Passwort', autofocus: true, autocomplete: 'current-password' });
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
      h('h2', {}, 'Interner Server'),
      h('p', { class: 'hint' }, 'Hier spielen nur Eingeladene. Das Server-Passwort bekommst du vom Admin.'),
      h('form', { onsubmit: submit }, input, h('button', { type: 'submit', class: 'primary' }, 'Anmelden')),
      error,
    ),
  );
  input.focus();
}
