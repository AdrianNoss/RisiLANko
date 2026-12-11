import { t } from './i18n.ts';
import { h } from './dom.ts';

/**
 * Zoom und Verschieben für die Karte über die viewBox der SVG:
 * Mausrad zoomt zur Mausposition, Ziehen verschiebt, Knöpfe für +, − und
 * Gesamtansicht. Nach dem Ziehen wird der folgende Klick verschluckt, damit
 * kein Gebiet versehentlich gewählt wird.
 */
const MAX_ZOOM = 5;
const DRAG_THRESHOLD = 5;

export function attachZoom(container: HTMLElement, svg: SVGSVGElement): void {
  const base = svg.viewBox.baseVal;
  const full = { x: base.x, y: base.y, w: base.width, h: base.height };
  let view = { ...full };

  const apply = () => {
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    container.classList.toggle('zoomed', view.w < full.w - 0.5);
  };

  const clamp = () => {
    view.w = Math.min(full.w, Math.max(full.w / MAX_ZOOM, view.w));
    view.h = (view.w / full.w) * full.h;
    view.x = Math.min(full.x + full.w - view.w, Math.max(full.x, view.x));
    view.y = Math.min(full.y + full.h - view.h, Math.max(full.y, view.y));
  };

  // Zoom um einen Punkt in Kartenkoordinaten
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const w = view.w / factor;
    const hgt = (w / full.w) * full.h;
    view = { x: cx - ((cx - view.x) * w) / view.w, y: cy - ((cy - view.y) * hgt) / view.h, w, h: hgt };
    clamp();
    apply();
  };

  const toMap = (clientX: number, clientY: number) => {
    const r = svg.getBoundingClientRect();
    return { x: view.x + ((clientX - r.left) / r.width) * view.w, y: view.y + ((clientY - r.top) / r.height) * view.h };
  };

  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = toMap(e.clientX, e.clientY);
      zoomAt(e.deltaY < 0 ? 1.25 : 1 / 1.25, p.x, p.y);
    },
    { passive: false },
  );

  let drag: { id: number; x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
  let swallowClick = false;
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      svg.setPointerCapture(e.pointerId);
      container.classList.add('dragging');
    }
    const r = svg.getBoundingClientRect();
    view.x = drag.vx - (dx / r.width) * view.w;
    view.y = drag.vy - (dy / r.height) * view.h;
    clamp();
    apply();
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) swallowClick = true;
    drag = null;
    container.classList.remove('dragging');
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener(
    'click',
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
  // Mittlere Taste soll nicht den Browser-Bildlauf starten
  svg.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });

  const center = () => ({ x: view.x + view.w / 2, y: view.y + view.h / 2 });
  const button = (label: string, title: string, action: () => void) =>
    h('button', { type: 'button', class: 'zoom-btn', title, 'aria-label': title, onclick: action }, label);
  container.append(
    h(
      'div',
      { class: 'zoom-controls' },
      button('+', t('Hineinzoomen'), () => zoomAt(1.5, center().x, center().y)),
      button('−', t('Herauszoomen'), () => zoomAt(1 / 1.5, center().x, center().y)),
      button('⤢', t('Ganze Karte'), () => {
        view = { ...full };
        apply();
      }),
    ),
  );
}
