/** Kartenformat, Gegenstück zu server/internal/gamemap. */

export interface Continent {
  id: string;
  name: string;
  bonus: number;
}

export interface Territory {
  id: string;
  name: string;
  continent: string;
  /** id des Elements in der SVG-Grafik */
  svgId: string;
  /** Position für Armeezahl und Beschriftung, in SVG-Koordinaten */
  labelPos: [number, number];
}

export interface Link {
  a: string;
  b: string;
  type: 'land' | 'sea';
}

export interface GameMap {
  id: string;
  name: string;
  maxPlayers: number;
  continents: Continent[];
  territories: Territory[];
  links: Link[];
}

export interface MapSummary {
  id: string;
  name: string;
  maxPlayers: number;
  territoryCount: number;
}
