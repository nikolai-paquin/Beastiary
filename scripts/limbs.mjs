#!/usr/bin/env node
// Makes a model's limbs.json: which limb segment each of its triangles belongs to.
//
//   node scripts/limbs.mjs beasts/model/<id>
//
// The folder holds model.glb (the beast as it is drawn) and parts-map.json (which pieces make each limb, from the
// body outward). The pieces come from one of two places:
//  - segmented.glb, the same mesh cut into pieces by Tripo's part segmentation, beside a model.glb that is one mesh
//    with its full texture. The pieces are then only labels: each triangle of model.glb takes the piece of the
//    nearest triangle in segmented.glb, so the drawn model keeps its one texture.
//  - model.glb itself, when the only copy the owner has is the one in pieces: each triangle is its own piece's.
//
// A limb in the map is either spelled out, `"segments": [[2], [10], [13, 17]]` (pieces by Tripo's number, a list for
// each segment from the body outward), or found: `"from": [14]` names the piece (or pieces) where the limb leaves the
// body, the script follows the pieces that touch outward from there, and cuts the run into segments at the shares of
// its length given in `"cuts"` (default [0.34, 0.62]: three segments). `"body": [...]` names the pieces of the trunk,
// which a found limb never enters; every piece no limb takes is the body's too. `"via": [39, 34]` names more pieces
// that are the limb's for certain, where limbs lie against each other. `"parent": "leg_l3"` hangs a limb on
// another limb's first segment and not on the body (two legs that share one thigh piece).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** A GLB's meshes as plain arrays, one entry per mesh node, in file order. */
function readGlb(file) {
  const b = readFileSync(file), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8')), bin = b.subarray(20 + jl + 8);
  const acc = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType], stride = v.byteStride ?? size * n, out = a.componentType === 5126 ? new Float32Array(a.count * n) : new Uint32Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const p = off + k * stride + c * size; out[k * n + c] = a.componentType === 5126 ? bin.readFloatLE(p) : a.componentType === 5125 ? bin.readUInt32LE(p) : a.componentType === 5123 ? bin.readUInt16LE(p) : bin.readUInt8(p); }
    return out;
  };
  // (in the order a walk of the scene meets them, which is the order the adapter's loader joins them in)
  const pieces = [], walk = (index) => {
    const n = j.nodes[index];
    if (n.mesh !== undefined) for (const p of j.meshes[n.mesh].primitives) { const positions = acc(p.attributes.POSITION); pieces.push({ name: n.name ?? '', positions, indices: p.indices !== undefined ? acc(p.indices) : Uint32Array.from({ length: positions.length / 3 }, (_, i) => i) }); }
    for (const c of n.children ?? []) walk(c);
  };
  for (const n of j.scenes[j.scene ?? 0].nodes) walk(n);
  return pieces;
}

const dir = resolve(process.argv[2] ?? '');
if (!process.argv[2]) { console.error('usage: node scripts/limbs.mjs beasts/model/<id>'); process.exit(1); }
const model = readGlb(resolve(dir, 'model.glb')), own = !existsSync(resolve(dir, 'segmented.glb')), cut = own ? model : readGlb(resolve(dir, 'segmented.glb')), map = JSON.parse(readFileSync(resolve(dir, 'parts-map.json'), 'utf8'));
if (!own && model.length !== 1) throw new Error(`model.glb holds ${model.length} meshes; with a segmented.glb beside it, it must be one`);
if (own && model.length < 2) throw new Error('model.glb is one mesh and there is no segmented.glb to label it from');

// Tripo names its pieces tripo_part_N; the map names them by N.
const pieceOf = new Map(), numberOf = [];
cut.forEach((pc, i) => { const m = /(\d+)$/.exec(pc.name), n = m ? Number(m[1]) : i; pieceOf.set(n, i); numberOf[i] = n; });
const piece = (n, where) => { if (!pieceOf.has(n)) throw new Error(`${where}: there is no piece ${n}`); return pieceOf.get(n); };

