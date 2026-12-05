// The recipe: a small JSON that says what a beast is, and the schema that describes every number in it. One schema
// serves the studio's sliders, the command line and the validator, so an agent and a person edit through the same door.
// Kinds register themselves (model.ts): the table is open, so a later kind needs no change here.
import type { BeastGeometry } from './geometry';
import type { Random } from './random';

export type Value = number | string | boolean;
export interface Field {
  /** Where the value sits in the recipe, dotted: 'body.depth'. */
  path: string; label: string; group: string;
  type: 'number' | 'int' | 'colour' | 'enum' | 'bool' | 'text';
  min?: number; max?: number; step?: number; unit?: string; options?: readonly string[];
  default: Value;
  /** One plain sentence: what the value does. */
  help: string;
}
export interface Recipe {
  version: 1; id: string; name: string; kind: string; seed: number;
  /** Which shelf of the bestiary it is kept on (Fish, Birds, Animals ...). Only for finding it: it changes nothing about the beast. */
  group?: string;
  [group: string]: unknown;
}
/** Reads a value by its path, already filled with the default where the recipe is silent. */
export type Read = { n(path: string): number; s(path: string): string; b(path: string): boolean };
/** A mesh made elsewhere (a sculpted or generated model) that a kind may be handed to rig and move. */
export interface ModelSource {
  positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array;
  /** For the limbs rig: the model's limb segments, the body first and each limb from the body outward (a parent
   * before its children), and for every triangle the segment it belongs to. Made by scripts/limbs.mjs. */
  limbs?: { segments: { name: string; parent: number; limb: string; role: string }[]; triangles: Uint8Array };
}
export type Grower = (read: Read, rng: Random, detail: number, source?: ModelSource) => BeastGeometry;

const KINDS = new Map<string, { fields: Field[]; grow: Grower; about: string }>();
/** Adds a kind of beast: its fields and the function that grows it. */
export function registerKind(kind: string, about: string, fields: Field[], grow: Grower) {
  const seen = new Set<string>();
  for (const f of fields) { if (seen.has(f.path)) throw new Error(`${kind}: field ${f.path} is listed twice`); seen.add(f.path); }
  KINDS.set(kind, { fields, grow, about });
}
export const kinds = () => [...KINDS.keys()];
export const aboutKind = (kind: string) => KINDS.get(kind)?.about ?? '';
export const growerOf = (kind: string) => KINDS.get(kind)?.grow;
/** Every field of a kind, in the order the inspector shows them. */
export function fields(kind: string): Field[] {
  const k = KINDS.get(kind);
  if (!k) throw new Error(`Unknown kind "${kind}". Kinds: ${kinds().join(', ')}`);
  return k.fields;
}
export const groups = (kind: string) => [...new Set(fields(kind).map((f) => f.group))];

// Field helpers, so a kind's list reads as a table.
export const num = (path: string, label: string, group: string, min: number, max: number, step: number, def: number, help: string, unit?: string): Field => ({ path, label, group, type: 'number', min, max, step, default: def, help, unit });
export const int = (path: string, label: string, group: string, min: number, max: number, def: number, help: string): Field => ({ path, label, group, type: 'int', min, max, step: 1, default: def, help });
export const colour = (path: string, label: string, group: string, def: string, help: string): Field => ({ path, label, group, type: 'colour', default: def, help });
export const bool = (path: string, label: string, group: string, def: boolean, help: string): Field => ({ path, label, group, type: 'bool', default: def, help });
export const choice = (path: string, label: string, group: string, options: readonly string[], def: string, help: string): Field => ({ path, label, group, type: 'enum', options, default: def, help });
export const text = (path: string, label: string, group: string, def: string, help: string): Field => ({ path, label, group, type: 'text', default: def, help });

