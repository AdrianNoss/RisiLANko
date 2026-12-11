/**
 * Nachrichten zwischen Browser und Server über WebSocket. Jede Nachricht ist
 * ein JSON-Objekt mit dem Feld "t" als Typ. Gegenstück: server/internal/web/protocol.go.
 */
import type { ColorId } from './constants.ts';
import type { MapSummary } from './map.ts';

export interface SeatInfo {
  playerId: string;
  name: string;
  color: ColorId;
  ready: boolean;
  connected: boolean;
}

export interface LobbyState {
  /** Ein Eintrag je Platz, null = frei */
  seats: (SeatInfo | null)[];
  spectators: { playerId: string; name: string; connected: boolean }[];
  /** Gastgeber: wählt die Karte und startet später die Partie */
  hostId: string;
  mapId: string;
  maps: MapSummary[];
}

export type ClientMessage =
  | { t: 'hello'; token?: string }
  | { t: 'join'; name: string }
  | { t: 'takeSeat'; seat: number }
  | { t: 'leaveSeat' }
  | { t: 'setColor'; color: ColorId }
  | { t: 'setReady'; ready: boolean }
  | { t: 'selectMap'; mapId: string }
  | { t: 'chat'; text: string };

export type ServerMessage =
  /** Antwort auf hello: Token für den Wiedereinstieg nach Neuladen */
  | { t: 'welcome'; playerId: string; token: string; name: string }
  | { t: 'lobby'; state: LobbyState }
  | { t: 'chat'; from: string; text: string; at: number }
  | { t: 'error'; message: string };
