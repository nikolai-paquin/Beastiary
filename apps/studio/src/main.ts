// The studio: the beasts by kind on the left, the chosen one on the stage, its recipe as sliders on the right.
// Address: ?beast=<id> &light=studio|water|dusk &view=shape|rig &clip=<name>|none &solo (the stage alone)
// &still=<seconds> (one frame at that time in the clip, for screenshots that must not move).
// A beast is a model file and a recipe (beasts/model/<id>/): the shape is the model's, the rest is the recipe's.
import '@natural-textures/core/all';
import type { MaterialPreset } from '@natural-textures/core';
import { blank, changed, fields, get, GROUPS, reset, set, validate, type Recipe, type Value } from '@beastiary/core';
import categories from '../../../beasts/groups.json';
import { exportGLB, picturesOf, type Picture } from '@beastiary/export';
import { createFurCoat } from '@beastiary/three/fur';
import { createBeast, createShoal, createStage, loadModel, reliefFrom, LIGHTINGS, type Beast, type Lighting, type ModelAsset, type Shoal } from '@beastiary/three';
import { createInspector } from './inspector';
import { createPalette, type Command } from './palette';
import { History } from './state';
import { copy, toast, topBar } from './ui';
import type { StudioApi } from './api';

// The beasts on disk, and the Natural Textures presets a body can wear (the animal families).
const found = import.meta.glob('../../../beasts/*/*/recipe.json', { eager: true, import: 'default' }) as Record<string, Recipe>;
const presetFiles = import.meta.glob(['@natural-textures/materials/fish/*/preset.json', '@natural-textures/materials/animal/*/preset.json', '@natural-textures/materials/leather/*/preset.json'], { eager: true, import: 'default' }) as Record<string, MaterialPreset>;
// (a model beast's file sits beside its recipe; it is fetched when the beast is first chosen)
const modelFiles = import.meta.glob('../../../beasts/*/*/*.glb', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
// (a model with jointed limbs has its labels in limbs.json: scripts/limbs.mjs)
const limbFiles = import.meta.glob('../../../beasts/*/*/limbs.json', { eager: true, import: 'default' }) as Record<string, Parameters<typeof loadModel>[1]>;
const models = new Map<string, Promise<ModelAsset>>(), loaded = new Map<string, ModelAsset>(), origin = new Map<string, string>();
const modelUrl = (r: Recipe) => { const folder = origin.get(r.id) ?? r.id; return modelFiles[`../../../beasts/${r.kind}/${folder}/${String(get(r, 'model.file'))}`]; };
const modelFor = async (r: Recipe) => {
  if (r.kind !== 'model') return;
  const url = modelUrl(r);
  if (!url) throw new Error(`${r.id}: no file "${String(get(r, 'model.file'))}" beside the recipe`);
  if (!models.has(url)) models.set(url, loadModel(url, limbFiles[`../../../beasts/${r.kind}/${origin.get(r.id) ?? r.id}/limbs.json`]));
  loaded.set(r.id, await models.get(url)!);
};
const presets = new Map<string, MaterialPreset>();
for (const p of Object.values(presetFiles)) presets.set(`${p.family}/${p.id}`, p);
// (fur is drawn as shells of hairs, which a beast does not carry yet)
const wearable = ['own', ...presets.keys()].filter((id) => (presets.get(id) as { structure?: { type?: string } } | undefined)?.structure?.type !== 'fur').sort((a, b) => (a === 'own' ? -1 : b === 'own' ? 1 : a.localeCompare(b)));

const saved = new Map<string, Recipe>(), work = new Map<string, History<Recipe>>();
for (const r of Object.values(found)) { const errors = validate(r); if (errors.length) console.warn(`${r.id}: ${errors.join('; ')}`); else { saved.set(r.id, r); work.set(r.id, new History(r)); } }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const stageEl = $('stage'), labelEl = $('label'), listEl = $('list'), filterEl = $<HTMLInputElement>('filter');
if (params.has('solo')) document.body.classList.add('solo');

const stage = await createStage(stageEl, { lighting: (params.get('light') as Lighting) ?? 'studio', still: params.has('still') ? Number(params.get('still')) : undefined });
if (!stage) stageEl.append(Object.assign(document.createElement('p'), { className: 'none', textContent: 'This studio draws with WebGPU, which this browser does not have. Try a current Chrome, Edge or Safari.' }));
window.__backend = stage ? 'webgpu' : 'none';

let id = '', beast: Beast | null = null, view: 'shape' | 'rig' = params.get('view') === 'rig' ? 'rig' : 'shape', light: Lighting = (params.get('light') as Lighting) ?? 'studio';
let detail = 1, shoal: Shoal | null = null;
let clip: string | null = params.get('clip') === 'none' ? null : params.get('clip') ?? '';
const listeners = new Set<(e: { id: string; recipe: Recipe; edited: boolean }) => void>();
const now = () => work.get(id)!.current;
const edited = (k = id) => JSON.stringify(work.get(k)?.current) !== JSON.stringify(saved.get(k));

// The list.
const OWN: string[] = (categories as { groups: string[] }).groups;
const folded = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('beastiary.folded') ?? '[]') as string[]; } catch { return []; } })());
const paintList = () => {
  const q = filterEl.value.trim().toLowerCase(), rows: HTMLElement[] = [];
  let any = false;
  // By shelf: the bestiary's own shelves in their order, then any other a recipe names, then the unshelved. A shelf
  // folds shut with a click on its name (kept for the next visit); a filter opens every shelf it finds something on.
  const all = [...work.values()].map((h) => h.current), shelfOf = (r: Recipe) => r.group ?? 'Unsorted';
  // (the owner's categories first, in their order (beasts/groups.json: these have a shelf even while empty), then the
  // bestiary's other usual ones, then any a recipe names besides)
  const usual = [...new Set([...OWN, ...(GROUPS as readonly string[])])];
  const shelves = [...usual, ...[...new Set(all.map(shelfOf))].filter((g) => !usual.includes(g)).sort((a, b) => (a === 'Unsorted' ? 1 : b === 'Unsorted' ? -1 : a.localeCompare(b)))];
  for (const shelf of shelves) {
    const of = all.filter((r) => shelfOf(r) === shelf && (!q || r.name.toLowerCase().includes(q) || r.id.includes(q) || shelf.toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
    if (!of.length) {
      // (one of the owner's categories with nothing in it yet: its shelf stands empty, unless the list is being filtered)
      if (q || !OWN.includes(shelf)) continue;
      any = true;
      const bare = Object.assign(document.createElement('p'), { className: 'kind shelf-empty', textContent: shelf });
      bare.append(Object.assign(document.createElement('span'), { textContent: '0' }));
      rows.push(bare, Object.assign(document.createElement('p'), { className: 'empty', textContent: 'None yet' }));
      continue;
    }
    any = true;
    const shut = !q && folded.has(shelf) && !of.some((r) => r.id === id);
    const head = Object.assign(document.createElement('button'), { type: 'button', className: `kind shelf${shut ? ' shut' : ''}`, textContent: shelf, title: shut ? 'Open this shelf' : 'Fold this shelf' });
    head.setAttribute('aria-expanded', String(!shut));
    head.append(Object.assign(document.createElement('span'), { textContent: String(of.length) }));
    head.addEventListener('click', () => { if (folded.has(shelf)) folded.delete(shelf); else folded.add(shelf); try { localStorage.setItem('beastiary.folded', JSON.stringify([...folded])); } catch { /* no storage: the fold lasts this visit */ } paintList(); });
    rows.push(head);
    if (shut) continue;
    for (const r of of) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: `item${edited(r.id) ? ' edited' : ''}`, textContent: r.name });
      b.setAttribute('aria-current', String(r.id === id));
      b.addEventListener('click', () => void choose(r.id));
      rows.push(b);
    }
  }
  listEl.replaceChildren(...rows);
  $('none-found').hidden = any;
};
filterEl.addEventListener('input', paintList);