/** The marks a coat can carry over its material. */
export const MARKS = ['none', 'bands', 'stripes', 'blotches', 'spots', 'marble'] as const;
/** The fields every kind shares: which Natural Textures material the body wears, and the coat painted over it. */
export function coatFields(d: { material: string; scale?: number; tint?: string; tintAmount?: number; back?: string; backAmount?: number; belly?: string; bellyAmount?: number; mark?: string; markColor?: string }): Field[] {
  return [
    text('surface.material', 'Material', 'Surface', d.material, 'What the body wears: "own" for the model\'s painted texture, or a Natural Textures preset as family/id (animal/shark-skin).'),
    num('surface.scale', 'Pattern size', 'Surface', 0.2, 8, 0.05, d.scale ?? 1, 'How many times the material repeats along the body: higher gives smaller scales or finer grain.'),
    num('surface.relief', 'Relief', 'Surface', 0, 2, 0.05, 1, 'How deep the material\'s relief stands, against the preset\'s own.'),
    num('surface.gloss', 'Wet gloss', 'Surface', 0, 1, 0.01, 0.4, 'A clear wet film over the body: 0 is dry, 1 is fresh from the water.'),
    colour('pattern.tint', 'Body colour', 'Coat', d.tint ?? '#808080', 'The colour the whole body is turned toward, keeping the material\'s light and dark.'),
    num('pattern.tintAmount', 'Body colour amount', 'Coat', 0, 1, 0.01, d.tintAmount ?? 0, 'How far the body is turned to the body colour: 0 leaves the material as it is.'),
    colour('pattern.back', 'Back colour', 'Coat', d.back ?? '#20262a', 'The colour of the back, above the shade line.'),
    num('pattern.backAmount', 'Back amount', 'Coat', 0, 1, 0.01, d.backAmount ?? 0, 'How strongly the back colour covers the material.'),
    colour('pattern.belly', 'Belly colour', 'Coat', d.belly ?? '#e8e2d2', 'The colour of the belly or underside, below the shade line.'),
    num('pattern.bellyAmount', 'Belly amount', 'Coat', 0, 1, 0.01, d.bellyAmount ?? 0, 'How strongly the belly colour covers the material.'),
    num('pattern.line', 'Shade line', 'Coat', -1, 1, 0.01, 0, 'Where back turns to belly: -1 is the bottom, 1 the top.'),
    num('pattern.lineSoft', 'Shade softness', 'Coat', 0.02, 1, 0.01, 0.35, 'How gradually back turns to belly.'),
    choice('pattern.mark', 'Marks', 'Coat', MARKS, d.mark ?? 'none', 'The kind of marking laid over the body.'),
    colour('pattern.markColor', 'Mark colour', 'Coat', d.markColor ?? '#1a1410', 'The colour of the marks.'),
    num('pattern.markAmount', 'Mark amount', 'Coat', 0, 1, 0.01, 0.8, 'How strongly the marks cover the material.'),
    num('pattern.markScale', 'Mark size', 'Coat', 0.2, 12, 0.05, 2, 'How many marks there are: higher is more and smaller.'),
    num('pattern.markCover', 'Mark cover', 'Coat', 0, 1, 0.01, 0.5, 'How much of the body the marks take.'),
    num('pattern.markSoft', 'Mark softness', 'Coat', 0.01, 1, 0.01, 0.15, 'How soft the edge of a mark is.'),
    num('pattern.markFade', 'Marks fade below', 'Coat', 0, 1, 0.01, 0.5, 'How much the marks fade toward the belly.'),
  ];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const HEAD = new Set(['version', 'id', 'name', 'kind', 'seed', 'group']);
/** The shelves of the bestiary, in the order the studio lists them. A recipe may name another; these are the ones offered. */
export const GROUPS = ['Fish', 'Sharks', 'Sea Mammals', 'Crabs & Lobsters', 'Jellyfish', 'Birds', 'Animals', 'Reptiles', 'Insects', 'Monsters'] as const;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** The field at a path, or an error that names the nearest paths. */
export function fieldFor(kind: string, path: string): Field {
  const list = fields(kind), f = list.find((x) => x.path === path);
  if (f) return f;
  const tail = path.split('.').pop()!.toLowerCase();
  const near = list.filter((x) => x.path.toLowerCase().includes(tail) || x.label.toLowerCase().includes(tail)).slice(0, 5).map((x) => x.path);
  throw new Error(`No field "${path}" on a ${kind}.${near.length ? ` Did you mean: ${near.join(', ')}?` : ''}`);
}

/** A value made to fit its field: numbers clamped and set to the step, colours and choices checked. Throws when it cannot be made to fit. */
export function coerce(f: Field, v: unknown): Value {
  if (f.type === 'number' || f.type === 'int') {
    const n = typeof v === 'number' ? v : parseFloat(String(v));
    if (!Number.isFinite(n)) throw new Error(`${f.path} takes a number, not "${v}"`);
    const lo = f.min ?? -Infinity, hi = f.max ?? Infinity, step = f.step ?? 0;
    let x = Math.min(hi, Math.max(lo, n));
    if (step) x = Math.min(hi, Math.max(lo, Math.round((x - (f.min ?? 0)) / step) * step + (f.min ?? 0)));
    return f.type === 'int' ? Math.round(x) : Number(x.toFixed(6));
  }
  if (f.type === 'bool') {
    if (typeof v === 'boolean') return v;
    if (v === 'true' || v === 'on' || v === '1' || v === 1) return true;
    if (v === 'false' || v === 'off' || v === '0' || v === 0) return false;
    throw new Error(`${f.path} takes true or false, not "${v}"`);
  }
  const s = String(v);
  if (f.type === 'colour') { if (!HEX.test(s)) throw new Error(`${f.path} takes a colour as #rrggbb, not "${s}"`); return s.toLowerCase(); }
  if (f.type === 'enum') { if (!f.options!.includes(s)) throw new Error(`${f.path} takes one of ${f.options!.join(', ')}, not "${s}"`); return s; }
  return s;
}

const raw = (r: Recipe, path: string): unknown => { const [g, k] = path.split('.'); return (r[g] as Record<string, unknown> | undefined)?.[k]; };
/** The value at a path, the default where the recipe is silent. */
export function get(r: Recipe, path: string): Value {
  const f = fieldFor(r.kind, path), v = raw(r, path);
  return v === undefined ? f.default : (v as Value);
}
/** A copy of the recipe with the value set; `taken` is what was stored after clamping. A value equal to the default is left out of the recipe. */
export function set(r: Recipe, path: string, value: unknown): { recipe: Recipe; taken: Value } {
  if (HEAD.has(path)) {
    const out = clone(r);
    if (path === 'seed') { const n = Math.round(Number(value)); if (!Number.isFinite(n)) throw new Error('seed takes a whole number'); out.seed = n; return { recipe: out, taken: n }; }
    if (path === 'name') { out.name = String(value); return { recipe: out, taken: out.name }; }
    if (path === 'group') { const g = String(value).trim(); if (g) out.group = g.slice(0, 40); else delete out.group; return { recipe: out, taken: out.group ?? '' }; }
    throw new Error(`${path} cannot be changed`);
  }
  const f = fieldFor(r.kind, path), taken = coerce(f, value), out = clone(r), [g, k] = path.split('.');
  const group = { ...((out[g] as Record<string, Value>) ?? {}) };
  if (taken === f.default) delete group[k]; else group[k] = taken;
  if (Object.keys(group).length) out[g] = group; else delete out[g];
  return { recipe: out, taken };
}
/** A copy with the path back at its default (or every path, with none given). */
export function reset(r: Recipe, path?: string): Recipe {
  if (!path) return { version: 1, id: r.id, name: r.name, kind: r.kind, seed: r.seed, ...(r.group ? { group: r.group } : {}) };
  return set(r, path, fieldFor(r.kind, path).default).recipe;
}
/** A new recipe of a kind, everything at its default. */
export const blank = (kind: string, id: string, name = id): Recipe => { fields(kind); return { version: 1, id, name, kind, seed: 1 }; };
/** The paths a recipe sets away from the defaults, with their values. */
export function changed(r: Recipe): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const f of fields(r.kind)) { const v = raw(r, f.path); if (v !== undefined && v !== f.default) out[f.path] = v as Value; }
  return out;
}

