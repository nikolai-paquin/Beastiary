import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  resolve: { alias: [{ find: /^@beastiary\/core$/, replacement: resolve(import.meta.dirname, 'packages/core/src/index.ts') }, { find: /^@beastiary\/export$/, replacement: resolve(import.meta.dirname, 'packages/export/src/index.ts') }] },
  test: { include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'], environment: 'node', testTimeout: 30000 },
});
