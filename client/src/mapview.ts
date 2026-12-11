import type { GameMap } from './map.ts';

/**
 * Lädt Kartengrafik und Kartendaten vom Server und zeigt sie an. Die SVG wird
 * eingebettet, damit Gebiete später per svgId eingefärbt und angeklickt werden
 * können.
 */
export async function loadMapInto(container: HTMLElement, mapId: string): Promise<GameMap> {
  const [svgRes, jsonRes] = await Promise.all([
    fetch(`/maps/${encodeURIComponent(mapId)}/map.svg`),
    fetch(`/maps/${encodeURIComponent(mapId)}/map.json`),
  ]);
  if (!svgRes.ok || !jsonRes.ok) throw new Error('Karte konnte nicht geladen werden.');
  const map = (await jsonRes.json()) as GameMap;
  const doc = new DOMParser().parseFromString(await svgRes.text(), 'image/svg+xml');
  const svg = doc.documentElement;
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.classList.add('map-svg');

  const names = new Map(map.territories.map((t) => [t.svgId, t]));
  svg.querySelectorAll('[id]').forEach((el) => {
    const territory = names.get(el.id);
    if (!territory) return;
    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = territory.name;
    el.append(title);
    el.classList.add('map-territory');
  });

  container.replaceChildren(document.importNode(svg, true));
  return map;
}
