/**
 * Texte des Sprechers. Eigene Formulierungen; die vertonten Ansagen kommen
 * später als Audiodateien dazu. Pro Moment mehrere Varianten.
 */
const LINES = {
  planning: ['Die Feldherren planen.', 'Die Karten liegen aus. Plant euren Zug.'],
  reinforce: ['Verstärkungsphase.', 'Frische Truppen rücken an.'],
  stage1: ['Grenzgefechte!', 'Die Heere prallen an den Grenzen aufeinander!'],
  stage2: ['Angriffe an mehreren Fronten!', 'Von allen Seiten wird angegriffen!'],
  stage3: ['Die Angriffe beginnen.', 'Zum Angriff!'],
  stage4: ['Vorstöße!', 'Die Sieger stoßen weiter vor!'],
  move: ['Truppen marschieren.', 'Die Truppen ziehen um.'],
  continent: ['{name} beherrscht nun {continent}!', '{continent} gehört jetzt {name}!'],
  eliminated: ['{name} ist vom Feld gefegt.', '{name} hat das letzte Gebiet verloren.'],
  victory: ['{name} hat die Welt erobert!', 'Der Sieg gehört {name}!'],
} as const;

export type NarratorMoment = keyof typeof LINES;

export function say(moment: NarratorMoment, vars: Record<string, string> = {}): string {
  const variants = LINES[moment];
  const line = variants[Math.floor(Math.random() * variants.length)] ?? variants[0];
  return line.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? '');
}

export const STAGE_NAMES: Record<number, string> = {
  1: 'Grenzgefecht',
  2: 'Mehrfrontenangriff',
  3: 'Angriff',
  4: 'Vorstoß',
};
