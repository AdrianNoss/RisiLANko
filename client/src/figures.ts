/**
 * Armeen als Figuren: Kanone = 20, Reiter = 10, Fußsoldat = 1. Die Figuren
 * sind eigene, schlichte Zeichnungen im Stil bemalter Holzfiguren.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Breakdown {
  cannons: number;
  riders: number;
  soldiers: number;
}

export function breakdown(armies: number): Breakdown {
  const cannons = Math.floor(armies / 20);
  const riders = Math.floor((armies % 20) / 10);
  return { cannons, riders, soldiers: armies % 10 };
}

const SHAPES: Record<'soldier' | 'rider' | 'cannon', string> = {
  // Fußsoldat: Kopf, Körper, Sockel
  soldier: '<circle cx="12" cy="6" r="3.2"/><path d="M8 10h8l1.5 9h-11z"/><rect x="5" y="19" width="14" height="3" rx="1"/>',
  // Reiter: Pferdekörper, Hals, Reiter
  rider:
    '<path d="M3 14c0-3 3-5 7-5h6l3-4 2 1-1.5 4.5V15l-2 0v4h-2v-4H8v4H6v-4c-2 0-3-0.5-3-1z"/><circle cx="12" cy="4" r="2.2"/><path d="M10.5 6h3l.5 4h-4z"/>',
  // Kanone: Rohr, Rad, Lafette
  cannon: '<rect x="4" y="8" width="16" height="5" rx="2.5" transform="rotate(-14 12 10)"/><circle cx="9" cy="16" r="4.2"/><path d="M9 16l11 3v2H6z"/>',
};

function icon(kind: keyof typeof SHAPES, color: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `figure figure-${kind}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<g fill="${color}" stroke="#2a1d10" stroke-width="0.9">${SHAPES[kind]}</g>`;
  return svg;
}

/** Figurenreihe für eine Armeezahl. */
export function figures(armies: number, color: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'figures';
  box.title = `${armies} Armeen`;
  const b = breakdown(Math.max(0, armies));
  for (let i = 0; i < b.cannons; i++) box.append(icon('cannon', color));
  for (let i = 0; i < b.riders; i++) box.append(icon('rider', color));
  for (let i = 0; i < b.soldiers; i++) box.append(icon('soldier', color));
  return box;
}
