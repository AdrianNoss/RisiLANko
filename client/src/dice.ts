import { t } from './i18n.ts';
/** Farbwürfel: Farben und Standardtabelle, wie im Server (game/dice.go). */
export const DICE_NAMES = [t('Weiß'), t('Gelb'), t('Orange'), t('Rot'), t('Schwarz')] as const;
export const DICE_CLASSES = ['white', 'yellow', 'orange', 'red', 'black'] as const;

export interface DiceRules {
  /** faces[Farbe][Auge-1] = Anzahl Seiten mit diesem Auge */
  faces: number[][];
  /** ab so vielen Armeen Gelb, Orange, Rot, Schwarz (0 = nie) */
  attack: number[];
  defense: number[];
  /** Verluste pro verlorenem Vergleich je Farbe; es zählt der schwächste Würfel des Wurfs */
  damage: number[];
}

export function defaultDice(): DiceRules {
  return {
    faces: [
      [4, 3, 2, 1, 1, 1],
      [2, 4, 2, 2, 1, 1],
      [1, 2, 3, 3, 2, 1],
      [1, 1, 2, 2, 4, 2],
      [1, 1, 1, 2, 3, 4],
    ],
    attack: [4, 8, 13, 19],
    defense: [7, 13, 21, 0],
    damage: [1, 2, 3, 4, 5],
  };
}

/** CSS-Klasse für einen Würfel der Farbe c (fehlt die Farbe: weiß). */
export function diceClass(c: number | undefined): string {
  return `die die-${DICE_CLASSES[c ?? 0] ?? 'white'}`;
}
