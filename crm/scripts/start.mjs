/** Starts the CRM. Builds it first when that has not happened yet, or when the source is newer than the build. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) { console.error(`\n  Hearth CRM needs Node.js 22.18 or newer. You have ${process.versions.node}.\n  Get the latest version at https://nodejs.org\n`); process.exit(1); }
if (!fs.existsSync(path.join(root, 'node_modules/fastify'))) { console.error('\n  Some parts are missing. Run this once:  npm install\n'); process.exit(1); }

const newest = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((t, e) => Math.max(t, e.isDirectory() ? newest(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).mtimeMs), 0);
const main = path.join(root, 'dist/server/index.js'), built = fs.existsSync(main) && fs.existsSync(path.join(root, 'dist/web/index.html')) ? fs.statSync(main).mtimeMs : 0;
const canBuild = fs.existsSync(path.join(root, 'node_modules/vite')) && fs.existsSync(path.join(root, 'web'));
if (!built && !canBuild) { console.error('\n  The CRM has not been built. Run:  npm install && npm run build\n'); process.exit(1); }
if (canBuild && (!built || ['web', 'server', 'shared'].some((d) => newest(path.join(root, d)) > built))) {
  console.log('\n  Preparing the CRM. This happens once after installing or updating…\n');
  for (const [file, ...args] of [[path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'warn'], [path.join(root, 'scripts/build-server.mjs')]]) {
    const r = spawnSync(process.execPath, [file, ...args], { cwd: root, stdio: 'inherit' });
    if (r.status) process.exit(r.status ?? 1);
  }
}

const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--enable-source-maps', main], { cwd: process.cwd(), stdio: 'inherit' });
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => child.kill(s === 'SIGHUP' ? 'SIGTERM' : s));
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));

if (process.argv.includes('--open')) {
  try { process.loadEnvFile(path.resolve('.env')); } catch { /* optional */ }
  const url = `http://localhost:${process.env.CRM_PORT || 4600}`;
  const show = () => { const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]; spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref(); };
  let tries = 0;
  const wait = setInterval(() => { if (++tries > 60) return clearInterval(wait); http.get(url, (r) => { r.resume(); clearInterval(wait); show(); }).on('error', () => undefined); }, 500);
}
