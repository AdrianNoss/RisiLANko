import { lang, t } from './i18n.ts';
import { MAX_CHAT_LENGTH, teamName } from './constants.ts';
import { h } from './dom.ts';

/** Eine Chatnachricht, wie der Server sie schickt. */
export interface ChatLine {
  from: string;
  fromId: string;
  text: string;
  at: number;
  scope: 'all' | 'team' | 'private';
  to?: string;
  toName?: string;
}

export interface ChatContext {
  playerId: string;
  /** Mögliche Empfänger (ohne einen selbst) */
  players: { id: string; name: string }[];
  /** Eigenes Team, 0 = ohne Teams */
  team: number;
}

/**
 * Feldpost als einfahrbares Overlay am rechten Rand. Es verdeckt nur die
 * Seitenleiste, die Karte und der laufende Kampf bleiben sichtbar. Taste C
 * öffnet und schließt es, Esc schließt.
 */
export class ChatOverlay {
  private readonly root: HTMLElement;
  private readonly list: HTMLUListElement;
  private readonly select: HTMLSelectElement;
  private readonly input: HTMLInputElement;
  private readonly badge: HTMLElement;
  private open = false;
  private unread = 0;
  private seen = 0;
  private recipient = 'all';
  private ctx: ChatContext = { playerId: '', players: [], team: 0 };

  constructor(private readonly send: (text: string, to: string) => void) {
    this.list = h('ul', { class: 'chat', 'aria-live': 'polite' });
    this.select = h('select', { 'aria-label': t('Empfänger'), onchange: () => (this.recipient = this.select.value) });
    this.input = h('input', { name: 'text', type: 'text', maxlength: String(MAX_CHAT_LENGTH), placeholder: t('Nachricht'), 'aria-label': t('Nachricht') });
    this.badge = h('span', { class: 'chat-badge', hidden: true });
    const form = h(
      'form',
      {
        class: 'chat-form',
        onsubmit: (e: Event) => {
          e.preventDefault();
          const text = this.input.value.trim();
          if (text) this.send(text, this.recipient === 'all' ? '' : this.recipient);
          this.input.value = '';
        },
      },
      this.select,
      this.input,
      h('button', { type: 'submit' }, t('Senden')),
    );
    this.root = h(
      'aside',
      { class: 'chat-overlay', 'aria-label': t('Feldpost') },
      h('button', { type: 'button', class: 'chat-toggle', title: t('Feldpost öffnen oder schließen (Taste C)'), onclick: () => this.toggle() }, t('Feldpost'), this.badge),
      h(
        'div',
        { class: 'chat-panel' },
        h('div', { class: 'chat-head' }, h('h2', {}, t('Feldpost')), h('button', { type: 'button', class: 'chat-close', 'aria-label': t('Feldpost schließen'), onclick: () => this.toggle(false) }, '×')),
        this.list,
        form,
      ),
    );
    document.body.append(this.root);
    document.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
      const typing = target.closest('input, textarea, select');
      if (e.key === 'Escape' && this.open && (!typing || this.root.contains(target))) this.toggle(false);
      else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'c' || e.key === 'C')) {
        e.preventDefault();
        this.toggle();
      }
    });
    this.toggle(false);
  }

  /** Nur sichtbar, wenn man einen Namen hat. */
  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  toggle(open = !this.open): void {
    this.open = open;
    this.root.classList.toggle('open', open);
    this.root.querySelector('.chat-toggle')?.setAttribute('aria-expanded', String(open));
    if (open) {
      this.unread = 0;
      this.showBadge();
      this.input.focus();
      this.list.scrollTop = this.list.scrollHeight;
    } else if (this.root.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
  }

  /** Empfängerliste und Verlauf auffrischen. lines ist der ganze Verlauf. */
  update(ctx: ChatContext, lines: ChatLine[], total: number): void {
    this.ctx = ctx;
    const options: [string, string][] = [['all', t('an alle')]];
    if (ctx.team) options.push(['team', t('an {name}', { name: teamName(ctx.team) })]);
    for (const p of ctx.players) options.push([p.id, t('an {name}', { name: p.name })]);
    if (!options.some(([v]) => v === this.recipient)) this.recipient = 'all';
    this.select.replaceChildren(...options.map(([value, label]) => h('option', { value }, label)));
    this.select.value = this.recipient;

    const fresh = total - this.seen;
    if (fresh > 0) {
      const incoming = lines.slice(-fresh).filter((l) => l.fromId !== ctx.playerId).length;
      if (!this.open) this.unread += incoming;
      this.seen = total;
      this.showBadge();
    }
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 30;
    this.list.replaceChildren(...lines.map((l) => this.line(l)));
    if (atBottom || fresh > 0) this.list.scrollTop = this.list.scrollHeight;
  }

  private line(l: ChatLine): HTMLElement {
    const mine = l.fromId === this.ctx.playerId;
    let tag = '';
    if (l.scope === 'team') tag = t('Team');
    else if (l.scope === 'private') tag = mine ? t('an {name}', { name: l.toName ?? '' }) : t('privat');
    const reply = () => {
      if (mine) return;
      this.recipient = l.scope === 'team' ? 'team' : l.scope === 'private' ? l.fromId : 'all';
      this.select.value = this.recipient;
      this.input.focus();
    };
    return h(
      'li',
      { class: `chat-line ${l.scope}${mine ? ' mine' : ''}` },
      h('time', {}, new Date(l.at).toLocaleTimeString(lang() === 'de' ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit' })),
      tag ? h('span', { class: 'chat-tag' }, tag) : '',
      h('b', { class: mine ? '' : 'chat-from', title: mine ? '' : 'Antworten', onclick: reply }, l.from),
      ' ',
      l.text,
    );
  }

  private showBadge(): void {
    this.badge.hidden = this.unread === 0;
    this.badge.textContent = String(this.unread);
    this.root.classList.toggle('unread', this.unread > 0);
  }
}