/** What is wrong with a recipe, in plain English; an empty list when it is sound. */
export function validate(input: unknown): string[] {
  const errors: string[] = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return ['A recipe is a JSON object'];
  const r = input as Record<string, unknown>;
  if (r.version !== 1) errors.push('version must be 1');
  if (typeof r.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(r.id)) errors.push('id must be lower-case letters, digits and hyphens');
  if (typeof r.name !== 'string' || !r.name) errors.push('name is missing');
  if (typeof r.seed !== 'number' || !Number.isInteger(r.seed)) errors.push('seed must be a whole number');
  if (r.group !== undefined && (typeof r.group !== 'string' || !r.group.trim() || r.group.length > 40)) errors.push('group must be a short name, such as Fish');
  if (typeof r.kind !== 'string' || !KINDS.has(r.kind)) { errors.push(`kind must be one of ${kinds().join(', ')}`); return errors; }
  const list = fields(r.kind), byPath = new Map(list.map((f) => [f.path, f]));
  for (const [g, group] of Object.entries(r)) {
    if (HEAD.has(g)) continue;
    if (!group || typeof group !== 'object' || Array.isArray(group)) { errors.push(`${g} must be an object`); continue; }
    for (const [k, v] of Object.entries(group as Record<string, unknown>)) {
      const f = byPath.get(`${g}.${k}`);
      if (!f) { errors.push(`${g}.${k} is not a field of a ${r.kind}`); continue; }
      try { const c = coerce(f, v); if (c !== v) errors.push(`${g}.${k} is ${JSON.stringify(v)}; the nearest value it can take is ${JSON.stringify(c)}`); } catch (e) { errors.push((e as Error).message); }
    }
  }
  return errors;
}

/** The reader a grower is handed: every path answered, the default where the recipe is silent. */
export function reader(r: Recipe): Read {
  const at = (path: string) => get(r, path);
  return { n: (p) => Number(at(p)), s: (p) => String(at(p)), b: (p) => Boolean(at(p)) };
}
