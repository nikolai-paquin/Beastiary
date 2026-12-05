// The inspector: the right-hand panel, built from the schema of the chosen beast's kind. Every control comes from a
// field (its label, range, step and help), so a new field in core appears here with no change to this file.
import { fields, groups, type Field, type Recipe, type Value } from '@beastiary/core';
import { el, enumRow, groupIn, nextId, rowOf, sliderRow, toggleRow, type Built, type Spec } from './controls';

export interface InspectorApi {
  /** The value now, the default where the recipe is silent. */
  value(path: string): Value;
  edit(path: string, value: Value): void;
  undo(): void; redo(): void; canUndo(): boolean; canRedo(): boolean;
  resetAll(): void; randomise(): void;
  /** The shelves a beast can be kept on. */
  groups(): string[];
  /** Ids of the materials a body can wear, as family/id. */
  materials(): string[];
}

const specOf = (f: Field): Spec => ({ key: f.path, label: f.label, type: f.type, min: f.min, max: f.max, step: f.step, unit: f.unit, default: f.default, options: f.options });

function colourRow(spec: Spec, onInput: (v: string) => void): Built {
  const id = nextId();
  const well = el('input', { type: 'color', id, className: 'well' }), hex = el('input', { type: 'text', className: 'hex', spellcheck: false, autocomplete: 'off', ariaLabel: `${spec.label} as hex` });
  const paint = (v: string) => { well.value = v; if (document.activeElement !== hex) hex.value = v; mark(v !== spec.default); };
  const { row, mark } = rowOf(spec, id, el('div', { className: 'colour' }, well, hex), () => { paint(String(spec.default)); onInput(String(spec.default)); });
  well.addEventListener('input', () => { paint(well.value); onInput(well.value); });
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') hex.blur(); e.stopPropagation(); });
  hex.addEventListener('change', () => { const v = hex.value.trim().toLowerCase(); if (/^#[0-9a-f]{6}$/.test(v)) { paint(v); onInput(v); } else hex.value = well.value; });
  return { row, set: (v) => paint(String(v)) };
}
/** A short piece of text (a file name). */
function textRow(spec: Spec, onInput: (v: string) => void): Built {
  const id = nextId(), box = el('input', { type: 'text', id, className: 'hex', spellcheck: false, autocomplete: 'off' });
  const paint = (v: string) => { if (document.activeElement !== box) box.value = v; mark(v !== spec.default); };
  const { row, mark } = rowOf(spec, id, box, () => { paint(String(spec.default)); onInput(String(spec.default)); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); e.stopPropagation(); });
  box.addEventListener('change', () => onInput(box.value.trim()));
  return { row, set: (v) => paint(String(v)) };
}
/** A choice from a long list (the materials), grouped by family. */
function pickRow(spec: Spec, options: string[], onInput: (v: string) => void): Built {
  const id = nextId(), select = el('select', { id });
  for (const o of options.filter((x) => !x.includes('/'))) select.append(el('option', { value: o, textContent: o === 'own' ? 'Its own texture' : o }));
  const families = [...new Set(options.filter((o) => o.includes('/')).map((o) => o.split('/')[0]))];
  for (const fam of families) {
    const g = el('optgroup', { label: fam });
    for (const o of options.filter((x) => x.startsWith(fam + '/'))) g.append(el('option', { value: o, textContent: o.split('/')[1].replace(/-/g, ' ') }));
    select.append(g);
  }
  const paint = (v: string) => {
    if (![...select.options].some((o) => o.value === v)) select.append(el('option', { value: v, textContent: `${v} (missing)` }));
    select.value = v; mark(v !== spec.default);
  };
  const { row, mark } = rowOf(spec, id, select, () => { paint(String(spec.default)); onInput(String(spec.default)); });
  select.addEventListener('change', () => { paint(select.value); onInput(select.value); });
  return { row, set: (v) => paint(String(v)) };
}

export function createInspector(panel: HTMLElement, help: HTMLElement, api: InspectorApi) {
  const open = new Map<string, boolean>(), group = groupIn(open);
  let bound: { path: string; control: Built }[] = [], kind = '', seed: HTMLInputElement | null = null, shelf: HTMLSelectElement | null = null, undoB: HTMLButtonElement | null = null, redoB: HTMLButtonElement | null = null, title: HTMLElement | null = null;
  const idle = help.textContent ?? '';
  const explain = (row: HTMLElement, f: Field) => {
    const say = () => { help.replaceChildren(el('b', {}, `${f.label}: `), f.help, ` (${f.path})`); };
    row.dataset.path = f.path;
    row.addEventListener('pointerenter', say); row.addEventListener('focusin', say);
    row.addEventListener('pointerleave', () => { help.textContent = idle; });
  };
  const build = (f: Field): Built => {
    const spec = specOf(f), send = (v: Value) => api.edit(f.path, v);
    if (f.path === 'surface.material') return pickRow(spec, api.materials(), send);
    if (f.type === 'colour') return colourRow(spec, send);
    if (f.type === 'bool') return toggleRow(spec, send);
    if (f.type === 'enum') return enumRow(spec, send);
    if (f.type === 'text') return textRow(spec, send);
    return sliderRow(spec, send);
  };
  const rebuild = (r: Recipe) => {
    kind = r.kind; bound = [];
    title = el('strong', {});
    undoB = el('button', { type: 'button', className: 'button quiet small', textContent: 'Undo', title: 'Undo (Cmd/Ctrl-Z)' });
    redoB = el('button', { type: 'button', className: 'button quiet small', textContent: 'Redo', title: 'Redo (Shift-Cmd/Ctrl-Z)' });
    const resetB = el('button', { type: 'button', className: 'button quiet small', textContent: 'Reset', title: 'Back to the saved recipe' });
    undoB.addEventListener('click', api.undo); redoB.addEventListener('click', api.redo); resetB.addEventListener('click', api.resetAll);
    const head = el('div', { className: 'ihead' }, title, undoB, redoB, resetB);
    // the seed, with a step either side and a throw of the dice
    seed = el('input', { type: 'text', className: 'seed', inputMode: 'numeric', ariaLabel: 'Seed' });
    const less = el('button', { type: 'button', className: 'step', textContent: '‹', ariaLabel: 'Seed down' }), more = el('button', { type: 'button', className: 'step', textContent: '›', ariaLabel: 'Seed up' });
    less.addEventListener('click', () => api.edit('seed', Number(api.value('seed')) - 1)); more.addEventListener('click', () => api.edit('seed', Number(api.value('seed')) + 1));
    seed.addEventListener('change', () => { const n = parseInt(seed!.value, 10); if (Number.isFinite(n)) api.edit('seed', n); });
    seed.addEventListener('keydown', (e) => { if (e.key === 'Enter') seed!.blur(); e.stopPropagation(); });
    const dice = el('button', { type: 'button', className: 'button', textContent: 'Randomise', title: 'A new seed' });
    dice.addEventListener('click', api.randomise);
    const seedRow = el('div', { className: 'row' }, el('label', {}, 'Seed'), el('div', { className: 'seedbox' }, less, seed, more));
    // (the shelf it is kept on in the list: only for finding it)
    shelf = el('select', { id: nextId(), ariaLabel: 'Group' });
    shelf.addEventListener('change', () => api.edit('group', shelf!.value));
    const shelfRow = el('div', { className: 'row', title: 'The shelf this beast is kept on in the list' }, el('label', { htmlFor: shelf.id }, 'Group'), shelf);
    const boxes = [group('Beast', shelfRow, seedRow, el('div', { className: 'actions' }, dice))];
    const list = fields(kind);
    for (const g of groups(kind)) {
      const rows = list.filter((f) => f.group === g).map((f) => { const control = build(f); explain(control.row, f); bound.push({ path: f.path, control }); return control.row; });
      boxes.push(group(g, ...rows));
    }
    panel.replaceChildren(head, ...boxes);
  };
  return {
    /** Shows a recipe: builds the panel when the kind changes, otherwise only moves the controls. */
    show(r: Recipe) {
      if (r.kind !== kind) rebuild(r);
      for (const b of bound) b.control.set(api.value(b.path));
      if (seed && document.activeElement !== seed) seed.value = String(r.seed);
      if (shelf) { shelf.replaceChildren(el('option', { value: '', textContent: 'Unsorted' }), ...api.groups().map((g) => el('option', { value: g, textContent: g }))); shelf.value = r.group ?? ''; }
      if (title) title.textContent = r.name;
      if (undoB) undoB.disabled = !api.canUndo();
      if (redoB) redoB.disabled = !api.canRedo();
    },
  };
}
