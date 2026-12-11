/**
 * Spielerfarben mit Wappen, damit sie auch für Farbenblinde unterscheidbar
 * bleiben. Muss zu server/internal/lobby/colors.go passen.
 */
export const PLAYER_COLORS = [
  { id: 'rot', name: 'Rot', hex: '#a8322d', crest: 'Löwe' },
  { id: 'blau', name: 'Blau', hex: '#2f4f8f', crest: 'Anker' },
  { id: 'gruen', name: 'Grün', hex: '#3f6e3a', crest: 'Eiche' },
  { id: 'gelb', name: 'Gelb', hex: '#c9a227', crest: 'Sonne' },
  { id: 'violett', name: 'Violett', hex: '#6b3f7f', crest: 'Krone' },
  { id: 'orange', name: 'Orange', hex: '#c46a24', crest: 'Flamme' },
  { id: 'tuerkis', name: 'Türkis', hex: '#2f7f7a', crest: 'Welle' },
  { id: 'braun', name: 'Braun', hex: '#6e4a2e', crest: 'Bär' },
  { id: 'grau', name: 'Grau', hex: '#5d5d5d', crest: 'Turm' },
  { id: 'rosa', name: 'Rosa', hex: '#b0577d', crest: 'Rose' },
] as const;

export type ColorId = (typeof PLAYER_COLORS)[number]['id'];

export const MAX_NAME_LENGTH = 20;
export const MAX_CHAT_LENGTH = 300;

export function colorById(id: string) {
  return PLAYER_COLORS.find((c) => c.id === id);
}

/** Teamnamen, Index = Teamnummer (1 bis 5) */
export const TEAM_NAMES = ['', 'Adler', 'Wolf', 'Hirsch', 'Falke', 'Keiler'] as const;

export function teamName(team: number | undefined): string {
  return team ? `Team ${TEAM_NAMES[team] ?? team}` : '';
}

export const MODE_NAMES = { world: 'Weltherrschaft', rounds: 'Rundenlimit', mission: 'Geheime Mission' } as const;
