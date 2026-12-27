/** Fills a throw-away CRM with a quarter of a million records and times what people do all day.
 *  Run: npm run test:perf          Size: CRM_PERF_SCALE=2 doubles it.
 *  Every line has a limit; going over it fails the run. */
import { base, Client, colleague, db, drainJobs, finish, setup } from '../helper.ts';

const N = Number(process.env.CRM_PERF_SCALE) || 1, K = (n: number) => Math.round(n * 1000 * N);
const SIZE = { accounts: K(40), contacts: K(80), leads: K(50), deals: K(60), tasks: K(40) }, TOTAL = Object.values(SIZE).reduce((a, b) => a + b, 0);
const admin = await setup(), rep = await colleague(admin, 'Rita Rep');
await admin.put('/admin/sharing/defaults', Object.fromEntries((await admin.get('/admin/sharing')).defaults.map((d: any) => [d.module, 'private']))).catch(() => undefined);

/* ---------- fill: the same rows the app writes, without its rules ---------- */
let seed = 42; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)], int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const FIRST = 'Anna Ben Clara David Emma Finn Greta Hugo Ida Jonas Kira Leo Mia Noah Olga Paul Rosa Sami Tara Uwe Vera Willem Xenia Yusuf Zoe'.split(' '), LAST = 'Abel Brandt Costa Dahl Eriksen Fischer Garcia Hoffmann Ito Jansen Keller Lang Moreau Novak Okafor Petrov Quint Rossi Schmidt Tanaka Ueda Vogel Weber Young Zimmer'.split(' ');
const WORD = 'Harbour Granite Evergreen Silver North River Cedar Copper Falcon Amber Lunar Orchard Summit Willow Cobalt Meadow Beacon Quarry Atlas Juniper'.split(' '), KIND = 'Hotels Builders Bakery Logistics Foods Clinic Schools Energy Studio Motors Textiles Partners'.split(' ');
const stages = (await admin.get('/boot')).pipelines?.[0]?.stages ?? db.all("SELECT name, probability FROM stages ORDER BY position"), day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), when = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const t0 = performance.now(), users = [1, rep.id];
db.tx(() => {
  let id = db.value<number>('SELECT next FROM id_seq')!; const first: Record<string, number> = {};
  const fill = (module: string, count: number, row: (i: number) => [Record<string, any>, string]) => {
    first[module] = id; let add: any, cols: string[] = [];
    const index = db.raw.prepare('INSERT INTO search(rowid, title, body, module) VALUES (?, ?, ?, ?)');
    for (let i = 0; i < count; i++, id++) {
      const [v, body] = row(i), at = when(-int(0, 900)), all: Record<string, any> = { id, owner_id: rnd() < 0.05 ? users[1] : users[0], created_at: at, created_by: 1, modified_at: at, modified_by: 1, last_activity_at: rnd() < 0.6 ? when(-int(0, 200)) : null, score: int(0, 90), locked: 0, ...v };
      if (!add) { cols = Object.keys(all); add = db.raw.prepare(`INSERT INTO m_${module} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`); }
      add.run(...cols.map((c) => all[c])); index.run(id, v.name, body, module);
    }
  };
  fill('accounts', SIZE.accounts, (i) => { const name = `${pick(WORD)} ${pick(KIND)} ${i}`; return [{ name, email: `office${i}@co${i}.example`, phone: `+49 30 ${100000 + i}`, industry: pick(['Energy', 'Education', 'Healthcare', 'Manufacturing', 'Retail']), type: pick(['Customer', 'Prospect', 'Partner']), billing_city: pick(['Berlin', 'Hamburg', 'Paris', 'Wien']), currency: 'EUR', fx_rate: 1 }, `office${i}@co${i}.example Berlin`]; });
  fill('contacts', SIZE.contacts, (i) => { const f = pick(FIRST), l = pick(LAST), email = `${f}.${l}.${i}@mail.example`.toLowerCase(); return [{ name: `${f} ${l}`, first_name: f, last_name: l, email, phone: `+49 40 ${200000 + i}`, account_id: first.accounts + int(0, SIZE.accounts - 1), source: pick(['Website', 'Partner', 'Referral']) }, email]; });
  fill('leads', SIZE.leads, (i) => { const f = pick(FIRST), l = pick(LAST), company = `${pick(WORD)} ${pick(KIND)}`, email = `${l}${i}@lead.example`.toLowerCase(); return [{ name: `${f} ${l}`, first_name: f, last_name: l, company, email, phone: `+49 89 ${300000 + i}`, status: pick(['New', 'Contacted', 'Qualified']), source: pick(['Website', 'Partner', 'Referral']) }, `${company} ${email}`]; });
  fill('deals', SIZE.deals, (i) => { const s: any = pick(stages), amount = int(1, 90) * 500, d = int(-700, 200), closed = ['Won', 'Lost'].includes(s.name), name = `${pick(WORD)} – ${pick(['Yearly plan', 'Support', 'Renewal', 'Pilot'])} ${i}`; return [{ name, amount, currency: 'EUR', fx_rate: 1, stage: s.name, probability: s.probability ?? 50, expected_revenue: (amount * (s.probability ?? 50)) / 100, pipeline: 'Sales pipeline', close_date: day(closed ? -Math.abs(d) : d), closed_at: closed ? when(-Math.abs(d)) : null, account_id: first.accounts + int(0, SIZE.accounts - 1), contact_id: first.contacts + int(0, SIZE.contacts - 1), type: pick(['New business', 'Renewal']), source: pick(['Website', 'Partner', 'Referral']) }, name]; });
  fill('tasks', SIZE.tasks, (i) => { const done = rnd() < 0.7, d = int(-300, 60), name = `${pick(['Call', 'Email', 'Visit', 'Prepare offer for'])} ${pick(LAST)} ${i}`; return [{ name, due_date: day(d), priority: pick(['High', 'Normal', 'Low']), status: done ? 'Completed' : 'Not started', related_module: 'deals', related_id: first.deals + int(0, SIZE.deals - 1), completed_at: done ? when(Math.min(0, d)) : null }, name]; });
  db.run('UPDATE id_seq SET next = ?', [id]);
});
db.exec('ANALYZE');
console.log(`${TOTAL.toLocaleString('en')} records ready in ${((performance.now() - t0) / 1000).toFixed(1)} s\n`);