// The label under the stage.
const paintLabel = () => {
  if (!beast || beast.recipe.id !== id) return;
  const r = now(), g = beast.geometry, size = `${(Number(get(r, 'size.length')) * 100).toFixed(0)} cm long`;
  const stat = (k: string, v: string) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  labelEl.innerHTML = `<div class="title"><h1></h1><span>${r.kind}</span>${edited() ? '<span class="badge">Edited</span>' : ''}${beast.missing ? `<span class="warn">No material “${beast.missing}”</span>` : ''}</div>
    <dl class="stats">${stat('Triangles', g.stats.triangles.toLocaleString('en'))}${stat('Joints', String(g.stats.joints))}${stat('Size', size)}${stat('Wears', String(get(r, 'surface.material')))}${shoal ? stat(shoal.form === 'school' ? 'School' : 'Shoal', `${shoal.count} fish, ${shoal.triangles.toLocaleString('en')} triangles, 1 draw`) : ''}</dl>`;
  labelEl.querySelector('h1')!.textContent = r.name;
};

const speedOf = (r: Recipe) => Number(get(r, 'motion.speed'));
const playNow = () => {
  if (!beast) return;
  const name = clip === '' ? beast.clips[0] : clip;
  beast.play(name && beast.clips.includes(name) ? name : null, speedOf(now()));
  paintClips();
};
// The clips, as a switch over the bottom left of the stage.
const clipBar = Object.assign(document.createElement('div'), { className: 'levels' });
const paintClips = () => {
  if (!beast) return;
  const seg = Object.assign(document.createElement('div'), { className: 'segments' });
  seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-label', 'Motion');
  for (const name of [null, ...beast.clips]) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Still' });
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(beast.playing === name));
    b.addEventListener('click', () => { clip = name; beast?.swim(null); pace.value = '1'; turn.value = '0'; playNow(); address(); });
    seg.append(b);
  }
  // (a swimmer can be driven by hand, as a game would drive it: how hard it swims, how tightly it turns)
  const swims = beast.clips.includes('swim');
  driveRow.hidden = !swims;
  // (and, while a shoal or a school is out, how many fish are in it)
  fishRow.hidden = !shoal;
  if (shoal) { fishCount.max = String(shoal.capacity); fishCount.value = String(shoal.count); fishLabel.textContent = `${shoal.form === 'school' ? 'School' : 'Shoal'} of ${shoal.count}`; }
  clipBar.replaceChildren(seg, driveRow, fishRow);
};
const slider = (label: string, min: number, max: number, value: number) => { const i = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: '0.01', value: String(value), title: label }); i.setAttribute('aria-label', label); i.style.width = '84px'; return i; };
const pace = slider('Pace: idle to full swim', 0, 1, 1), turn = slider('Turn: left to right', -1, 1, 0);
const driveRow = Object.assign(document.createElement('div'), { className: 'row' });
driveRow.append(Object.assign(document.createElement('span'), { className: 'readout', textContent: 'Pace' }), pace, Object.assign(document.createElement('span'), { className: 'readout', textContent: 'Turn' }), turn);
const fishCount = slider('How many fish', 1, 400, 80), fishLabel = Object.assign(document.createElement('span'), { className: 'readout', textContent: 'Fish' }), fishRow = Object.assign(document.createElement('div'), { className: 'row' });
fishCount.step = '1'; fishCount.style.width = '160px';
fishRow.append(fishLabel, fishCount);
fishCount.addEventListener('input', () => { if (!shoal) return; shoal.setCount(Number(fishCount.value)); fishLabel.textContent = `${shoal.form === 'school' ? 'School' : 'Shoal'} of ${shoal.count}`; paintLabel(); });
const driven = () => { beast?.swim({ pace: Number(pace.value), turn: Number(turn.value) }); paintClips(); };
pace.addEventListener('input', driven); turn.addEventListener('input', driven);
clipBar.addEventListener('pointerdown', (e) => e.stopPropagation());