// Which pieces touch: they share a point exactly (pieces cut from one mesh do) or, failing that, come within a few
// thousandths of the model's size of each other (pieces that are separate shells).
const touching = (cell) => {
  const cells = new Map(), adj = cut.map(() => new Set());
  cut.forEach((pc, i) => { const seen = new Set(); for (let v = 0; v < pc.positions.length; v += 3) { const k = `${Math.round(pc.positions[v] / cell)},${Math.round(pc.positions[v + 1] / cell)},${Math.round(pc.positions[v + 2] / cell)}`; if (seen.has(k)) continue; seen.add(k); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); } });
  for (const l of cells.values()) for (const a of l) for (const c of l) if (a !== c) adj[a].add(c);
  return adj;
};
const joined = touching(0.00005), near = touching(0.006);
const centre = cut.map((pc) => { const c = [0, 0, 0], n = pc.positions.length / 3; for (let v = 0; v < pc.positions.length; v++) c[v % 3] += pc.positions[v] / n; return c; });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Segments: the body first, then each limb from the body outward, so a parent always comes before its children.
const segments = [{ name: 'body', parent: -1, limb: '', role: 'body' }], segmentOfPiece = new Map(), firstOf = new Map();
const trunk = new Set((map.body ?? []).map((n) => piece(n, 'body')));
// (no found limb may wander into a piece another limb starts from, or is spelled out with)
const claimed = new Set(trunk);
for (const limb of map.limbs) for (const n of [...(limb.from ?? []), ...(limb.via ?? []), ...(limb.segments ?? []).flat(), ...(limb.finger ?? [])]) claimed.add(piece(n, limb.name));
const take = (limb, lists) => {
  lists = lists.filter((l) => l.length);
  lists.forEach((list, k) => {
    const up = k === 0 ? (limb.parent ? firstOf.get(limb.parent) : 0) : segments.length - 1;
    if (up === undefined) throw new Error(`${limb.name}: its parent ${limb.parent} must come before it in the map`);
    const id = segments.push({ name: `${limb.name}_${k + 1}`, parent: up, limb: limb.name, role: limb.role }) - 1;
    if (k === 0) firstOf.set(limb.name, id);
    for (const p of list) { if (segmentOfPiece.has(p)) throw new Error(`piece ${numberOf[p]} is taken twice (${limb.name})`); segmentOfPiece.set(p, id); }
  });
};
// Found limbs grow together, each piece going to the limb it is nearest along the chain of touching pieces (Dijkstra,
// "A note on two problems in connexion with graphs", 1959; a step's length is the distance between the two pieces'
// middles): two legs that brush against each other part way along do not take each other's pieces. `via` names pieces
// that are the limb's for certain, where the touching alone would leave it in doubt.
const found = map.limbs.filter((l) => !l.segments).map((limb) => ({ limb, roots: limb.from.map((n) => piece(n, limb.name)), got: new Set() }));
const reach = new Map(), owner = new Map(), open = [];
for (const f of found) for (const p of [...f.roots, ...(f.limb.via ?? []).map((n) => piece(n, f.limb.name))]) { reach.set(p, 0); owner.set(p, f); open.push(p); }
while (open.length) {
  let k = 0; for (let i = 1; i < open.length; i++) if (reach.get(open[i]) < reach.get(open[k])) k = i;
  const a = open.splice(k, 1)[0];
  for (const c of new Set([...joined[a], ...near[a]])) {
    if (claimed.has(c)) continue;
    // (a piece that is joined to the trunk is the trunk's, unless a limb starts there)
    if ([...joined[c]].some((t) => trunk.has(t))) continue;
    const d = reach.get(a) + dist(centre[a], centre[c]);
    if (d < (reach.get(c) ?? Infinity)) { if (!reach.has(c)) open.push(c); reach.set(c, d); owner.set(c, owner.get(a)); }
  }
}
// (a stray piece that touches nothing, such as the cut-off tip of a leg, goes to the limb with a piece closest by)
for (let i = 0; i < cut.length; i++) {
  if (owner.has(i) || claimed.has(i) || !map.body) continue;
  let best = 0.08, to = null;
  for (const [p, f] of owner) { const d = dist(centre[i], centre[p]); if (d < best) { best = d; to = f; } }
  if (to) owner.set(i, to);
}
for (const [p, f] of owner) f.got.add(p);
for (const limb of map.limbs) {
  if (limb.segments) { take(limb, limb.segments.map((l) => l.map((n) => piece(n, limb.name)))); continue; }
  const { roots, got } = found.find((f) => f.limb === limb), finger = (limb.finger ?? []).map((n) => piece(n, limb.name));
  // where the limb leaves the body, and how far along it each piece lies
  const start = roots.reduce((s, p) => s.map((x, k) => x + centre[p][k] / roots.length), [0, 0, 0]), far = Math.max(...[...got].map((p) => dist(centre[p], start))) || 1;
  const cuts = limb.cuts ?? [0.34, 0.62], lists = cuts.concat(Infinity).map(() => []);
  for (const p of got) { const t = roots.includes(p) ? 0 : dist(centre[p], start) / far; lists[cuts.findIndex((c) => t < c) < 0 ? cuts.length : cuts.findIndex((c) => t < c)].push(p); }
  take(limb, [...lists, finger]);
}
if (segments.length > 64) throw new Error(`${segments.length} segments: the rig holds 64 joints at most`);

