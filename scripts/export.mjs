#!/usr/bin/env node
// Writes a beast to a GLB with its skeleton, skin, clips and textures.
//
//   npm run export -- <id> [--detail 0.5] [--levels] [--out <file or folder>]
//
// --levels writes three files: the full model, and the half and quarter ones for further away.
// The file is in metres, facing +z. The model's own textures go in unchanged. The normal map the studio works out
// from a colour-only texture needs a browser's canvas, so it is only in a file exported from the studio's button.
import { createServer } from 'vite';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2), flag = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args[i + 1]; };
const id = args.find((a, i) => !a.startsWith('--') && !['--detail', '--out'].includes(args[i - 1]));
const folders = () => readdirSync(resolve(ROOT, 'beasts')).flatMap((kind) => { try { return readdirSync(resolve(ROOT, 'beasts', kind)).map((b) => [b, resolve(ROOT, 'beasts', kind, b)]); } catch { return []; } });
const found = folders().find(([name]) => name === id);
if (!id || !found) { console.error(`usage: npm run export -- <id> [--detail 0.5] [--levels] [--out <file or folder>]\nbeasts: ${folders().map(([n]) => n).join(', ')}`); process.exit(1); }
const dir = found[1];

// (core and the writer are TypeScript read from source; Vite loads them for Node)
const server = await createServer({ configFile: false, root: ROOT, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true },
  resolve: { alias: [{ find: /^@beastiary\/core$/, replacement: resolve(ROOT, 'packages/core/src/index.ts') }, { find: /^@beastiary\/export$/, replacement: resolve(ROOT, 'packages/export/src/index.ts') }] } });
try {
  const core = await server.ssrLoadModule('@beastiary/core'), exp = await server.ssrLoadModule('@beastiary/export');
  const recipe = JSON.parse(readFileSync(resolve(dir, 'recipe.json'), 'utf8'));
  const errors = core.validate(recipe);
  if (errors.length) throw new Error(errors.join('; '));
  const file = new Uint8Array(readFileSync(resolve(dir, String(core.get(recipe, 'model.file')))));
  const source = exp.sourceOf(file), pictures = exp.picturesOf(file);
  // (a model in pieces has a picture for every piece; packing them into one needs a browser's canvas)
  if ((exp.openGLB(file).json.images?.length ?? 0) > 1) throw new Error(`${recipe.id} came in pieces, each with its own picture: export it with the studio's Export GLB button, which packs them into one`);
  if (existsSync(resolve(dir, 'limbs.json'))) {
    const limbs = JSON.parse(readFileSync(resolve(dir, 'limbs.json'), 'utf8'));
    source.limbs = { segments: limbs.segments, triangles: new Uint8Array(Buffer.from(limbs.triangles, 'base64')) };
  }
  const levels = args.includes('--levels') ? [[1, ''], [0.5, '_half'], [0.25, '_quarter']] : [[Number(flag('detail') ?? 1), '']];
  const out = flag('out') ?? resolve(ROOT, 'out');
  for (const [detail, suffix] of levels) {
    const g = core.grow(recipe, { detail, source });
    const bytes = exp.exportGLB(g, { name: recipe.id, baseColor: pictures.baseColor, normal: pictures.normal, roughness: Number(core.get(recipe, 'surface.roughness')), extras: { recipe, detail } });
    const target = out.endsWith('.glb') ? out.replace(/\.glb$/, `${suffix}.glb`) : resolve(out, `${recipe.id}${suffix}.glb`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bytes);
    console.log(`${target}  ${(bytes.length / 1e6).toFixed(2)} MB  ${g.stats.triangles} triangles  ${g.stats.joints} joints  clips: ${g.clips.map((c) => c.name).join(', ')}`);
  }
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { await server.close(); }
