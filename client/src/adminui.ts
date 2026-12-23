import { h } from './dom.ts';
import { t, tServer } from './i18n.ts';

/** Gemeinsame Bausteine des Admin-Panels: Serveraufrufe, Dialoge, Meldungen. */

export const PASSWORD_KEY = 'risilanko.admin';
export const adminHeaders = (extra: Record<string, string> = {}) => ({ 'X-Admin-Password': sessionStorage.getItem(PASSWORD_KEY) ?? '', ...extra });

export async function errorText(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string; problems?: string[] };
    const text = [tServer(data.error ?? ''), ...(data.problems ?? [])].filter(Boolean).join(' ');
    if (text) return text;
  } catch {
    // keine JSON-Antwort
  }
  return t('Server antwortet mit {n}.', { n: res.status });
}

/** Aufruf der Admin-Schnittstelle. Liefert den Fehlertext, leer = geklappt. */
export async function send(method: string, url: string, body?: unknown): Promise<string> {
  const upload = body instanceof FormData;
  try {
    const res = await fetch(url, {
      method,
      headers: adminHeaders(body === undefined || upload ? {} : { 'Content-Type': 'application/json' }),
      body: body === undefined ? undefined : upload ? body : JSON.stringify(body),
    });
    return res.ok ? '' : await errorText(res);
  } catch {
    return t('Der Server ist nicht erreichbar.');
  }
}

// ---- Meldungen ----

let noticeEl: HTMLElement | null = null;
let noticeTimer = 0;

/** Meldung unten am Rand. Fehler bleiben stehen, bis man sie schließt. */
export function notify(text: string | string[], kind: 'ok' | 'error' = 'ok'): void {
  if (!noticeEl) {
    noticeEl = h('div', { class: 'adm-notice', role: 'status', 'aria-live': 'polite' });
    document.body.append(noticeEl);
  }
  const el = noticeEl;
  window.clearTimeout(noticeTimer);
  const lines = Array.isArray(text) ? text : [text];
  el.className = `adm-notice show ${kind}`;
  el.replaceChildren(
    h('div', {}, ...lines.map((l) => h('p', {}, l))),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('Meldung schließen'), onclick: () => clearNotice() }, '×'),
  );
  if (kind === 'ok') noticeTimer = window.setTimeout(clearNotice, 5000);
}

export function clearNotice(): void {
  window.clearTimeout(noticeTimer);
  if (!noticeEl) return;
  noticeEl.className = 'adm-notice';
  noticeEl.replaceChildren();
}

/** Zeigt das Ergebnis eines Aufrufs an und meldet, ob er geklappt hat. */
export function report(error: string, okText = ''): boolean {
  if (error) notify(error, 'error');
  else if (okText) notify(okText);
  return !error;
}

// ---- Dialoge ----

type Body = (Node | string)[];

interface Action {
  id: string;
  label: string;
  kind?: 'primary' | 'text';
}

let dialogNo = 0;

function openDialog(title: string, body: Body, actions: Action[], opts: { focus?: string; word?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    const id = `adm-dialog-${++dialogNo}`;
    const buttons = new Map<string, HTMLButtonElement>();
    for (const a of actions) {
      buttons.set(a.id, h('button', { type: 'button', class: a.kind ?? '', 'data-action': a.id, onclick: () => d.close(a.id) }, a.label));
    }
    let word: HTMLElement | '' = '';
    if (opts.word) {
      const expected = opts.word;
      const confirm = buttons.get(actions[actions.length - 1]!.id)!;
      confirm.disabled = true;
      const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false' });
      input.addEventListener('input', () => {
        confirm.disabled = input.value.trim().toLowerCase() !== expected.toLowerCase();
      });
      word = h('label', { class: 'adm-word' }, h('span', {}, t('Zum Bestätigen „{word}“ eintippen:', { word: expected })), input);
    }
    const d = h(
      'dialog',
      { class: 'settings-dialog adm-dialog', 'aria-labelledby': id },
      h(
        'div',
        { class: 'adm-dialog-body' },
        h('h2', { id }, title),
        ...body.map((b) => (typeof b === 'string' ? h('p', {}, b) : b)),
        word,
        h('div', { class: 'dialog-actions' }, ...buttons.values()),
      ),
    );
    // Esc und Klick daneben brechen ab.
    d.addEventListener('mousedown', (e) => {
      if (e.target === d) d.close();
    });
    d.addEventListener('close', () => {
      d.remove();
      resolve(d.returnValue || null);
    });
    document.body.append(d);
    d.showModal();
    if (opts.word) d.querySelector('input')?.focus();
    else buttons.get(opts.focus ?? 'cancel')?.focus();
  });
}

/**
 * Rückfrage vor einer Aktion. Der Knopf trägt den Namen der Aktion; der Fokus
 * liegt auf „Abbrechen“, damit Enter nichts Riskantes auslöst. Mit word muss
 * man zusätzlich ein Wort eintippen.
 */
export async function confirmAction(title: string, body: Body, label: string, word?: string): Promise<boolean> {
  const choice = await openDialog(title, body, [{ id: 'cancel', label: t('Abbrechen'), kind: 'text' }, { id: 'ok', label, kind: 'primary' }], { word });
  return choice === 'ok';
}

/** Ungespeicherte Änderungen beim Verlassen einer Seite. */
export async function askUnsaved(): Promise<'save' | 'discard' | 'stay'> {
  const choice = await openDialog(
    t('Änderungen speichern?'),
    [t('Auf dieser Seite gibt es ungespeicherte Änderungen.')],
    [
      { id: 'cancel', label: t('Hier bleiben'), kind: 'text' },
      { id: 'discard', label: t('Verwerfen') },
      { id: 'save', label: t('Speichern'), kind: 'primary' },
    ],
  );
  return choice === 'save' || choice === 'discard' ? choice : 'stay';
}

/** Fragt einen Namen ab; null = abgebrochen. */
export function askName(title: string, hint: string, value: string, okLabel: string): Promise<string | null> {
  return new Promise((resolve) => {
    const id = `adm-dialog-${++dialogNo}`;
    const input = h('input', { type: 'text', maxlength: '40', value, required: true, placeholder: t('Name, z. B. „Turnier“') });
    const d = h(
      'dialog',
      { class: 'settings-dialog adm-dialog', 'aria-labelledby': id },
      h(
        'form',
        {
          class: 'adm-dialog-body',
          onsubmit: (e: Event) => {
            e.preventDefault();
            if (input.value.trim()) d.close(input.value.trim());
          },
        },
        h('h2', { id }, title),
        hint ? h('p', {}, hint) : '',
        h('label', { class: 'adm-word' }, h('span', {}, t('Name')), input),
        h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'text', onclick: () => d.close() }, t('Abbrechen')), h('button', { type: 'submit', class: 'primary' }, okLabel)),
      ),
    );
    d.addEventListener('close', () => {
      d.remove();
      resolve(d.returnValue || null);
    });
    document.body.append(d);
    d.showModal();
    input.select();
  });
}
