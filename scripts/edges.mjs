#!/usr/bin/env node
// How many open edges (an edge with a triangle on one side only) a beast has at each level of detail: a check on the
// lighter models, which must not tear.   node scripts/edges.mjs <id> [<id>...]
import { createServer } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const ROOT = resolve(import.meta.dirname, '..');
const server = await createServer({ configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true },
  resolve: { alias: [{ find: /^@beastiary\/core$/, replacement: resolve(ROOT, 'packages/core/src/index.ts') }, { find: /^@beastiary\/export$/, replacement: resolve(ROOT, 'packages/export/src/index.ts') }] } });
try {
  const core = await server.ssrLoadModule('@beastiary/core'), exp = await server.ssrLoadModule('@beastiary/export');
  for (const id of process.argv.slice(2)) {
    const dir = resolve(ROOT, 'beasts/model', id), recipe = JSON.parse(readFileSync(resolve(dir, 'recipe.json'), 'utf8')), source = exp.sourceOf(new Uint8Array(readFileSync(resolve(dir, 'model.glb'))));
    if (existsSync(resolve(dir, 'limbs.json'))) { const l = JSON.parse(readFileSync(resolve(dir, 'limbs.json'), 'utf8')); source.limbs = { segments: l.segments, triangles: new Uint8Array(Buffer.from(l.triangles, 'base64')) }; }
    const out = [];
    for (const detail of [1, 0.5, 0.25]) {
      const m = core.grow(recipe, { detail, source }).parts.body, key = (v) => `${Math.round(m.positions[v * 3] * 2e4)},${Math.round(m.positions[v * 3 + 1] * 2e4)},${Math.round(m.positions[v * 3 + 2] * 2e4)}`, edges = new Map();
      for (let t = 0; t < m.indices.length; t += 3) for (let e = 0; e < 3; e++) { const a = key(m.indices[t + e]), b = key(m.indices[t + ((e + 1) % 3)]); if (a === b) continue; const k = a < b ? `${a}|${b}` : `${b}|${a}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
      out.push(`detail ${detail}: ${m.indices.length / 3} triangles, ${[...edges.values()].filter((c) => c === 1).length} open edges of ${edges.size}`);
    }
    console.log(`${id}\n  ${out.join('\n  ')}`);
  }
} finally { await server.close(); }
