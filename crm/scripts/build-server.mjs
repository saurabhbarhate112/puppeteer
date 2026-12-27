/** Bundles the server into dist/server, so it starts quickly and needs only the packages in "dependencies". */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
fs.rmSync(path.join(root, 'dist/server'), { recursive: true, force: true });
await build({
  absWorkingDir: root, outdir: 'dist/server', bundle: true, platform: 'node', target: 'node22', format: 'esm', packages: 'external', sourcemap: true, logLevel: 'warning',
  entryPoints: { index: 'server/index.ts', worker: 'server/db/worker.ts', 'reset-password': 'scripts/reset-password.mjs' },
});
console.log('✓ server built');