/* ---------- time ---------- */
const slow: string[] = [];
async function time(name: string, limit: number, fn: (i: number) => Promise<any>, times = 12): Promise<void> {
  const t: number[] = [];
  await fn(-1);
  for (let i = 0; i < times; i++) { const a = performance.now(); await fn(i); t.push(performance.now() - a); }
  t.sort((a, b) => a - b); const p50 = t[Math.floor(times / 2)], p95 = t[Math.min(times - 1, Math.floor(times * 0.95))];
  if (p95 > limit) slow.push(name);
  console.log(`${p95 > limit ? '✖' : '✔'} ${name.padEnd(58)} usual ${p50.toFixed(0).padStart(5)} ms   slowest ${p95.toFixed(0).padStart(5)} ms   limit ${limit}`);
}
const r = (field: string, op: string, value?: any) => ({ field, op, value }), q = (c: Client, m: string, x: any = {}) => c.post(`/records/${m}/query`, x), f = (...rules: any[]) => ({ logic: 'and', rules });
const ids: Record<string, number> = Object.fromEntries(Object.keys(SIZE).map((m) => [m, db.value<number>(`SELECT MIN(id) FROM m_${m}`)!])), some = (m: keyof typeof SIZE) => ids[m] + int(0, SIZE[m] - 1);
await time('sign in and load the app', 200, () => admin.get('/boot'));
for (const [who, c] of [['manager', admin], ['sales person', rep]] as const) {
  await time(`${who}: home`, 300, () => c.get('/home'));
  await time(`${who}: contacts, first page`, 120, () => q(c, 'contacts'));
  await time(`${who}: contacts, sorted by name, page 200`, 250, () => q(c, 'contacts', { sort: [{ field: 'name', dir: 'asc' }], page: 200 }));
  await time(`${who}: contacts, total`, 200, () => c.post('/records/contacts/count', {}));
  await time(`${who}: deals over 20,000 closing this quarter`, 200, () => q(c, 'deals', { filter: f(r('amount', 'gt', 20000), r('close_date', 'in_period', 'this_quarter')), sort: [{ field: 'amount', dir: 'desc' }] }).catch(() => q(c, 'deals', { filter: f(r('amount', 'gt', 20000)), sort: [{ field: 'amount', dir: 'desc' }] })));
  await time(`${who}: contacts whose company is in energy`, 300, () => q(c, 'contacts', { filter: f(r('account_id.industry', 'any', ['Energy'])) }));
  await time(`${who}: search while typing`, 150, (i) => c.get(`/search?q=${encodeURIComponent(['har', 'granite b', 'schmidt', 'anna.k', 'co123', 'falcon ren'][(i + 6) % 6])}`));
  await time(`${who}: search inside a list`, 250, () => q(c, 'leads', { q: 'fischer' }));
  await time(`${who}: deals board`, 400, () => c.post('/records/deals/board', { group: 'stage' }));
  await time(`${who}: calendar month`, 200, () => c.get(`/calendar?from=${day(-15)}&to=${day(15)}`));
}
await time('open a deal', 100, () => admin.get(`/records/deals/${some('deals')}`));
await time('open a deal’s history', 100, () => admin.get(`/records/deals/${some('deals')}/timeline`));
await time('add a contact', 100, (i) => admin.add('contacts', { first_name: 'Speed', last_name: `Test ${i}`, email: `speed${i}@test.example` }));
await time('change a deal', 100, (i) => admin.edit('deals', some('deals'), { amount: 1000 + i }));
const boards = await admin.get('/dashboards');
for (const b of boards) await time(`dashboard “${b.name}” (${b.widgets.length} parts at once)`, 1500, () => Promise.all(b.widgets.map((w: any) => admin.post('/widget', w))), 5);
await time('forecast', 600, () => admin.get('/forecast'), 5);
const reports = await admin.get('/reports'); let worst = ['', 0] as [string, number];
{ const a = performance.now(); for (const x of reports) { const t = performance.now(), def = (await admin.get(`/reports/${x.id}`)).def; await admin.post('/reports/run', { module: x.module, def }); const d = performance.now() - t; if (d > worst[1]) worst = [x.name, d]; } if (worst[1] > 1500) slow.push(`report “${worst[0]}”`); console.log(`${worst[1] > 1500 ? '✖' : '✔'} all ${reports.length} ready-made reports in ${((performance.now() - a) / 1000).toFixed(1)} s, slowest “${worst[0]}” ${worst[1].toFixed(0)} ms (limit 1500)`); }
await time('look for duplicate contacts', 3000, () => admin.get('/duplicates/contacts'), 3);

