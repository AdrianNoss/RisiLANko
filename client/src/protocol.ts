/**
 * Nachrichten zwischen Browser und Server über WebSocket. Jede Nachricht ist
 * ein JSON-Objekt mit dem Feld "t" als Typ. Gegenstück: server/internal/web/protocol.go.
 */
import type { ColorId } from './constants.ts';
import type { ChatLine } from './chat.ts';
import type { MapSummary } from './map.ts';

export interface SeatInfo {
  playerId: string;
  name: string;
  color: ColorId;
  ready: boolean;
  connected: boolean;
  /** Team 1 bis 5 (nur in Teampartien wichtig) */
  team: number;
  /** Stufe, wenn hier ein KI-Gegner sitzt */
  bot?: BotLevel;
}

/** Stufen der KI-Gegner */
export type BotLevel = 'spaziergang' | 'herausfordernd' | 'amok';

export type VictoryMode = 'world' | 'rounds' | 'mission';

export interface Variant {
  mode: VictoryMode;
  roundLimit: number;
  teams: boolean;
  /** Nebel des Krieges: Armeen nur in eigenen und benachbarten Gebieten sichtbar */
  fog?: boolean;
}

/** Vom Admin-Panel freigegebene Varianten */
export interface AllowedVariants {
  rounds: boolean;
  mission: boolean;
  teams: boolean;
  /** Nebel des Krieges erlaubt */
  fog?: boolean;
  /** KI-Gegner erlaubt */
  bots: boolean;
  /** Spanne des Rundenlimits aus dem Admin-Panel */
  roundMin?: number;
  roundMax?: number;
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
  variant: Variant;
  allowed: AllowedVariants;
}

export type ClientMessage =
  /** watch: Beamer, nur zuschauen (ohne Token, ohne Platz) */
  | { t: 'hello'; token?: string; access?: string; watch?: boolean }
  | { t: 'join'; name: string }
  /** Platz eines getrennten Spielers übernehmen (Rückkehr ohne Token) */
  | { t: 'reclaim'; playerId: string }
  | { t: 'takeSeat'; seat: number }
  | { t: 'leaveSeat' }
  | { t: 'setColor'; color: ColorId }
  | { t: 'setReady'; ready: boolean }
  | { t: 'selectMap'; mapId: string }
  | { t: 'setTeam'; team: number }
  | { t: 'setVariant'; variant: Variant }
  /** KI-Gegner (nur Gastgeber): add auf Platz seat, level/team ändern, remove */
  | { t: 'bot'; action: 'add'; seat: number; level: BotLevel }
  | { t: 'bot'; action: 'level'; playerId: string; level: BotLevel }
  | { t: 'bot'; action: 'team'; playerId: string; team: number }
  | { t: 'bot'; action: 'remove'; playerId: string }
  /** Gastgeber in der Lobby: Mitspieler entfernen */
  | { t: 'kick'; playerId: string }
  /** to: leer = alle, 'team' oder Spieler-ID */
  | { t: 'chat'; text: string; to?: string }
  | { t: 'startGame' }
  | { t: 'orders'; orders: Orders }
  | { t: 'backToLobby' }
  /** Gastgeber: Partie speichern und alle zurück in die Lobby */
  | { t: 'pauseGame' }
  /** Gastgeber in der Lobby: gespeicherte Partie fortsetzen oder löschen */
  | { t: 'resumeGame'; saveId: string }
  | { t: 'deleteSave'; saveId: string }
  | { t: 'dice'; action: 'roll' | 'retreat' | 'blitz' }
  /** Bündnisse: offer (an to für rounds Runden), accept/decline (Angebot von to), withdraw (eigenes Angebot an to) */
  | { t: 'trade'; cards: [number, number, number] }
  | { t: 'pact'; action: 'offer' | 'accept' | 'decline' | 'withdraw' | 'end' | 'keep'; to: string; rounds?: number }
  /** Bestätigt das offene Tor (Gate) */
  | { t: 'confirm' };

