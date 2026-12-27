/** For developers: the server restarts and the web app reloads on every change. */
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), run = (args) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
const kids = [run(['--disable-warning=ExperimentalWarning', '--watch-path=server', '--watch-path=shared', 'server/index.ts']), run(['node_modules/vite/bin/vite.js'])];
const stop = () => { for (const k of kids) k.kill('SIGTERM'); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, stop);
for (const k of kids) k.on('exit', () => { stop(); process.exitCode ??= 0; });
console.log('\n  Open http://localhost:5173 (the web app) — the server runs on port', process.env.CRM_PORT || 4600, '\n');
