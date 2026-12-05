// Publishes the live demo: builds the studio as a static site and pushes it to the `gh-pages` branch of `origin`,
// which GitHub Pages serves at https://<owner>.github.io/<repository>/.
//
// It is built here and not by a GitHub workflow because the studio reads Natural Textures' WebGPU source from its own
// folder on this machine (apps/studio/vite.config.ts), and that source is not on GitHub: a workflow could not find it.
// The site is built with relative paths, so it works under whatever address it is served from.
//
//   npm run publish:demo
import { execFileSync } from 'node:child_process';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..'), DIST = join(ROOT, 'apps/studio/dist');
const run = (cmd, args, cwd = ROOT, env = process.env) => execFileSync(cmd, args, { cwd, env, stdio: 'inherit' });
const read = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd }).toString().trim();

const remote = read('git', ['remote', 'get-url', 'origin']), from = read('git', ['rev-parse', '--short', 'HEAD']);
run('npm', ['run', 'build'], ROOT, { ...process.env, STUDIO_BASE: './' });

// (the built site is committed on its own, with no history: the branch is only ever the latest demo)
const work = mkdtempSync(join(tmpdir(), 'beastiary-demo-'));
try {
  cpSync(DIST, work, { recursive: true });
  writeFileSync(join(work, '.nojekyll'), ''); // (GitHub is not to run the site through Jekyll)
  run('git', ['init', '-q', '-b', 'gh-pages'], work);
  run('git', ['add', '-A'], work);
  run('git', ['-c', `user.name=${read('git', ['config', 'user.name'])}`, '-c', `user.email=${read('git', ['config', 'user.email'])}`, 'commit', '-q', '-m', `Live demo, built from ${from}`], work);
  // (kept here as the local branch `gh-pages` too, so that it can be pushed from GitHub Desktop where the terminal has
  // no sign-in for GitHub)
  run('git', ['fetch', '-q', '--force', work, 'gh-pages:gh-pages']);
} finally { rmSync(work, { recursive: true, force: true }); }
try {
  execFileSync('git', ['push', '--force', remote, 'gh-pages'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  console.log('Published. GitHub Pages takes a minute or two to show it.');
} catch {
  console.log('\nThe demo is built and committed on the local branch `gh-pages`, but this terminal could not push it to GitHub.\nIn GitHub Desktop: switch to the branch gh-pages and press Publish branch (or Force push origin), then switch back to main.');
}