// Showing a recipe: the same beast regrown when it can be, a new one when the kind changes.
const draw = () => {
  if (!stage) return;
  const r = now();
  try {
    if (beast && beast.recipe.id === r.id) { beast.set(r); stage.setBeast(beast, true); beast.play(beast.playing, speedOf(r)); }
    else { beast?.dispose(); beast = createBeast(r, { preset: (m) => presets.get(m), model: loaded.get(r.id), detail, fur: createFurCoat }); stage.setBeast(beast); playNow(); }
  } catch (e) { toast((e as Error).message); console.error(e); }
};
let queued = false;
const changedNow = (redraw = true) => {
  inspector.show(now()); paintLabel(); paintList();
  if (redraw && !queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); paintLabel(); }); }
  for (const fn of listeners) fn({ id, recipe: now(), edited: edited() });
};
const address = () => {
  const p = new URLSearchParams(location.search);
  p.set('beast', id);
  if (light === 'studio') p.delete('light'); else p.set('light', light);
  if (view === 'shape') p.delete('view'); else p.set('view', view);
  if (clip === '') p.delete('clip'); else p.set('clip', clip ?? 'none');
  history.replaceState(null, '', `?${p}`.replace(/=(&|$)/g, '$1'));
};
// (waits for frames to be drawn, but not for ever: a page that is off screen draws none)
const frames = (n: number) => new Promise<void>((done) => { if (!stage) return done(); const from = stage.drawn, until = performance.now() + 600; const wait = () => (stage.drawn - from >= n || performance.now() > until ? done() : setTimeout(wait, 16)); wait(); });
async function choose(next: string) {
  if (!work.has(next)) throw new Error(`No beast "${next}". Beasts: ${[...work.keys()].join(', ')}`);
  id = next;
  document.body.classList.add('growing');
  setShoal(false);
  inspector.show(now()); paintList(); address();
  try { await modelFor(now()); } catch (e) { toast((e as Error).message); console.error(e); }
  draw(); stage?.render(); paintLabel(); paintClips();
  document.title = `${now().name} — Beastiary Studio`;
  await frames(3);
  document.body.classList.remove('growing');
}

