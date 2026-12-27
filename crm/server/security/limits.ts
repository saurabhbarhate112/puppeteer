/** Fixed-window counters kept in memory: enough for one server, and nothing to clean up on disk. */
const hits = new Map<string, { n: number; until: number }>();
/** Count one attempt. True when `key` has gone past `max` within `seconds`. */
export function limited(key: string, max: number, seconds: number): boolean {
  const t = Date.now();
  if (hits.size > 50000) for (const [k, v] of hits) if (v.until < t) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.until < t) { hits.set(key, { n: 1, until: t + seconds * 1000 }); return false; }
  return ++h.n > max * SCALE;
}
export const resetLimit = (key: string) => { hits.delete(key); };
export const clearLimits = () => hits.clear();
/** Tests hammer the server on purpose. */
const SCALE = Number(process.env.CRM_TEST_LIMIT_SCALE || 1);
