import { lang, place, registerPlaceNames, t } from './i18n.ts';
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
  if (!svgRes.ok || !jsonRes.ok) throw new Error(t('Karte konnte nicht geladen werden.'));
  const map = (await jsonRes.json()) as GameMap;
  // Namen in die Sprache der Oberfläche übertragen, auch die Beschriftung der Grafik.
  registerPlaceNames([...map.continents, ...map.territories]);
  for (const c of map.continents) c.name = place(c.name);
  for (const tr of map.territories) tr.name = place(tr.name);
  const doc = new DOMParser().parseFromString(await svgRes.text(), 'image/svg+xml');
  const svg = doc.documentElement;
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.classList.add('map-svg');

  svg.querySelectorAll('text').forEach((el) => {
    // Beschriftungen können ihre englische Fassung im Attribut data-en
    // mitbringen (Nachbarländer, Meere, Titel); "|" trennt Zeilen.
    const en = el.getAttribute('data-en');
    if (en && lang() === 'en') {
      setLines(el, en.split('|'));
      return;
    }
    if (el.querySelector('tspan')) return;
    const text = el.textContent ?? '';
    const tr = el.classList.contains('legend-title') ? t(text) : place(text);
    if (tr !== text) el.textContent = tr;
  });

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

/** Setzt den Text einer SVG-Beschriftung, mehrere Zeilen als tspan untereinander. */
function setLines(el: Element, lines: string[]): void {
  if (lines.length === 1) {
    el.textContent = lines[0]!;
    return;
  }
  const x = el.getAttribute('x') ?? '0';
  el.replaceChildren(
    ...lines.map((line, i) => {
      const span = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'tspan');
      span.setAttribute('x', x);
      span.setAttribute('dy', i === 0 ? '0' : '14');
      span.textContent = line;
      return span;
    }),
  );
}