const edit = (path: string, value: Value, key = path): Value => {
  const { recipe, taken } = set(now(), path, value);
  work.get(id)!.push(recipe, key, performance.now());
  changedNow();
  return taken;
};
const inspector = createInspector($('panel'), $('help'), {
  value: (path) => (path === 'seed' ? now().seed : path === 'group' ? now().group ?? '' : get(now(), path)),
  groups: () => [...new Set([...OWN, ...GROUPS, ...[...work.values()].map((h) => h.current.group).filter((g): g is string => !!g)])],
  edit: (path, value) => { try { edit(path, value); } catch (e) { toast((e as Error).message); } },
  undo: () => { work.get(id)!.undo(); changedNow(); },
  redo: () => { work.get(id)!.redo(); changedNow(); },
  canUndo: () => work.get(id)!.canUndo, canRedo: () => work.get(id)!.canRedo,
  resetAll: () => { work.get(id)!.push(saved.get(id) ?? reset(now())); changedNow(); },
  randomise: () => edit('seed', Math.floor(Math.random() * 100000), ''), // (the studio's dice; the grower itself is never random)
  materials: () => wearable,
});

// The stage's buttons.
const save = async () => {
  if (!import.meta.env.DEV) return { ok: false, error: 'Saving needs the dev server (npm run dev)' };
  const res = await fetch('/__beast/save', { method: 'POST', body: JSON.stringify({ recipe: now() }) }).then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) }));
  if (res.ok) { saved.set(id, now()); paintLabel(); paintList(); }
  toast(res.ok ? `Saved ${res.file}` : res.error);
  return res;
};
const setView = (v: 'shape' | 'rig') => { view = v; stage?.showBones(v === 'rig'); bar.querySelector('[data-rig]')?.setAttribute('aria-pressed', String(v === 'rig')); address(); };
const setLight = (l: Lighting) => { if (!LIGHTINGS.includes(l)) throw new Error(`Lightings: ${LIGHTINGS.join(', ')}`); light = l; stage?.setLighting(l); address(); };
const museum = () => document.body.classList.toggle('museum');
// Export: the beast as it stands on the stage (its detail, its rig, its clips) with the model's own textures, and the
// normal map worked out from its colour where the model brought none.
const exportBytes = async (): Promise<Uint8Array> => {
  if (!beast) throw new Error('No beast to export');
  const r = now(), url = modelUrl(r), model = loaded.get(id);
  const toPng = async (canvas: HTMLCanvasElement | undefined | null): Promise<Picture | null> => { const blob = canvas && (await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))); return blob ? { mime: 'image/png', bytes: new Uint8Array(await blob.arrayBuffer()) } : null; };
  // (a model that came in pieces carries the one picture its pieces were packed into; any other, its file's own)
  const pictures = model?.packed ? { baseColor: await toPng(model.packed), normal: null } : url ? picturesOf(new Uint8Array(await (await fetch(url)).arrayBuffer())) : { baseColor: null, normal: null };
  let normal: Picture | null = pictures.normal;
  const bump = Number(get(r, 'surface.bump'));
  if (!normal && bump > 0 && model?.map) {
    normal = await toPng(reliefFrom(model.map)?.image as HTMLCanvasElement | undefined);
  }
  return exportGLB(beast.geometry, { name: r.id, baseColor: pictures.baseColor, normal, normalScale: bump, roughness: Number(get(r, 'surface.roughness')), extras: { recipe: r, detail } });
};
const exportFile = async () => {
  try {
    const bytes = await exportBytes(), a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'model/gltf-binary' })), download: `${id}${detail === 1 ? '' : detail === 0.5 ? '_half' : '_quarter'}.glb` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`Exported ${(bytes.length / 1e6).toFixed(1)} MB, ${beast!.geometry.stats.joints} joints, ${beast!.clips.length} clips`);
  } catch (e) { toast((e as Error).message); console.error(e); }
};
const DETAILS = [1, 0.5, 0.25];
const setDetail = (d: number) => { detail = d; beast?.setDetail(d); if (beast) stage?.setBeast(beast, true); paintLabel(); bar.querySelector('[data-detail] span')!.textContent = d === 1 ? 'Detail' : `Detail ${d}`; };
// A shoal (milling in a wheel) or a school (packed, travelling) of the chosen swimmer round it. `on` is false to take
// them away, 'wheel' or 'school' to bring one out (true is the wheel); the number of fish is kept from one to the next.
const setShoal = (on: boolean | 'wheel' | 'school', count?: number) => {
  const kept = count ?? shoal?.count ?? 80;
  shoal?.dispose(); shoal = null; stage?.setCompany(null);
  const model = loaded.get(id), form = on === true ? 'wheel' : on;
  // (in the studio a school's road is kept short, so it stays in sight of the stage)
  if (form && model) { try { shoal = createShoal(now(), model, { count: kept, capacity: 400, form, range: 6, rise: form === 'school' ? [0.2, 1.2] : undefined }); stage?.setCompany(shoal.object); } catch (e) { toast((e as Error).message); } }
  bar.querySelector('[data-shoal]')?.setAttribute('aria-pressed', String(shoal?.form === 'wheel'));
  bar.querySelector('[data-school]')?.setAttribute('aria-pressed', String(shoal?.form === 'school'));
  paintLabel(); paintClips();
};
stage?.onFrame((dt) => shoal?.update(dt));
const bar = topBar([
  { label: 'Rig', icon: 'bone', key: 'rig', title: 'Show the bones (R)', run: () => setView(view === 'rig' ? 'shape' : 'rig') },
  { label: 'Detail', icon: 'down', key: 'detail', title: 'The model for near, middle and far: full, half, quarter', run: () => { setDetail(DETAILS[(DETAILS.indexOf(detail) + 1) % DETAILS.length]); toast(`${beast?.geometry.stats.triangles.toLocaleString('en')} triangles`); } },
  { label: 'Shoal', icon: 'plant', key: 'shoal', title: 'This swimmer many times over, milling in a wheel (one draw call); the slider at the bottom left sets how many', run: () => setShoal(shoal?.form === 'wheel' ? false : 'wheel') },
  { label: 'School', icon: 'link', key: 'school', title: 'This swimmer many times over, packed close and travelling together; the slider at the bottom left sets how many', run: () => setShoal(shoal?.form === 'school' ? false : 'school') },
  { label: 'Light', icon: 'light', title: 'Next lighting: studio, water, dusk (L)', run: () => { setLight(LIGHTINGS[(LIGHTINGS.indexOf(light) + 1) % LIGHTINGS.length]); toast(`Light: ${light}`); } },
  { label: 'Copy recipe', icon: 'copy', title: 'Copy the recipe as JSON', run: async () => toast((await copy(JSON.stringify(now(), null, 2))) ? 'Recipe copied' : 'Could not copy') },
  { label: 'Export GLB', icon: 'down', title: 'Download the beast with its skeleton, clips and textures, at the detail shown', run: () => void exportFile() },
  { label: 'Save', icon: 'save', title: 'Write the recipe to its file (dev server only)', run: () => void save(), disabled: !import.meta.env.DEV },
  { label: 'Museum', icon: 'museum', title: 'The stage alone (F)', run: museum },
], 'Stage actions');
stageEl.append(bar, clipBar);

