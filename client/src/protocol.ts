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
  inGame: boolean;
}

export type ClientMessage =
  | { t: 'hello'; token?: string }
  | { t: 'join'; name: string }
  | { t: 'takeSeat'; seat: number }
  | { t: 'leaveSeat' }
  | { t: 'setColor'; color: ColorId }
  | { t: 'setReady'; ready: boolean }
  | { t: 'selectMap'; mapId: string }
  | { t: 'chat'; text: string }
  | { t: 'startGame' }
  | { t: 'orders'; orders: Orders }
  | { t: 'backToLobby' }
  | { t: 'dice'; action: 'roll' | 'retreat' | 'blitz' };

export type ServerMessage =
  /** Antwort auf hello: Token für den Wiedereinstieg nach Neuladen */
  | { t: 'welcome'; playerId: string; token: string; name: string }
  | { t: 'lobby'; state: LobbyState }
  | { t: 'chat'; from: string; text: string; at: number }
  | { t: 'error'; message: string }
  /** view null = keine Partie (zurück in der Lobby). deadline in Unix-ms, 0 = ohne Zeitlimit */
  | { t: 'game'; view: GameView | null; deadline: number };

// --- Partie ---

export type Phase = 'placement' | 'planning' | 'resolving' | 'review' | 'finished';
export type CardSymbol = 'schild' | 'schwert' | 'krone';

export interface Card {
  id: number;
  territory: string;
  symbol: CardSymbol;
}

export interface TerritoryState {
  owner: string;
  armies: number;
}

export interface Attack {
  from: string;
  to: string;
  armies: number;
}

export type Surge = Attack;
export type Move = Attack;

export interface Orders {
  trades?: [number, number, number][];
  reinforce?: Record<string, number>;
  attacks?: Attack[];
  surges?: Surge[];
  move?: Move | null;
}

export interface Roll {
  a: number[];
  d: number[];
  aLoss: number;
  dLoss: number;
}

export interface GameEvent {
  kind: 'reinforce' | 'march' | 'clash' | 'battle' | 'move' | 'card' | 'eliminated' | 'victory';
  /** 1 Grenzgefecht, 2 Mehrfrontenangriff, 3 normaler Angriff, 4 Vorstoß */
  stage?: number;
  player?: string;
  opponent?: string;
  from?: string[];
  target?: string;
  armies?: number;
  defenders?: number;
  rolls?: Roll[];
  winner?: string;
  /** Der Angreifer hat sich zurückgezogen. */
  retreat?: boolean;
  attacks?: Attack[];
  changes?: { territory: string; owner: string; armies: number }[];
}

/** Der Kampf, der gerade läuft und auf die Würfeln-Knöpfe wartet. */
export interface LiveBattle {
  kind: 'clash' | 'battle';
  stage: number;
  attacker: string;
  defender: string;
  from: string[];
  target: string;
  startArmies: number;
  startDefenders: number;
  armies: number;
  defenders: number;
  rolls: Roll[];
  canRetreat: boolean;
  attackerReady: boolean;
  defenderReady: boolean;
  /** Automatisch würfeln um (Unix-ms), 0 = ohne Zeitlimit */
  deadline: number;
  blitz: boolean;
  waiting: boolean;
}

export interface PublicPlayer {
  id: string;
  name: string;
  color: ColorId;
  cards: number;
  territories: number;
  armies: number;
  income: number;
  eliminated: boolean;
  submitted: boolean;
}

export interface GameView {
  phase: Phase;
  round: number;
  mapId: string;
  players: PublicPlayer[];
  territories: Record<string, TerritoryState>;
  winner?: string;
  before?: Record<string, TerritoryState>;
  events?: GameEvent[];
  live?: LiveBattle;
  you?: { playerId: string; cards: Card[]; budget: number; orders: Orders | null };
  rules: { setShields: number; setSwords: number; setCrowns: number; setMixed: number; territoryBonus: number; maxSurges: number };
}