// Each triangle of the model takes its segment: its own piece's, or that of the nearest cut triangle.
const triangleCentre = (p, ix, t) => [0, 1, 2].map((k) => (p[ix[t] * 3 + k] + p[ix[t + 1] * 3 + k] + p[ix[t + 2] * 3 + k]) / 3);
let triangles, worst = 0;
if (own) {
  triangles = new Uint8Array(model.reduce((n, pc) => n + pc.indices.length / 3, 0));
  let at = 0;
  model.forEach((pc, i) => { triangles.fill(segmentOfPiece.get(i) ?? 0, at, at + pc.indices.length / 3); at += pc.indices.length / 3; });
} else {
  const CELL = 0.02, cellOf = (c) => c.map((x) => Math.floor(x / CELL)), grid = new Map();
  cut.forEach((pc, i) => { for (let t = 0; t < pc.indices.length; t += 3) { const c = triangleCentre(pc.positions, pc.indices, t), k = cellOf(c).join(','); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([c, segmentOfPiece.get(i) ?? 0]); } });
  const m = model[0], count = m.indices.length / 3;
  triangles = new Uint8Array(count);
  for (let t = 0; t < count; t++) {
    const c = triangleCentre(m.positions, m.indices, t * 3), g = cellOf(c);
    let best = Infinity, seg = 0;
    for (let r = 1; r <= 4 && best === Infinity; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (const [q, s] of grid.get(`${g[0] + x},${g[1] + y},${g[2] + z}`) ?? []) { const d = dist(q, c); if (d < best) { best = d; seg = s; } }
    if (best === Infinity) throw new Error(`triangle ${t} of model.glb has no piece near it: are the two files the same model?`);
    triangles[t] = seg; worst = Math.max(worst, best);
  }
}
const counts = segments.map(() => 0); for (const s of triangles) counts[s]++;
writeFileSync(resolve(dir, 'limbs.json'), JSON.stringify({ version: 1, segments, triangles: Buffer.from(triangles).toString('base64') }) + '\n');
console.log(`${segments.length} segments over ${triangles.length} triangles${own ? '' : ` (furthest match ${worst.toFixed(5)})`}; body ${counts[0]}`);
for (const limb of map.limbs) console.log(`  ${limb.name.padEnd(12)} ${segments.map((s, i) => (s.limb === limb.name ? `${counts[i]}t [${[...segmentOfPiece].filter(([, id]) => id === i).map(([p]) => numberOf[p]).sort((a, b) => a - b).join(',')}]` : null)).filter(Boolean).join('  ')}`);
const loose = cut.map((_, i) => i).filter((i) => !segmentOfPiece.has(i) && !trunk.has(i));
if (map.body && loose.length) console.log(`  left with the body, though not named in it: ${loose.map((i) => `${numberOf[i]} (${centre[i].map((x) => x.toFixed(2))})`).join('  ')}`);
for (const [i, s] of segments.entries()) if (i && counts[i] < 8) console.log(`  warning: ${s.name} has only ${counts[i]} triangles`);
