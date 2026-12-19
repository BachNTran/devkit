// Unit tests for src/lib (WI-0039). No build plugins: the bundled model is stubbed.
import { defineConfig } from 'vitest/config';
import path from 'node:path';

const ROOT = path.dirname(new URL(import.meta.url).pathname);

export default defineConfig({
  resolve: { alias: { 'virtual:facet-model': path.join(ROOT, 'src/lib/test/virtual-model.ts') } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
