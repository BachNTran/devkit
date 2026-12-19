import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import fs from 'node:fs';
import path from 'node:path';

const LIVE = process.env.VITE_DEVKIT_LIVE === '1';
const FIXTURE = process.env.DEVKIT_FIXTURE === '1'; // browser checks: always the fixture, built to dist-check/
const SITE = process.env.DEVKIT_SITE === '1'; // `devkit site` template: static, no model bundled (it is inlined later), dist-site/
const ROOT = path.dirname(new URL(import.meta.url).pathname);

/**
 * `virtual:facet-model` — the model baked into the static build.
 * viewer/model.json (the real engine output) wins over fixtures/model.json,
 * except with DEVKIT_FIXTURE=1 (the browser checks are written against the fixture).
 * In live mode the model is fetched at runtime, so nothing is bundled.
 */
function facetModel(): Plugin {
  const id = 'virtual:facet-model';
  const resolved = '\0' + id;
  const pick = () => {
    // DEVKIT_MODEL=<file>: bundle that model (the browser checks' engine-export pass uses the engine's mini export)
    if (process.env.DEVKIT_MODEL) return path.resolve(ROOT, process.env.DEVKIT_MODEL);
    const real = path.join(ROOT, 'model.json');
    return !FIXTURE && fs.existsSync(real) ? real : path.join(ROOT, 'fixtures', 'model.json');
  };
  return {
    name: 'facet-model',
    resolveId: (s) => (s === id ? resolved : null),
    load(s) {
      if (s !== resolved) return null;
      if (LIVE) return 'export default null; export const modelSource = "live";';
      if (SITE) return 'export default null; export const modelSource = "package";';
      const file = pick();
      this.addWatchFile(file);
      const json = fs.readFileSync(file, 'utf8');
      JSON.parse(json); // fail the build loudly on a broken model
      return `export default ${json};\nexport const modelSource = ${JSON.stringify(path.relative(ROOT, file))};`;
    },
  };
}

export default defineConfig({
  plugins: [facetModel(), react(), viteSingleFile()],
  build: { outDir: FIXTURE ? 'dist-check' : LIVE ? 'dist-live' : SITE ? 'dist-site' : 'dist', target: 'es2020', cssCodeSplit: false, assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 4000 },
});