export type ServerMessage =
  /** Antwort auf hello: Token für den Wiedereinstieg nach Neuladen */
  | { t: 'welcome'; playerId: string; token: string; name: string; session: SessionInfo }
  /** Verbindung abgelehnt (missing, password), Session geschlossen (closed) oder vom Gastgeber entfernt (kicked) */
  | { t: 'denied'; reason: 'server' | 'missing' | 'password' | 'closed' | 'kicked'; message?: string }
  /** saves: gespeicherte Partien aller Sessions (nur außerhalb einer Partie) */
  | { t: 'lobby'; state: LobbyState; saves?: SaveInfo[] | null }
  /** Kurzer Hinweis an alle; paused = Partie unterbrochen und gespeichert */
  | { t: 'notice'; kind: 'paused' }
  | ({ t: 'chat' } & ChatLine)
  /** Chatbefehl /aquaman oder /autobahn: alle spielen den Sound ab */
  | { t: 'easterEgg'; name: string }
  | { t: 'error'; message: string }
  /** view null = keine Partie (zurück in der Lobby). deadline in Unix-ms, 0 = ohne Zeitlimit */
  | { t: 'game'; view: GameView | null; deadline: number; gate?: Gate; noBlitz?: boolean };

/** Gespeicherte Partie, die sich in der Lobby fortsetzen lässt */
export interface SaveInfo {
  id: string;
  session: string;
  mapId: string;
  mapName: string;
  round: number;
  phase: Phase;
  variant: { mode: VictoryMode; roundLimit?: number; teams?: boolean };
  players: { id: string; name: string; color: ColorId; bot?: BotLevel; eliminated?: boolean; team?: number }[];
  /** Beginn der Partie und letzte Speicherung, Unix-ms */
  started: number;
  saved: number;
  /** läuft gerade in einer Session */
  running?: boolean;
}

// --- Partie ---

export type Phase = 'placement' | 'reinforce' | 'planning' | 'resolving' | 'review' | 'move' | 'finished';

/**
 * Übergang, an dem die Partie anhält: reinforce (neue Armeen blinken, alle
 * bestätigen), stage (Ansage einer Kampfstufe), battle (Kampf angesagt, der
 * Verteidiger bestätigt), result (Kampf entschieden, der Sieger bestätigt).
 */
export interface Gate {
  kind: 'reinforce' | 'attacks' | 'stage' | 'battle' | 'result';
  stage?: number;
  territories?: string[];
  players?: { id: string; ready: boolean }[];
  /** Weiter ohne Bestätigung um (Unix-ms), 0 = ohne Zeitlimit */
  deadline: number;
}
export type CardSymbol = 'soldat' | 'reiter' | 'kanone' | 'joker';

export interface Card {
  id: number;
  territory: string;
  symbol: CardSymbol;
}

export interface TerritoryState {
  owner: string;
  armies: number;
  /** Nebel des Krieges: die Armeen sind verborgen (armies ist dann 0). */
  hidden?: boolean;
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
  /** Würfelfarben 0 Weiß bis 4 Schwarz, passend zu a und d */
  ac?: number[];
  dc?: number[];
  aLoss: number;
  dLoss: number;
  /** Gemeinsamer Angriff: Angreifer (Index in joint) je Angriffswürfel, Verluste je Angreifer */
  ap?: number[];
  al?: number[];
  /** Front (Index in from) je Angriffswürfel und Verluste je Front */
  af?: number[];
  fl?: number[];
}

/** Ein Angreifer im gemeinsamen Angriff mehrerer Spieler. */
export interface JointForce {
  player: string;
  from: string[];
  armies: number;
  /** Armeen je Startgebiet (passend zu from) */
  parts?: number[];
}

