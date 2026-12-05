import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const ROOT = resolve(import.meta.dirname, '../..');
// Natural Textures is read from its own folder, read only (nothing in it is edited), as the island reads it.
const TEXTURES = process.env.TEXTURES_GPU_DIR ?? resolve(homedir(), 'Web Texture Studio Texture.io');

/** '@natural-textures/core' -> <textures>/packages/core/src/index.ts; '.../core/organic' -> .../src/organic/index.ts;
 * '@natural-textures/materials/fish/x/preset.json' -> <textures>/materials/fish/x/preset.json. */
const textures = (): Plugin => ({
  name: 'natural-textures-from-source', enforce: 'pre',
  async resolveId(source, importer, options) {
    const m = /^@natural-textures\/(core|materials)(?:\/(.*))?$/.exec(source);
    if (!m) return null;
    const file = m[1] === 'materials' ? resolve(TEXTURES, 'materials', m[2] ?? '') : m[2] ? resolve(TEXTURES, 'packages/core/src', m[2], 'index.ts') : resolve(TEXTURES, 'packages/core/src/index.ts');
    // (one file of the library that is not a folder with an index: '.../core/tsl/fur' -> .../src/tsl/fur.ts)
    if (m[1] === 'core' && m[2] && !existsSync(file) && existsSync(resolve(TEXTURES, 'packages/core/src', m[2] + '.ts'))) return resolve(TEXTURES, 'packages/core/src', m[2] + '.ts');
    if (file.includes('*')) return file; // (a pattern for import.meta.glob is handed back as it stands)
    return (await this.resolve(file, importer, { ...options, skipSelf: true })) ?? file;
  },
});

/** Dev only: POST /__beast/save {recipe} writes beasts/<kind>/<id>/recipe.json after the schema has passed it. */
const save = (): Plugin => ({
  name: 'beast-save', apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__beast/save', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', async () => {
        try {
          const { recipe } = JSON.parse(body);
          const core = await server.ssrLoadModule('@beastiary/core');
          const errors: string[] = core.validate(recipe);
          if (errors.length) throw new Error(errors.join('; '));
          const dir = resolve(ROOT, 'beasts', recipe.kind, recipe.id);
          mkdirSync(dir, { recursive: true });
          const file = resolve(dir, 'recipe.json'), fresh = !existsSync(file);
          writeFileSync(file, JSON.stringify(recipe, null, 2) + '\n');
          res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, fresh, file: `beasts/${recipe.kind}/${recipe.id}/recipe.json` }));
        } catch (e) { res.statusCode = 400; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: false, error: (e as Error).message })); }
      });
    });
  },
});

/** Dev only: POST /__beast/shot {name, png} writes loop/shots/<name>.png, so a script can keep what the stage shows. */
const shot = (): Plugin => ({
  name: 'beast-shot', apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__beast/shot', (req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        try {
          const { name, png } = JSON.parse(body);
          if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('name must be lower-case letters, digits and hyphens');
          mkdirSync(resolve(ROOT, 'loop/shots'), { recursive: true });
          writeFileSync(resolve(ROOT, 'loop/shots', `${name}.png`), Buffer.from(String(png).replace(/^data:image\/png;base64,/, ''), 'base64'));
          res.end(JSON.stringify({ ok: true, file: `loop/shots/${name}.png` }));
        } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: (e as Error).message })); }
      });
    });
  },
});

export default defineConfig({
  // (on GitHub Pages the studio is served under /<repository>/: STUDIO_BASE says so when it is built for there)
  base: process.env.STUDIO_BASE ?? '/',
  plugins: [textures(), save(), shot()],
  resolve: {
    dedupe: ['three'],
    alias: [
      { find: /^@beastiary\/core$/, replacement: resolve(ROOT, 'packages/core/src/index.ts') },
      { find: /^@beastiary\/three$/, replacement: resolve(ROOT, 'packages/three/src/index.ts') },
      { find: /^@beastiary\/three\/fur$/, replacement: resolve(ROOT, 'packages/three/src/fur.ts') },
      { find: /^@beastiary\/export$/, replacement: resolve(ROOT, 'packages/export/src/index.ts') },
    ],
  },
  server: { port: 5251, strictPort: true, fs: { allow: [ROOT, TEXTURES] } },
  preview: { port: 5252, strictPort: true },
  build: { target: 'es2022' },
});
