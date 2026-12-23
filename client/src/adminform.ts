import { type Control, createControl, type Field, type FormPage, formatValue, type GameSettings, readValue, sameValue, type Settings, type Value, writeValue } from './adminfields.ts';
import { notify, send } from './adminui.ts';
import { h } from './dom.ts';
import { t, tn } from './i18n.ts';

export interface FormOptions {
  page: FormPage;
  settings: Settings;
  /** Voreinstellung zum Vergleichen, null auf Seiten außerhalb der Voreinstellungen */
  preset: { name: string; settings: GameSettings } | null;
  /** eingebaute Voreinstellung „Standard“, liefert die Standardwerte */
  standard: GameSettings | null;
  onSaved: () => Promise<void>;
}

export interface Form {
  el: HTMLElement;
  dirty: () => boolean;
  save: () => Promise<boolean>;
}

interface Row {
  field: Field;
  control: Control;
  el: HTMLElement;
  marker: HTMLElement;
  error: HTMLElement;
}

/** Seite mit Einstellungen: Felder, Abweichungen, Speichern-Leiste. */
export function settingsForm(o: FormOptions): Form {
  const rows = new Map<string, Row>();
  const saved = (f: Field) => readValue(o.settings, f);
  const value = (path: string): Value => {
    const row = rows.get(path);
    if (row) return row.control.get();
    // Schalter auf einer anderen Seite: gespeicherter Stand
    return readValue(o.settings, { path, type: 'bool', label: '' });
  };
  const active = (f: Field): boolean => {
    if (!f.needs) return true;
    const parent = rows.get(f.needs);
    return !!value(f.needs) && (!parent || active(parent.field));
  };
  const changed = () => [...rows.values()].filter((r) => !sameValue(r.control.get(), saved(r.field)) || r.control.problem());

  const count = h('span', { class: 'adm-save-text', role: 'status' });
  const saveButton = h('button', { type: 'submit', class: 'primary' }, t('Speichern'));
  const discardButton = h('button', { type: 'button', class: 'text', onclick: () => {
    for (const r of rows.values()) r.control.set(saved(r.field));
    update();
  } }, t('Verwerfen'));
  const bar = h('div', { class: 'adm-savebar', hidden: true }, count, discardButton, saveButton);

  const problems = (): Map<string, string> => {
    const out = new Map<string, string>();
    for (const r of rows.values()) {
      const p = r.control.problem();
      if (p) out.set(r.field.path, p);
    }
    if (out.size === 0) for (const [path, text] of o.page.check?.(value) ?? []) out.set(path, text);
    return out;
  };

  const update = () => {
    for (const r of rows.values()) {
      const on = active(r.field);
      r.control.enable(on);
      // Ein ausgegrautes Feld lässt sich nicht mehr korrigieren.
      if (!on && r.control.problem()) r.control.set(saved(r.field));
      r.el.classList.toggle('off', !on);
      const base = o.preset ? readValue(o.preset.settings, r.field) : null;
      const differs = base !== null && !sameValue(r.control.get(), base);
      r.el.classList.toggle('differs', differs);
      r.marker.replaceChildren(
        ...(differs
          ? [
              h('span', {}, r.field.type === 'dice' ? t('Weicht von „{name}“ ab', { name: o.preset!.name }) : t('Bei „{name}“: {value}', { name: o.preset!.name, value: formatValue(r.field, base!) })),
              on ? h('button', { type: 'button', class: 'text', 'aria-label': t('{field} zurücksetzen', { field: r.field.label }), onclick: () => { r.control.set(base!); update(); } }, t('Zurücksetzen')) : '',
            ]
          : []),
      );
    }
    const bad = problems();
    for (const r of rows.values()) r.error.textContent = bad.get(r.field.path) ?? '';
    const n = changed().length;
    bar.hidden = n === 0;
    count.textContent = bad.size > 0 ? t('Bitte zuerst die markierten Felder korrigieren.') : tn(n, '{n} ungespeicherte Änderung', '{n} ungespeicherte Änderungen');
    count.classList.toggle('bad', bad.size > 0);
    saveButton.disabled = bad.size > 0;
  };

  const save = async (): Promise<boolean> => {
    if (changed().length === 0) return true;
    const bad = problems();
    if (bad.size > 0) {
      const row = rows.get([...bad.keys()][0]!)!;
      row.el.closest('details')?.setAttribute('open', '');
      row.el.scrollIntoView({ block: 'center' });
      row.el.querySelector<HTMLInputElement>('input[aria-invalid], input')?.focus();
      return false;
    }
    const body: Record<string, unknown> = {};
    for (const r of changed()) writeValue(body, r.field, r.control.get());
    saveButton.disabled = true;
    const error = await send('POST', '/api/admin/settings', body);
    saveButton.disabled = false;
    if (error) {
      notify(error, 'error');
      return false;
    }
    notify(o.page.saved);
    await o.onSaved();
    return true;
  };

  const buildRow = (f: Field): HTMLElement => {
    const id = `f-${f.path.replaceAll('.', '-')}`;
    const control = createControl(f, saved(f), id);
    const marker = h('div', { class: 'adm-marker' });
    const error = h('p', { class: 'adm-error', role: 'alert' });
    const standard = o.standard && f.type !== 'dice' ? t('Standard: {value}.', { value: formatValue(f, readValue(o.standard, f)) }) : '';
    const helpText = [f.help, standard].filter(Boolean).join(' ');
    const help = h('p', { class: 'adm-help', id: `${id}-help`, hidden: true }, helpText);
    const toggle = h('button', { type: 'button', class: 'adm-help-btn', 'aria-expanded': 'false', 'aria-controls': `${id}-help`, 'aria-label': t('Mehr zu {field}', { field: f.label }), onclick: () => {
      help.hidden = !help.hidden;
      toggle.setAttribute('aria-expanded', String(!help.hidden));
    } }, '?');
    const label = control.wide ? h('span', { class: 'adm-label' }, f.label) : h('label', { class: 'adm-label', for: id }, f.label);
    const el = h(
      'div',
      { class: `adm-field${control.wide ? ' wide' : ''}`, 'data-path': f.path },
      h('div', { class: 'adm-field-text' }, h('div', { class: 'adm-label-line' }, label, helpText ? toggle : ''), f.hint ? h('p', { class: 'hint' }, f.hint) : '', help),
      control.el,
      marker,
      error,
    );
    rows.set(f.path, { field: f, control, el, marker, error });
    return el;
  };

  const sections = o.page.sections.map((s) => {
    const fields = s.fields.map(buildRow);
    return s.advanced
      ? h('details', { class: 'panel adm-section' }, h('summary', {}, h('h3', {}, s.title)), ...fields)
      : h('section', { class: 'panel adm-section' }, h('h3', {}, s.title), ...fields);
  });
  const el = h('form', { class: 'adm-form', novalidate: true, onsubmit: (e: Event) => { e.preventDefault(); void save(); } }, ...sections, bar);
  el.addEventListener('input', update);
  el.addEventListener('change', update);
  // Abweichungen in zugeklappten Abschnitten nicht verstecken.
  update();
  for (const d of el.querySelectorAll('details')) d.open = !!d.querySelector('.differs');

  return { el, dirty: () => changed().length > 0, save };
}
