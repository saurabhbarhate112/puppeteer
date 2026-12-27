/** Realistic demo records. Everything carries the tag “Sample”, so it can be removed again in one step. */
import { addDays, today, weekday, zonedToUtc } from '../../shared/dates.ts';
import { db, now } from '../db/index.ts';
import { modules, table } from '../meta/service.ts';
import { systemCtx, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { createRecord, indexRecord, load, purgeRecords, updateRecord } from '../core/records.ts';
import { org } from '../core/settings.ts';
import { convertLead } from '../features/convert.ts';
import { addPayment, convertDocument } from '../features/inventory.ts';

/** Small deterministic generator: the same sample every time. */
function rng(seed: number) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const FIRST = 'Aarav Amelia Ananya Carlos Chloe Daniel Diya Elena Emma Farah Grace Hiroshi Ibrahim Isabella Jack Kavya Liam Lucas Maria Mei Mia Noah Olivia Omar Priya Rahul Rohan Sara Sofia Thomas Vikram Yuki Zara Ethan Nisha Peter'.split(' ');
const LAST = 'Anderson Bennett Chen Costa Desai Fernandez Garcia Gupta Haddad Iyer Jensen Kapoor Khan Kim Kowalski Lopez Martin Mehta Moreau Murphy Nair Okafor Patel Rossi Schmidt Shah Silva Singh Smith Tanaka Taylor Verma Walker Weber Williams Yilmaz'.split(' ');
const COMPANIES: [string, string][] = [['Northwind Logistics', 'Transport & logistics'], ['Bluebird Bakery', 'Food & beverage'], ['Cedar & Stone Interiors', 'Construction'], ['Lumen Diagnostics', 'Healthcare'], ['Harbour View Hotels', 'Hospitality'], ['Greenfield Organics', 'Agriculture'], ['Kestrel Robotics', 'Manufacturing'], ['Maple Street Legal', 'Legal'], ['Orchid Learning', 'Education'], ['Pinnacle Realty', 'Real estate'], ['Quill & Co Publishing', 'Media'], ['Riverstone Capital', 'Finance'], ['Saffron Kitchens', 'Hospitality'], ['Tidewater Energy', 'Energy'], ['Urban Cycle Works', 'Retail'], ['Vista Telecom', 'Telecommunications'], ['Willow Insurance', 'Insurance'], ['Zenith Software', 'Technology'], ['Atlas Auto Parts', 'Automotive'], ['Coral Reef Travel', 'Hospitality'], ['Delta Print House', 'Media'], ['Evergreen Schools Trust', 'Non-profit'], ['Falcon Security', 'Technology'], ['Granite Builders', 'Construction']];
const CITIES: [string, string][] = [['London', 'United Kingdom'], ['Mumbai', 'India'], ['Pune', 'India'], ['Austin', 'United States'], ['Toronto', 'Canada'], ['Berlin', 'Germany'], ['Singapore', 'Singapore'], ['Sydney', 'Australia'], ['Dublin', 'Ireland'], ['Bengaluru', 'India']];
const PRODUCTS: [string, string, string, number, number, boolean][] = [['Starter plan, yearly', 'PLAN-S', 'Subscription', 1200, 0, false], ['Business plan, yearly', 'PLAN-B', 'Subscription', 4800, 0, false], ['On-site training day', 'SRV-TRAIN', 'Service', 950, 300, false], ['Setup and data migration', 'SRV-SETUP', 'Service', 1500, 500, false], ['Barcode scanner', 'HW-SCAN', 'Hardware', 189, 110, true], ['Receipt printer', 'HW-PRINT', 'Hardware', 240, 150, true], ['Tablet stand', 'HW-STAND', 'Accessory', 65, 28, true], ['Support hour', 'SRV-HOUR', 'Service', 110, 45, false]];

export function addSample(userId: number): void {
  const r = rng(20240611);
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const t = today(org().timezone), tz = org().timezone;
  const ctx = systemCtx(userId, { source: 'sample' });
  const told = Number(db.value('SELECT COALESCE(MAX(id), 0) FROM notifications'));
  const team = db.all('SELECT id FROM users WHERE active = 1').map((u) => u.id);
  const own = () => pick(team);
  const opts = { tags: ['Sample'], silent: true, bulk: true };
  const mk = (m: string, v: any, x: any = {}) => createRecord(ctx, m, v, { ...opts, ...x });
  const past = (m: string, id: number, days: number) => { const at = new Date(Date.now() - days * 864e5 - int(0, 8) * 36e5).toISOString(); db.run(`UPDATE ${table(m)} SET created_at = ?, modified_at = ? WHERE id = ?`, [at, at, id]); return at; };
  const person = () => { const f = pick(FIRST), l = pick(LAST); return { first_name: f, last_name: l }; };
  const mail = (p: any, c: string) => `${p.first_name}.${p.last_name}@${c.toLowerCase().replace(/[^a-z]+/g, '')}.example`.toLowerCase();
  const phone = () => `+1 555 ${int(200, 989)} ${String(int(0, 9999)).padStart(4, '0')}`;
  const work = (n: number) => { let d = addDays(t, n); while ([0, 6].includes(weekday(d))) d = addDays(d, 1); return d; };

  db.tx(() => {
    const vendor = mk('vendors', { name: 'Brightline Hardware Supply', email: 'orders@brightline.example', phone: phone(), category: 'Supplies' });
    const products = PRODUCTS.map(([name, code, category, unit_price, cost_price, stock]) => ({ id: mk('products', { name, code, category, unit_price, cost_price, active: true, track_stock: stock, qty_in_stock: stock ? int(20, 80) : 0, reorder_level: stock ? 15 : null, tax_rate: 10, unit: category === 'Service' ? 'Day' : category === 'Subscription' ? 'Year' : 'Each', vendor_id: stock ? vendor : null, description: '' }), name, unit_price }));
    const book = mk('price_books', { name: 'Partner prices', active: true, description: '10–15% below list for resellers' });
    for (const p of products) { db.insert('price_entries', { price_book_id: book, product_id: p.id, min_qty: 1, price: null, discount: 10 }); db.insert('price_entries', { price_book_id: book, product_id: p.id, min_qty: 10, price: null, discount: 15 }); }
    const camps = [mk('campaigns', { name: 'Spring webinar', type: 'Webinar', status: 'Completed', start_date: addDays(t, -80), end_date: addDays(t, -78), budget: 2500, actual_cost: 2140, expected_revenue: 30000 }), mk('campaigns', { name: 'Trade fair follow-up', type: 'Trade show', status: 'Active', start_date: addDays(t, -20), end_date: addDays(t, 20), budget: 6000, actual_cost: 3900, expected_revenue: 55000 })];

    const accounts = COMPANIES.map(([name, industry], i) => {
      const [city, country] = pick(CITIES);
      const id = mk('accounts', { name, industry, type: i < 13 ? 'Customer' : 'Prospect', website: `https://${name.toLowerCase().replace(/[^a-z]+/g, '')}.example`, phone: phone(), employees: int(8, 900), annual_revenue: int(4, 300) * 100000, billing_street: `${int(1, 240)} ${pick(['High Street', 'Station Road', 'Park Avenue', 'Mill Lane'])}`, billing_city: city, billing_country: country, owner_id: own() });
      past('accounts', id, int(60, 330));
      const people = Array.from({ length: int(1, 3) }, (_, k) => {
        const p = person();
        const c = mk('contacts', { ...p, account_id: id, title: k ? pick(['Office manager', 'Operations lead', 'Buyer', 'IT manager']) : pick(['Managing director', 'Head of operations', 'Finance director', 'Owner']), email: mail(p, name), phone: phone(), city, country, source: pick(['Referral', 'Website', 'Trade show']), owner_id: own() });
        past('contacts', c, int(30, 300));
        return c;
      });
      return { id, name, people };
    });

    const stages = ['Qualification', 'Needs analysis', 'Proposal sent', 'Negotiation'];
    const what = ['Yearly plan', 'Branch rollout', 'Equipment upgrade', 'Training package', 'Renewal', 'Pilot project', 'Support contract'];
    const deals: any[] = [];
    for (let i = 0; i < 58; i++) {
      const a = pick(accounts), old = int(5, 330), closed = i < 34, win = closed && r() < 0.62;
      const amount = int(8, 420) * 100;
      const v: Record<string, any> & { close_date: string; owner_id: number; contact_id: number; name: string } = { name: `${a.name.split(' ')[0]} – ${pick(what)}`, amount, account_id: a.id, contact_id: pick(a.people), close_date: closed ? addDays(t, -int(1, Math.max(2, old - 4))) : work(int(-6, 75)), stage: stages[0], type: pick(['New business', 'Existing business', 'Renewal']), source: pick(['Website', 'Referral', 'Trade show', 'Cold call', 'Partner', 'Email campaign']), owner_id: own(), next_step: closed ? null : pick(['Send proposal', 'Book a demo', 'Call finance team', 'Agree contract terms', 'Confirm budget']), campaign_id: r() < 0.2 ? pick(camps) : null };
      const id = mk('deals', v);
      const at = past('deals', id, old);
      // Replay the stages with believable dates, so funnels and stage times have something to show.
      const reached = closed ? (win ? 4 : int(1, 3)) : int(0, 3);
      const path = [...stages.slice(0, reached + (closed && !win ? 0 : 1)).filter((_, k) => k <= 3), ...(closed ? [win ? 'Won' : 'Lost'] : [])];
      const end = closed ? Date.parse(v.close_date + 'T12:00:00Z') : Date.now() - int(0, 12) * 864e5;
      const span = Math.max(864e5, end - Date.parse(at));
      db.run('DELETE FROM stage_history WHERE record_id = ?', [id]);
      path.forEach((st, k) => {
        const from = Date.parse(at) + (span * k) / path.length, to = k < path.length - 1 ? Date.parse(at) + (span * (k + 1)) / path.length : null;
        db.insert('stage_history', { module: 'deals', record_id: id, field: 'stage', from_value: path[k - 1] ?? null, to_value: st, amount, at: new Date(from).toISOString(), user_id: v.owner_id, seconds: to ? Math.round((to - from) / 1000) : null });
      });
      const last = path[path.length - 1];
      if (last !== stages[0]) {
        const keep = db.all('SELECT * FROM stage_history WHERE record_id = ?', [id]);
        updateRecord(ctx, 'deals', id, { stage: last, close_date: v.close_date, ...(last === 'Lost' ? { lost_reason: pick(['Price', 'Chose competitor', 'No budget', 'No decision', 'Bad timing']) } : {}) }, { silent: true, bulk: true, transition: true });
        db.run('DELETE FROM stage_history WHERE record_id = ?', [id]);
        for (const { id: _id, ...h } of keep) db.insert('stage_history', h);
        if (closed) db.run('UPDATE m_deals SET closed_at = ? WHERE id = ?', [new Date(end).toISOString(), id]);
      }
      db.run('UPDATE m_deals SET last_activity_at = ? WHERE id = ?', [new Date(Date.now() - int(0, closed ? 90 : 24) * 864e5).toISOString(), id]);
      deals.push({ ...v, id, a, amount, last });
    }

    for (let i = 0; i < 46; i++) {
      const p = person(), c = `${pick(['Bright', 'Silver', 'Swift', 'Prime', 'Royal', 'Sunny', 'Noble', 'Clear'])} ${pick(['Foods', 'Clinics', 'Motors', 'Studio', 'Traders', 'Textiles', 'Labs', 'Partners'])}`;
      const [city, country] = pick(CITIES);
      const old = Math.floor(Math.pow(r(), 1.4) * 150);
      const id = mk('leads', { ...p, company: c, title: pick(['Owner', 'Manager', 'Director', 'Buyer']), email: mail(p, c), phone: phone(), status: old < 5 ? 'New' : pick(['New', 'Attempted contact', 'Contacted', 'Qualified', 'Nurturing', 'Unqualified']), source: pick(['Website', 'Referral', 'Web form', 'Trade show', 'Social media', 'Cold call', 'Advertisement']), rating: pick(['Hot', 'Warm', 'Warm', 'Cold']), industry: pick(COMPANIES)[1], city, country, owner_id: own() });
      past('leads', id, old);
      db.run('UPDATE stage_history SET at = (SELECT created_at FROM m_leads WHERE id = ?) WHERE record_id = ?', [id, id]);
      if (r() < 0.35) db.insert('campaign_members', { campaign_id: pick(camps), record_id: id, module: 'leads', status: pick(['Sent', 'Opened', 'Clicked', 'Responded']), added_at: now() });
      if (old > 12 && r() < 0.32) {
        convertLead(systemCtx(userId, { source: 'convert', depth: 9 }), id, { createDeal: false });
        db.run('UPDATE m_leads SET converted_at = ? WHERE id = ?', [new Date(Date.now() - int(0, old - 5) * 864e5).toISOString(), id]);
        const conv = load('leads', id)?.converted;
        for (const [k, m] of [['contactId', 'contacts'], ['accountId', 'accounts']]) { const x = (typeof conv === 'string' ? JSON.parse(conv) : conv)?.[k]; if (x) db.run('INSERT OR IGNORE INTO record_tags (record_id, tag_id, module) SELECT ?, id, ? FROM tags WHERE name = ?', [x, m, 'Sample']); }
      }
    }

    const about = (d: any) => ({ related: { module: 'deals', id: d.id }, contact_id: d.contact_id });
    const openDeals = deals.filter((d) => !['Won', 'Lost'].includes(d.last));
    for (let i = 0; i < 34; i++) {
      const d = pick(openDeals), done = i < 12;
      const id = mk('tasks', { name: pick(['Send proposal', 'Call to confirm budget', 'Share case study', 'Prepare contract', 'Check references', 'Follow up on quote', 'Book site visit']), due_date: done ? addDays(t, -int(1, 25)) : i < 17 ? t : work(int(-4, 14)), priority: pick(['High', 'Normal', 'Normal', 'Low']), status: done ? 'Not started' : pick(['Not started', 'In progress']), owner_id: i < 20 ? userId : own(), ...about(d) });
      if (done) { updateRecord(ctx, 'tasks', id, { status: 'Completed' }, { silent: true, bulk: true }); db.run('UPDATE m_tasks SET completed_at = ? WHERE id = ?', [new Date(Date.now() - int(0, 10) * 864e5).toISOString(), id]); }
    }
    for (let i = 0; i < 26; i++) {
      const d = pick(deals), done = i < 14, day = done ? work(-int(1, 40)) : i === 14 ? t : work(int(0, 18));
      const start = zonedToUtc(day, `${String(int(9, 16)).padStart(2, '0')}:${pick(['00', '30'])}`, tz);
      mk('meetings', { name: pick(['Product demo', 'Kick-off meeting', 'Contract review', 'Discovery call', 'Quarterly review']), start_at: start, end_at: new Date(Date.parse(start) + pick([30, 45, 60]) * 6e4).toISOString(), status: done ? 'Held' : 'Scheduled', location: pick(['Video call', 'Their office', 'Our office']), owner_id: i % 2 ? userId : own(), ...about(d) });
    }
    for (let i = 0; i < 44; i++) {
      const d = pick(deals), done = i < 36, start = zonedToUtc(done ? addDays(t, -int(0, 45)) : work(int(0, 7)), `${String(int(9, 17)).padStart(2, '0')}:${pick(['10', '25', '40'])}`, tz);
      mk('calls', { name: `Call with ${d.a.name}`, direction: pick(['Outgoing', 'Outgoing', 'Incoming']), start_at: start, duration: done ? int(2, 28) : null, status: done ? 'Completed' : 'Planned', outcome: done ? pick(['Interested', 'Call back', 'Left voicemail', 'No answer', 'Not interested']) : null, owner_id: own(), ...about(d) });
    }
    const NOTES = ['Budget is approved for this quarter. They want everything in place before the new branch opens.', 'Main concern is moving their old data across. Offered to do a trial migration.', 'Comparing us with one other supplier. Price is less important than support hours.', 'Asked for a reference from a similar company. Sent details of two customers.', 'Decision maker is away until next week. Follow up then.'];
    for (const d of deals.slice(0, 40)) if (r() < 0.7) db.insert('notes', { module: 'deals', record_id: d.id, user_id: own(), body: pick(NOTES), created_at: new Date(Date.now() - int(1, 60) * 864e5).toISOString() });

    const lines = () => Array.from({ length: int(1, 3) }, () => { const p = pick(products); return { product_id: p.id, product_name: p.name, description: '', quantity: int(1, 6), unit_price: p.unit_price, discount: pick([0, 0, 5, 10]), discount_type: 'percent' as const, tax_rate: 10, total: 0 }; });
    deals.filter((d) => ['Proposal sent', 'Negotiation', 'Won'].includes(d.last)).slice(0, 22).forEach((d, i) => {
      const won = d.last === 'Won';
      const quote = mk('quotes', { name: d.name, account_id: d.a.id, contact_id: d.contact_id, deal_id: d.id, status: 'Sent', valid_until: addDays(t, 20), terms: 'Prices exclude delivery. Payment within 30 days.', owner_id: d.owner_id }, { lineItems: lines() });
      if (!won) return;
      const inv = convertDocument(ctx, 'quotes', quote, 'invoices');
      const at = addDays(t, -int(2, 160));
      updateRecord(ctx, 'invoices', inv, { invoice_date: at, due_date: addDays(at, 30), status: 'Sent' }, { silent: true, bulk: true, tags: ['Sample'] });
      const total = load('invoices', inv)!.total;
      if (i % 3) addPayment(ctx, inv, { amount: i % 5 === 0 ? Math.round(total * 50) / 100 : total, paid_on: addDays(at, int(3, 28)) > t ? t : addDays(at, int(3, 28)), method: pick(['Bank transfer', 'Card']) });
      else if (addDays(at, 30) < t) updateRecord(ctx, 'invoices', inv, { status: 'Overdue' }, { silent: true, bulk: true, transition: true });
    });
    mk('purchase_orders', { name: 'Scanner restock', vendor_id: vendor, status: 'Approved', order_date: addDays(t, -6), due_date: addDays(t, 8), owner_id: userId }, { lineItems: [{ product_id: products[4].id, product_name: products[4].name, description: '', quantity: 25, unit_price: 110, discount: 0, discount_type: 'percent', tax_rate: 0, total: 0 }] });
    const ISSUES = ['Cannot sign in on the tablet', 'Invoice shows the old address', 'Printer stops after a few receipts', 'How do we add a new branch?', 'Need a copy of last year’s contract', 'Scanner does not read small labels', 'Please change our billing contact'];
    for (let i = 0; i < 18; i++) {
      const a = pick(accounts), closed = i < 8;
      const id = mk('cases', { name: pick(ISSUES), description: 'Reported by the customer. See the conversation for details.', status: closed ? 'New' : pick(['New', 'In progress', 'Waiting on customer', 'Escalated']), priority: pick(['High', 'Normal', 'Normal', 'Low']), type: pick(['Question', 'Problem']), origin: pick(['Email', 'Phone', 'Portal', 'Web form']), account_id: a.id, contact_id: pick(a.people), owner_id: own() });
      past('cases', id, int(closed ? 10 : 0, closed ? 90 : 14));
      if (closed) updateRecord(ctx, 'cases', id, { status: 'Closed', resolution: 'Explained the steps by phone; the customer confirmed it works.' }, { silent: true, bulk: true });
    }
    for (const [name, category, answer] of [['How do I reset my password?', 'Getting started', 'On the sign-in page choose “Forgot your password?”, enter your email address and follow the link we send you.'], ['How long does delivery take?', 'Policy', 'Items in stock leave our warehouse within two working days. We send a tracking number as soon as your order ships.'], ['Where can I find my invoices?', 'Billing', 'Sign in to the customer portal and open Invoices. You can download each one as a PDF.']]) mk('solutions', { name, category, answer, status: 'Published', owner_id: userId });
    db.run('DELETE FROM notifications WHERE id > ?', [told]);
    audit(ctx, 'sample.add');
  });
  // Bulk writes skip roll-ups and the search index for speed; both are brought up to date here.
  for (const m of modules()) for (const row of db.all(`SELECT id FROM ${table(m.key)} t WHERE EXISTS (SELECT 1 FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE rt.record_id = t.id AND g.name = 'Sample') AND NOT EXISTS (SELECT 1 FROM search WHERE rowid = t.id)`)) { const rec = load(m.key, row.id); if (rec && !rec.converted_at) indexRecord(m.key, row.id, rec); }
}

export const sampleCount = () => Number(db.value("SELECT COUNT(*) FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE g.name = 'Sample'"));
export function removeSample(ctx: Ctx): number {
  let n = 0;
  db.tx(() => {
    for (const m of modules()) {
      const ids = db.all("SELECT rt.record_id AS id FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE g.name = 'Sample' AND rt.module = ?", [m.key]).map((x) => x.id);
      if (m.key === 'products' && ids.length) db.run('DELETE FROM stock_moves WHERE product_id IN (SELECT value FROM json_each(?))', [JSON.stringify(ids)]);
      if (ids.length) n += purgeRecords(ctx, m.key, ids);
    }
    db.run("DELETE FROM tags WHERE name = 'Sample'");
    audit(ctx, 'sample.remove', { details: { removed: n } });
  });
  return n;
}