export interface GameEvent {
  /** breach: player bricht den Pakt mit opponent (Angriff auf target) */
  kind: 'reinforce' | 'march' | 'breach' | 'clash' | 'battle' | 'spoils' | 'move' | 'card' | 'eliminated' | 'victory';
  /** 1 Grenzgefecht, 2 Kriegsbeute (mehrere Spieler auf ein Gebiet), 3 Masseninvasion, 4 normaler Angriff, 5 Vorstoß, 6 Schlussgefecht (Angriff und Vorstoß auf dasselbe Gebiet) */
  stage?: number;
  /** Der Kampf ist ein Vorstoß. */
  surge?: boolean;
  player?: string;
  opponent?: string;
  from?: string[];
  target?: string;
  armies?: number;
  defenders?: number;
  rolls?: Roll[];
  winner?: string;
  /** Alle Sieger der Partie (nur bei victory) */
  winners?: string[];
  /** Der Angreifer hat sich zurückgezogen; bei move: Rückkehr ins Startgebiet nach gemeinsamem Sieg im Team. */
  retreat?: boolean;
  attacks?: Attack[];
  changes?: { territory: string; owner: string; armies: number; hidden?: boolean }[];
  /** Gemeinsamer Angriff mehrerer Spieler (Armeen zu Beginn) */
  joint?: JointForce[];
  /** Das Gebiet fiel, die Angreifer kämpfen danach um die Beute. */
  spoils?: boolean;
  /** Armeen je Startgebiet (passend zu from) zu Beginn */
  parts?: number[];
}

/** Der Kampf, der gerade läuft und auf die Würfeln-Knöpfe wartet. */
export interface LiveBattle {
  kind: 'clash' | 'battle' | 'spoils';
  stage: number;
  surge?: boolean;
  attacker: string;
  defender: string;
  from: string[];
  target: string;
  startArmies: number;
  startDefenders: number;
  armies: number;
  defenders: number;
  rolls: Roll[];
  /** Gemeinsamer Angriff: alle Angreifer mit ihren aktuellen Armeen */
  joint?: JointForce[];
  /** Armeen je Startgebiet (passend zu from), aktueller Stand */
  parts?: number[];
  canRetreat: boolean;
  attackerReady: boolean;
  defenderReady: boolean;
  /** Automatisch würfeln um (Unix-ms), 0 = ohne Zeitlimit */
  deadline: number;
  blitz: boolean;
  waiting: boolean;
  /** Entschieden: das Fenster bleibt offen, bis der Sieger bestätigt. */
  over?: boolean;
  winner?: string;
  /** Gemeinsamer Angriff hat das Gebiet genommen, gleich folgt der Kampf um die Beute. */
  spoils?: boolean;
}

export interface PublicPlayer {
  id: string;
  name: string;
  color: ColorId;
  cards: number;
  territories: number;
  armies: number;
  /** Nebel des Krieges: Armeezahl verborgen */
  armiesHidden?: boolean;
  income: number;
  /** Anteil am Kontinentbonus je Kontinent, in income enthalten; im Team nach Gebieten geteilt */
  continentBonus?: Record<string, number>;
  eliminated: boolean;
  submitted: boolean;
  /** Punkte fürs Rundenlimit: Gebiete plus doppelter Kontinentbonus */
  score: number;
  team?: number;
  /** So oft hat der Spieler einen Pakt gebrochen */
  breaches?: number;
  /** Erst nach Spielende sichtbar */
  mission?: Mission;
  /** Stufe, wenn der Spieler ein KI-Gegner ist */
  bot?: BotLevel;
}

export interface Mission {
  kind: 'territories' | 'strong' | 'continents' | 'destroy' | 'places';
  text: string;
  /** Kartenmissionen: die Gebiete, die gleichzeitig zu halten sind. */
  territories?: string[];
  /** Kartenmissionen bringen ihre Übersetzungen selbst mit. */
  texts?: Record<string, string>;
}

