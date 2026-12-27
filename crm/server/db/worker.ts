import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { parentPort, workerData } from 'node:worker_threads';

const conn = new DatabaseSync(workerData.file, { readOnly: true });
conn.exec('PRAGMA query_only = ON; PRAGMA busy_timeout = 5000; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -65536; PRAGMA mmap_size = 268435456;');
const cache = new Map<string, StatementSync>();

parentPort!.on('message', ({ id, sql, params }) => {
  try {
    let s = cache.get(sql);
    if (!s) {
      s = conn.prepare(sql);
      cache.set(sql, s);
      if (cache.size > 300) cache.delete(cache.keys().next().value!);
    }
    parentPort!.postMessage({ id, rows: s.all(...params) });
  } catch (e) {
    parentPort!.postMessage({ id, error: (e as Error).message });
  }
});
