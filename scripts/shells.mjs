#!/usr/bin/env node
// A model's separate shells, and a way to take some out.
//
//   node scripts/shells.mjs beasts/model/<id>            lists the shells, largest first, with where each lies
//   node scripts/shells.mjs beasts/model/<id> --drop 2   writes model.glb again without shell 2 (several: --drop 2,5)
//
// A generated model is often several closed shells in one mesh: the body, each eye, and sometimes a thing that should
// not be there (a fish made with its dinner in its mouth). Shells are groups of triangles joined through shared
// points. Dropping one rewrites model.glb with only the points still used, the same picture and material; the file as
// it was given is kept beside it as model.original.glb the first time.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? ''), drop = process.argv.includes('--drop') ? process.argv[process.argv.indexOf('--drop') + 1].split(',').map(Number) : null;
if (!process.argv[2]) { console.error('usage: node scripts/shells.mjs beasts/model/<id> [--drop n[,n]]'); process.exit(1); }
const file = resolve(dir, 'model.glb'), b = readFileSync(file), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString('utf8')), bin = b.subarray(20 + jl + 8);
if (j.meshes.length !== 1 || j.meshes[0].primitives.length !== 1) throw new Error('shells.mjs works on a model of one mesh');
const acc = (i) => {
  const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType], stride = v.byteStride ?? size * n, out = a.componentType === 5126 ? new Float32Array(a.count * n) : new Uint32Array(a.count * n);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) { const p = off + k * stride + c * size; out[k * n + c] = a.componentType === 5126 ? bin.readFloatLE(p) : a.componentType === 5125 ? bin.readUInt32LE(p) : a.componentType === 5123 ? bin.readUInt16LE(p) : bin.readUInt8(p); }
  return out;
};
const prim = j.meshes[0].primitives[0], P = acc(prim.attributes.POSITION), N = acc(prim.attributes.NORMAL), UV = acc(prim.attributes.TEXCOORD_0), I = acc(prim.indices), count = P.length / 3;

// Points at one place are one point (the file splits them along the picture's seams); shells by union-find over them.
const weld = new Map(), of = new Uint32Array(count);
for (let i = 0; i < count; i++) { const k = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)}`; if (!weld.has(k)) weld.set(k, weld.size); of[i] = weld.get(k); }
const parent = Uint32Array.from({ length: weld.size }, (_, i) => i), find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
for (let t = 0; t < I.length; t += 3) { const a = find(of[I[t]]); parent[find(of[I[t + 1]])] = a; parent[find(of[I[t + 2]])] = a; }
const byRoot = new Map();
for (let t = 0; t < I.length; t += 3) {
  const r = find(of[I[t]]); let s = byRoot.get(r);
  if (!s) byRoot.set(r, (s = { root: r, tris: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
  s.tris++;
  for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { const v = P[I[t + k] * 3 + c]; if (v < s.lo[c]) s.lo[c] = v; if (v > s.hi[c]) s.hi[c] = v; }
}
// (largest first; ties by where they lie, so the numbering is the same on every run)
const shells = [...byRoot.values()].sort((a, c) => c.tris - a.tris || a.lo[0] - c.lo[0] || a.lo[1] - c.lo[1] || a.lo[2] - c.lo[2]);
console.log(`${I.length / 3} triangles in ${shells.length} shells`);
shells.forEach((s, i) => console.log(`${String(i + 1).padStart(3)}  ${String(s.tris).padStart(6)} triangles   x ${s.lo[0].toFixed(2)}..${s.hi[0].toFixed(2)}   y ${s.lo[1].toFixed(2)}..${s.hi[1].toFixed(2)}   z ${s.lo[2].toFixed(2)}..${s.hi[2].toFixed(2)}${drop?.includes(i + 1) ? '   (dropped)' : ''}`));
if (!drop) process.exit(0);
for (const n of drop) if (!shells[n - 1]) throw new Error(`there is no shell ${n}`);

const gone = new Set(drop.map((n) => shells[n - 1].root)), to = new Int32Array(count).fill(-1), pos = [], nor = [], uv = [], idx = [];
for (let t = 0; t < I.length; t += 3) {
  if (gone.has(find(of[I[t]]))) continue;
  for (let k = 0; k < 3; k++) { const v = I[t + k]; if (to[v] < 0) { to[v] = pos.length / 3; pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); nor.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); uv.push(UV[v * 2], UV[v * 2 + 1]); } idx.push(to[v]); }
}
// The file again: the kept points and triangles, then every picture as it was.
const chunks = [], views = []; let size = 0;
const view = (bytes, target) => { const pad = (4 - (bytes.length % 4)) % 4; views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length, ...(target ? { target } : {}) }); chunks.push(bytes, Buffer.alloc(pad)); size += bytes.length + pad; return views.length - 1; };
const raw = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const p32 = new Float32Array(pos), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < p32.length; i++) { if (p32[i] < lo[i % 3]) lo[i % 3] = p32[i]; if (p32[i] > hi[i % 3]) hi[i % 3] = p32[i]; }
const accessors = [
  { bufferView: view(raw(p32), 34962), componentType: 5126, type: 'VEC3', count: p32.length / 3, min: lo, max: hi },
  { bufferView: view(raw(new Float32Array(nor)), 34962), componentType: 5126, type: 'VEC3', count: p32.length / 3 },
  { bufferView: view(raw(new Float32Array(uv)), 34962), componentType: 5126, type: 'VEC2', count: p32.length / 3 },
  { bufferView: view(raw(new Uint32Array(idx)), 34963), componentType: 5125, type: 'SCALAR', count: idx.length },
];
const images = (j.images ?? []).map((im) => { const v = j.bufferViews[im.bufferView]; return { mimeType: im.mimeType, ...(im.name ? { name: im.name } : {}), bufferView: view(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)) }; });
const mesh = j.nodes.find((n) => n.mesh !== undefined);
const out = {
  asset: { version: '2.0', generator: `${j.asset?.generator ?? 'unknown'}; shells dropped by Beastiary` },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: mesh?.name ?? 'model', mesh: 0 }],
  meshes: [{ name: j.meshes[0].name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: prim.material, mode: 4 }] }],
  materials: j.materials, textures: j.textures, samplers: j.samplers, images, accessors, bufferViews: views, buffers: [{ byteLength: size }],
  ...(j.extensionsUsed ? { extensionsUsed: j.extensionsUsed.filter((e) => e !== 'FB_ngon_encoding') } : {}),
};
for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
if (out.extensionsUsed && !out.extensionsUsed.length) delete out.extensionsUsed;
let text = Buffer.from(JSON.stringify(out)); if (text.length % 4) text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), 0x20)]);
const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + text.length + 8 + size, 8);
jh.writeUInt32LE(text.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(size, 0); bh.writeUInt32LE(0x004e4942, 4);
if (!existsSync(resolve(dir, 'model.original.glb'))) copyFileSync(file, resolve(dir, 'model.original.glb'));
writeFileSync(file, Buffer.concat([head, jh, text, bh, ...chunks]));
console.log(`wrote model.glb: ${idx.length / 3} triangles, ${p32.length / 3} points (the file as given is model.original.glb)`);