export interface GameView {
  phase: Phase;
  round: number;
  mapId: string;
  players: PublicPlayer[];
  territories: Record<string, TerritoryState>;
  winner?: string;
  winners?: string[];
  variant: { mode: VictoryMode; roundLimit?: number; teams?: boolean; fog?: boolean };
  before?: Record<string, TerritoryState>;
  events?: GameEvent[];
  live?: LiveBattle;
  you?: { playerId: string; cards: Card[]; budget: number; banked?: number; orders: Orders | null; mission?: Mission; offers?: PactOffer[] };
  rules: { setSoldiers: number; setRiders: number; setCannons: number; setMixed: number; territoryBonus: number; maxSurges: number; forcedTradeAt: number; reinforceCap?: number; minReinforcement?: number; noPacts?: boolean; secretPacts?: boolean; diceFaces?: number[][] };
  /** Verlauf aller Runden, nur nach Partieende */
  history?: RoundStats[];
  /** Bündnisse: alle geschlossenen Pakte (laufend und kommend), öffentlich */
  pacts?: Pact[];
  /** Alle Paktbrüche der Partie, öffentlich */
  breaches?: Breach[];
  /** Rambos der Partie, nur nach Partieende */
  rambos?: Rambo[];
}

/** Waffenstillstand zwischen a und b von Runde since bis einschließlich until. */
export interface Pact {
  a: string;
  b: string;
  since: number;
  until: number;
  /** Dieser Partner möchte den Pakt vorzeitig beenden, sichtbar nur für beide Partner. */
  endBy?: string;
}

/** Offenes Pakt-Angebot, sichtbar nur für Anbieter und Empfänger. */
export interface PactOffer {
  from: string;
  to: string;
  rounds: number;
}

/** player hat in Runde round den Pakt mit victim gebrochen (Angriff auf target). */
export interface Breach {
  round: number;
  player: string;
  victim: string;
  target: string;
}

/** Eine einzelne Armee, die mindestens fünf Gegner besiegt hat, bevor sie fiel. */
export interface Rambo {
  player: string;
  territory: string;
  round: number;
  kills: number;
  /** Die Armee ist am Ende doch gefallen. */
  fell: boolean;
}

/** Ein Feldherr in der Rangliste des Abends (über alle Partien, am Namen erkannt). */
export interface LeaderEntry {
  name: string;
  games: number;
  wins: number;
  conquered: number;
  kills: number;
  losses: number;
  eliminated: number;
  rambos: number;
  bestRambo: number;
  bestRamboWhere?: string;
  bestRamboWhereEn?: string;
  bestRamboFell?: boolean;
}

export interface Leaderboard {
  since?: string;
  games: number;
  players: LeaderEntry[];
}

/** Feldherr in der ewigen Bestenliste über alle Abende. */
export interface FameEntry {
  name: string;
  evenings: number;
  games: number;
  wins: number;
  conquered: number;
  kills: number;
  eliminated: number;
  rambos: number;
  bestRambo: number;
  bestRamboWhere?: string;
  bestRamboWhereEn?: string;
  /** Titel „Feldherr des Abends“ und „Rambo des Abends“, laufender Abend eingerechnet */
  generalTitles: number;
  ramboTitles: number;
  /** Partien je Karten-ID */
  maps?: Record<string, number>;
}

export interface FameMap {
  id: string;
  name: string;
  nameEn?: string;
  games: number;
}

export interface HallOfFame {
  since?: string;
  games: number;
  evenings: number;
  players: FameEntry[];
  /** Meistgespielte zuerst */
  maps: FameMap[];
}

/** Stand am Ende einer Runde; Listen nach players geordnet, Runde 0 = nach der Verteilphase. */
export interface RoundStats {
  round: number;
  territories: number[];
  armies: number[];
  income: number[];
  losses: number[];
  kills: number[];
  conquered: number[];
  lost: number[];
}

/** Eine Session (Raum) mit eigener Lobby und Partie. */
export interface SessionInfo {
  id: string;
  name: string;
  locked: boolean;
  mapName: string;
  players: number;
  seats: number;
  spectators: number;
  inGame: boolean;
  round: number;
  created: number;
}
