import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Writes .br and .gz next to every text file so the server never compresses the app while someone waits. */
const precompress = (): Plugin => ({
  name: 'precompress', apply: 'build',
  closeBundle() {
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    const out = path.resolve(import.meta.dirname, 'dist/web');
    if (!fs.existsSync(out)) return;
    for (const f of walk(out)) {
      if (!/\.(js|css|html|svg|json|webmanifest)$/.test(f)) continue;
      const raw = fs.readFileSync(f);
      if (raw.length < 1024) continue;
      fs.writeFileSync(f + '.gz', zlib.gzipSync(raw, { level: 9 }));
      fs.writeFileSync(f + '.br', zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }));
    }
  },
});

export default defineConfig({
  root: 'web',
  plugins: [react(), precompress()],
  build: { outDir: '../dist/web', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 900, reportCompressedSize: false },
  server: { port: 5173, proxy: Object.fromEntries(['/api', '/f/', '/book/', '/booked/', '/embed.js', '/ical/', '/logo', '/portal', '/q/', '/t/', '/u/'].map((p) => [p, { target: `http://127.0.0.1:${process.env.CRM_PORT ?? 4600}`, changeOrigin: false }])) },
});
