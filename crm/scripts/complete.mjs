/** Exit code 1 when a package this version needs is missing or older than it should be: after a first download or an update. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
try {
  const { packages } = read('package-lock.json');
  for (const name of Object.keys({ ...packages[''].dependencies, ...packages[''].devDependencies })) if (read(`node_modules/${name}/package.json`).version !== packages[`node_modules/${name}`].version) process.exit(1);
} catch { process.exit(1); }
