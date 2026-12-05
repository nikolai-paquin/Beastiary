// Publishes the live demo: builds the studio as a static site into `docs/`, which GitHub Pages serves from the main
// branch at https://<owner>.github.io/<repository>/ (Settings, Pages: "Deploy from a branch", main, /docs).
//
// It is built here and not by a GitHub workflow because the studio reads Natural Textures' WebGPU source from its own
// folder on this machine (apps/studio/vite.config.ts), and that source is not on GitHub: a workflow could not find it.
// The site is built with relative paths, so it works under whatever address it is served from. The models in it are
// the same files as in beasts/, so keeping the built site in the repository costs it almost nothing: git stores a
// file once however many places it is in.
//
//   npm run publish:demo      then commit and push (GitHub Desktop: Push origin)
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..'), DIST = join(ROOT, 'apps/studio/dist'), DOCS = join(ROOT, 'docs');
execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, STUDIO_BASE: './' } });
rmSync(DOCS, { recursive: true, force: true });
cpSync(DIST, DOCS, { recursive: true });
writeFileSync(join(DOCS, '.nojekyll'), ''); // (GitHub is not to run the site through Jekyll)
console.log('The demo is built into docs/. Commit it and push main to put it live.');