const palette = createPalette((): Command[] => [
  ...[...work.values()].map((h) => ({ id: `b-${h.current.id}`, group: h.current.kind, title: h.current.name, run: () => void choose(h.current.id) })),
  ...LIGHTINGS.map((l) => ({ id: `l-${l}`, group: 'Light', title: l, run: () => setLight(l) })),
  { id: 'rig', group: 'View', title: 'Show or hide the bones', hint: 'R', run: () => setView(view === 'rig' ? 'shape' : 'rig') },
  { id: 'save', group: 'Recipe', title: 'Save the recipe', run: () => void save() },
  { id: 'museum', group: 'View', title: 'Museum view', hint: 'F', run: museum },
]);
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName);
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); palette.toggle(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) work.get(id)!.redo(); else work.get(id)!.undo(); changedNow(); return; }
  if (typing || e.metaKey || e.ctrlKey || palette.isOpen) return;
  if (e.key === 'r') setView(view === 'rig' ? 'shape' : 'rig');
  else if (e.key === 'l') setLight(LIGHTINGS[(LIGHTINGS.indexOf(light) + 1) % LIGHTINGS.length]);
  else if (e.key === 'f') museum();
  else if (e.key === 'Escape') document.body.classList.remove('museum');
});
$('sheet').addEventListener('click', () => { const on = document.body.classList.toggle('sheet-open'); $('sheet').setAttribute('aria-expanded', String(on)); });