/* ---------- big jobs, while somebody else keeps working ---------- */
async function big(name: string, limit: number, fn: () => Promise<any>): Promise<void> {
  let on = true; const waits: number[] = [], other = (async () => { while (on) { const a = performance.now(); await q(rep, 'contacts'); waits.push(performance.now() - a); await new Promise((r) => setTimeout(r, 25)); } })();
  const a = performance.now(); await fn(); const s = (performance.now() - a) / 1000; on = false; await other;
  waits.sort((x, y) => x - y); const w = waits[Math.floor(waits.length * 0.95)], bad = s > limit || w > 400;
  if (bad) slow.push(name);
  console.log(`${bad ? '✖' : '✔'} ${name.padEnd(58)} ${s.toFixed(1).padStart(5)} s (limit ${limit})   others wait ${w.toFixed(0)} ms (limit 400)`);
}
await big('import 10,000 contacts from CSV', 40, async () => {
  const form = new FormData(); form.append('file', new Blob(['First name,Last name,Email,Company\n' + Array.from({ length: 10000 }, (_, i) => `${pick(FIRST)},${pick(LAST)},new${i}@import.example,Import ${i % 500}`).join('\n')]), 'contacts.csv');
  const u: any = await (await admin.raw('POST', '/api/import/contacts/upload', form)).json(), { id } = await admin.post('/import/contacts/start', { key: u.key, mapping: u.mapping, mode: 'create' });
  await drainJobs(); const i = await admin.get(`/imports/${id}`); if (i.created !== 10000 && i.counts?.created !== 10000) throw new Error(JSON.stringify(i).slice(0, 300));
});
await big(`export ${(SIZE.contacts + 10000).toLocaleString('en')} contacts to CSV`, 30, async () => { const x = await admin.raw('POST', '/api/export/contacts', { format: 'csv' }); const text = await x.text(); if (text.split('\n').length < SIZE.contacts) throw new Error(`export gave ${x.status} ${text.slice(0, 200)}`); });
await big('change 1,000 deals at once', 15, () => admin.post('/records/deals/bulk', { action: 'update', select: { ids: Array.from({ length: 1000 }, (_, i) => ids.deals + i) }, values: { type: 'Renewal' } }));
await big('back up everything', 60, () => admin.post('/admin/backups'));

/* ---------- a busy office: 50 people at once ---------- */
{
  const t: number[] = [], end = performance.now() + 6000; let bad = 0;
  await Promise.all(Array.from({ length: 50 }, async (_, k) => { const c = k % 2 ? rep : admin; while (performance.now() < end) { const a = performance.now(); try { await pick([() => q(c, 'contacts'), () => q(c, 'deals', { filter: f(r('amount', 'gt', 30000)) }), () => c.get('/search?q=anna'), () => admin.get(`/records/deals/${some('deals')}`), () => admin.edit('deals', some('deals'), { next_step: 'Call' })])(); } catch { bad++; } t.push(performance.now() - a); await new Promise((r) => setTimeout(r, 200 + rnd() * 600)); } }));
  t.sort((a, b) => a - b); const p95 = t[Math.floor(t.length * 0.95)], ok = p95 < 500 && !bad; if (!ok) slow.push('50 people at once');
  console.log(`${ok ? '✔' : '✖'} 50 people at once: ${Math.round(t.length / 6)} requests a second, usual ${t[t.length >> 1].toFixed(0)} ms, 95% under ${p95.toFixed(0)} ms (limit 500), ${bad} failed`);
}
const mem = process.memoryUsage().rss / 1048576; console.log(`\nMemory in use: ${mem.toFixed(0)} MB`);
if (base) await finish();
if (slow.length) { console.log(`\nToo slow: ${slow.join('; ')}`); process.exit(1); }
console.log('\nEverything within its limit.');
process.exit(0);
