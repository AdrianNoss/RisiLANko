import { t } from './i18n.ts';

/**
 * Spielerfarben mit Wappen, damit sie auch für Farbenblinde unterscheidbar
 * bleiben. Muss zu server/internal/lobby/colors.go passen.
 */
export const PLAYER_COLORS = [
  { id: 'rot', name: t('Rot'), hex: '#a8322d', crest: t('Löwe') },
  { id: 'blau', name: t('Blau'), hex: '#2f4f8f', crest: t('Anker') },
  { id: 'gruen', name: t('Grün'), hex: '#3f6e3a', crest: t('Eiche') },
  { id: 'gelb', name: t('Gelb'), hex: '#c9a227', crest: t('Sonne') },
  { id: 'violett', name: t('Violett'), hex: '#6b3f7f', crest: t('Krone') },
  { id: 'orange', name: t('Orange'), hex: '#c46a24', crest: t('Flamme') },
  { id: 'tuerkis', name: t('Türkis'), hex: '#2f7f7a', crest: t('Welle') },
  { id: 'braun', name: t('Braun'), hex: '#6e4a2e', crest: t('Bär') },
  { id: 'grau', name: t('Grau'), hex: '#5d5d5d', crest: t('Turm') },
  { id: 'rosa', name: t('Rosa'), hex: '#b0577d', crest: t('Rose') },
] as const;

export type ColorId = (typeof PLAYER_COLORS)[number]['id'];

export const MAX_NAME_LENGTH = 20;
export const MAX_CHAT_LENGTH = 300;

export function colorById(id: string) {
  return PLAYER_COLORS.find((c) => c.id === id);
}

/** Teamnamen, Index = Teamnummer (1 bis 5) */
export const TEAM_NAMES = ['', t('Adler'), t('Wolf'), t('Hirsch'), t('Falke'), t('Keiler')] as const;

export function teamName(team: number | undefined): string {
  return team ? t('Team {name}', { name: TEAM_NAMES[team] ?? team }) : '';
}

/** KI-Stufen, von leicht nach schwer */
export const BOT_LEVELS = ['spaziergang', 'herausfordernd', 'amok'] as const;
export const BOT_NAMES: Record<(typeof BOT_LEVELS)[number], string> = { spaziergang: t('Spaziergang'), herausfordernd: t('Herausfordernd'), amok: t('Amok') };

export const MODE_NAMES = { world: t('Weltherrschaft'), rounds: t('Rundenlimit'), mission: t('Geheime Mission') } as const;