const api: StudioApi = {
  list: () => [...work.values()].map((h) => ({ id: h.current.id, name: h.current.name, kind: h.current.kind, group: h.current.group ?? '', edited: edited(h.current.id) })),
  select: choose,
  recipe: () => structuredClone(now()),
  saved: () => structuredClone(saved.get(id) ?? now()),
  fields: () => fields(now().kind),
  get: (path) => (path === 'seed' ? now().seed : path === 'group' ? now().group ?? '' : get(now(), path)),
  set: (path, value) => edit(path, value, ''),
  patch: (values) => {
    let r = now(); const taken: Record<string, Value> = {};
    for (const [path, value] of Object.entries(values)) { const out = set(r, path, value); r = out.recipe; taken[path] = out.taken; }
    work.get(id)!.push(r); changedNow();
    return taken;
  },
  reset: (path) => { work.get(id)!.push(path ? reset(now(), path) : saved.get(id) ?? reset(now())); changedNow(); },
  undo: () => { work.get(id)!.undo(); changedNow(); },
  redo: () => { work.get(id)!.redo(); changedNow(); },
  changed: () => changed(now()),
  create: async (kind, newId, options = {}) => {
    if (work.has(newId)) throw new Error(`There is already a beast "${newId}"`);
    const from = options.from ? work.get(options.from)?.current : undefined;
    if (options.from && !from) throw new Error(`No beast "${options.from}" to copy`);
    if (from && from.kind !== kind) throw new Error(`"${options.from}" is a ${from.kind}, not a ${kind}`);
    const r: Recipe = from ? { ...structuredClone(from), id: newId, name: options.name ?? newId } : blank(kind, newId, options.name ?? newId);
    if (options.group) r.group = options.group;
    const errors = validate(r); if (errors.length) throw new Error(errors.join('; '));
    if (from) origin.set(newId, origin.get(from.id) ?? from.id);
    work.set(newId, new History(r));
    await choose(newId);
  },
  setView, setLight: (l) => setLight(l as Lighting),
  setDetail, setShoal, swim: (drive) => beast?.swim(drive),
  exportGLB: exportBytes,
  clips: () => beast?.clips ?? [],
  play: (name) => { clip = name; playNow(); address(); },
  materials: () => wearable,
  screenshot: () => stage?.screenshot() ?? '',
  stats: () => (beast ? { ...beast.geometry.stats, metres: beast.geometry.unit * Math.max(...beast.geometry.bounds.max.map((v, i) => v - beast!.geometry.bounds.min[i])) } : {}),
  save,
  on: (_event, fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
window.beastiary = api;
// (for looking inside from the console: the stage, and the beast on it)
Object.assign(window, { __stage: stage }); Object.defineProperty(window, '__beast', { get: () => beast });

const first = params.get('beast') && work.has(params.get('beast')!) ? params.get('beast')! : [...work.keys()].sort()[0];
if (first) {
  await choose(first);
  if (view === 'rig') setView('rig');
} else labelEl.textContent = 'No beasts yet: put a model.glb and a recipe.json in beasts/model/<id>/';
window.__ready = true;
