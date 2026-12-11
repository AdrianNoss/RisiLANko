import { h } from './dom.ts';

/** Zeile mit Schalter (Material-Switch) für den Einstellungsdialog. */
export function switchRow(label: string, checked: boolean, onChange: (on: boolean) => void, hint = ''): HTMLElement {
  const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch-input' });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h(
    'label',
    { class: 'setting-row' },
    h('span', { class: 'setting-text' }, h('span', { class: 'setting-label' }, label), hint ? h('span', { class: 'setting-hint' }, hint) : ''),
    h('span', { class: 'switch' }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }, h('span', { class: 'switch-thumb' }))),
  );
}

/** Zeile mit Lautstärkeregler (0 bis 1). */
export function sliderRow(label: string, value: number, onInput: (v: number) => void): HTMLElement {
  const input = h('input', { type: 'range', min: '0', max: '1', step: '0.05', class: 'setting-slider', 'aria-label': label });
  input.value = String(value);
  const out = h('span', { class: 'setting-value' }, `${Math.round(value * 100)} %`);
  input.addEventListener('input', () => {
    out.textContent = `${Math.round(Number(input.value) * 100)} %`;
    onInput(Number(input.value));
  });
  return h('label', { class: 'setting-row slider-row' }, h('span', { class: 'setting-label' }, label), input, out);
}

/** Zeile mit Segment-Auswahl, z. B. für die Sprache. */
export function segmentRow<T extends string>(label: string, options: [T, string][], value: T, onChange: (v: T) => void): HTMLElement {
  const buttons = options.map(([v, text]) =>
    h('button', { type: 'button', class: 'segment', 'aria-pressed': String(v === value), onclick: () => select(v) }, text),
  );
  const select = (v: T) => {
    options.forEach(([ov], i) => buttons[i]!.setAttribute('aria-pressed', String(ov === v)));
    onChange(v);
  };
  return h('div', { class: 'setting-row' }, h('span', { class: 'setting-label' }, label), h('div', { class: 'segments', role: 'group', 'aria-label': label }, ...buttons));
}
