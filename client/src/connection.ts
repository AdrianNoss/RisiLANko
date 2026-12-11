import type { ClientMessage, ServerMessage } from './protocol.ts';

const TOKEN_KEY = 'risilanko.token';

export type ConnectionStatus = 'verbinde' | 'verbunden' | 'getrennt';

/**
 * WebSocket-Verbindung zum Server mit automatischem Wiederverbinden. Das Token
 * liegt im localStorage, damit ein Neuladen den Platz nicht kostet.
 */
export class Connection {
  private ws: WebSocket | null = null;
  private retryDelay = 500;

  constructor(
    private readonly onMessage: (msg: ServerMessage) => void,
    private readonly onStatus: (status: ConnectionStatus) => void,
  ) {}

  connect(): void {
    this.onStatus('verbinde');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.retryDelay = 500;
      this.onStatus('verbunden');
      this.send({ t: 'hello', token: localStorage.getItem(TOKEN_KEY) ?? undefined });
    });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      if (msg.t === 'welcome') localStorage.setItem(TOKEN_KEY, msg.token);
      this.onMessage(msg);
    });
    ws.addEventListener('close', () => {
      this.onStatus('getrennt');
      setTimeout(() => this.connect(), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, 8000);
    });
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
}
