import type { ClientMessage, ServerMessage } from './protocol.ts';

export type ConnectionStatus = 'verbinde' | 'verbunden' | 'getrennt';

const tokenKey = (session: string) => `risilanko.token.${session}`;
export const accessKey = (session: string) => `risilanko.access.${session}`;

/**
 * WebSocket-Verbindung in eine Session mit automatischem Wiederverbinden.
 * Token und Zugangsschlüssel liegen je Session im localStorage, damit ein
 * Neuladen weder Platz noch Passwort kostet. Lehnt der Server ab (denied),
 * versucht die Verbindung es nicht weiter.
 */
export class Connection {
  private ws: WebSocket | null = null;
  private retryDelay = 500;
  private stopped = false;

  constructor(
    private readonly session: string,
    private readonly onMessage: (msg: ServerMessage) => void,
    private readonly onStatus: (status: ConnectionStatus) => void,
    /** Beamer: schaut nur zu, schickt kein Token und speichert keins, damit
     * er im selben Browser nicht den Platz eines Feldherrn übernimmt. */
    private readonly watch = false,
  ) {}

  connect(): void {
    this.stopped = false;
    this.onStatus('verbinde');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?session=${encodeURIComponent(this.session)}`);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.retryDelay = 500;
      this.onStatus('verbunden');
      this.send({
        t: 'hello',
        token: this.watch ? undefined : (localStorage.getItem(tokenKey(this.session)) ?? undefined),
        access: localStorage.getItem(accessKey(this.session)) ?? undefined,
        ...(this.watch ? { watch: true } : {}),
      });
    });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      if (msg.t === 'welcome' && !this.watch) localStorage.setItem(tokenKey(this.session), msg.token);
      if (msg.t === 'denied') {
        this.stopped = true;
        if (msg.reason === 'password') localStorage.removeItem(accessKey(this.session));
      }
      this.onMessage(msg);
    });
    ws.addEventListener('close', () => {
      if (ws !== this.ws) return;
      this.onStatus('getrennt');
      if (this.stopped) return;
      setTimeout(() => this.connect(), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, 8000);
    });
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
