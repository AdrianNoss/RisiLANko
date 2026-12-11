/**
 * Stilisierte Einheitenbilder für die Nachschubkarten: Soldat, Reiter, Kanone.
 * Eigene Zeichnungen im Tuschestil passend zur Pergamentkarte.
 */
import type { CardSymbol } from './protocol.ts';

export type Unit = Exclude<CardSymbol, 'joker'>;

const ATTRS = 'fill="none" stroke="#3a2616" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';

const ART: Record<Unit, { box: string; body: string }> = {
  soldat: {
    box: '12 0 24 46',
    body: '<path d="M19 9.5c0-3 2-4.6 5-4.6s5 1.6 5 4.6z" fill="#3a2616"/> <path d="M18 9.6h12" /> <circle cx="24" cy="12.8" r="3" fill="#efe2c4"/> <path d="M19.5 17h9l1.6 13h-12.2z" fill="#8a2f1f"/> <path d="M19.5 17l9 13M28.5 17l-9 13" stroke="#efe2c4" stroke-width="1"/> <path d="M21 30l-1.2 13M27 30l1.2 13" /><path d="M19.6 18l-2.4 9" /> <path d="M17.6 43h4M26.4 43h4"/> <path d="M31.5 4.5v28" stroke-width="1.2"/> <path d="M31.5 4.5l-.8-2.5" /> <path d="M28.5 18l3 2"/>',
  },
  reiter: {
    box: '3 0 40 46',
    body: '<path d="M9 26c0-4 3-6.5 8-6.5h12c2 0 3.4-1 4.6-3l3-5 3.4 1.5-1 3 2.4 3.5-2 1.6-2.6-1.6-1.8 4.4c-.6 2.4-1.8 4-4 4.6l1.6 9.5h-2.4l-2.4-8.6h-9.4l-2.6 8.6h-2.4l1-9.8c-2.4-.8-3.6-2.2-3.6-4.2z" fill="#6b4a2b"/> <path d="M9 24.5c-2.5 1-4 4-4 8" /><path d="M15.5 31l1.4 9.5h-2.2M30.5 31l2.6 8.6h-2.2" /><circle cx="37.6" cy="14.4" r=".5" fill="#3a2616"/> <circle cx="24" cy="6.3" r="2.6" fill="#efe2c4"/> <path d="M21 4.3h6l-.6-2.4h-4.8z" fill="#3a2616"/> <path d="M21.5 9.5h5l1.4 9h-7.8z" fill="#1f3d6b"/> <path d="M26.5 11l6-6" stroke-width="1.2"/> <path d="M22.5 18.5l-1 5.5 2.2 1" />',
  },
  kanone: {
    box: '4 9 44 36',
    body: '<path d="M10 25l26-11.5 1.6 3.6-25 13.5z" fill="#4a4a46"/> <path d="M36 13.5c1.2-.5 2.4.4 2.4 1.7s-.8 2.1-1.8 2.3" fill="#4a4a46"/> <path d="M10 25c-2 1-2.6 3-1.6 4.6" /> <path d="M14 29l-8 11h4l9-8" fill="#6b4a2b"/> <circle cx="20" cy="33" r="8" fill="#efe2c4"/> <circle cx="20" cy="33" r="1.6" fill="#3a2616"/> <path d="M20 25v16M12 33h16M14.3 27.3l11.4 11.4M25.7 27.3l-11.4 11.4" stroke-width="1"/> <circle cx="40" cy="40" r="2.6" fill="#3a2616"/><circle cx="44" cy="41.5" r="2.2" fill="#3a2616"/><circle cx="42" cy="37.2" r="2.2" fill="#3a2616"/>',
  },
};

/** SVG-Bild einer Einheit; der Joker zeigt alle drei. */
export function unitArt(symbol: CardSymbol, cls = 'unit-art'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `${cls} ${cls}-${symbol}`);
  svg.setAttribute('aria-hidden', 'true');
  if (symbol === 'joker') {
    svg.setAttribute('viewBox', '0 0 120 46');
    svg.innerHTML = (['soldat', 'reiter', 'kanone'] as Unit[])
      .map((u, i) => `<svg x="${i * 40}" width="40" height="46" viewBox="${ART[u].box}"><g ${ATTRS}>${ART[u].body}</g></svg>`)
      .join('');
  } else {
    svg.setAttribute('viewBox', ART[symbol].box);
    svg.innerHTML = `<g ${ATTRS}>${ART[symbol].body}</g>`;
  }
  return svg;
}
