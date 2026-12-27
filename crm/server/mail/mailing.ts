/** Mass email: one message to everyone in a list or view, sent at a pace the mail server accepts. */
import type { Filter } from '../../shared/types.ts';
import { db, json, now } from '../db/index.ts';
import { table } from '../meta/service.ts';
import { ctxFor } from '../core/access.ts';
import { notify } from '../core/notify.ts';
import { whereFor } from '../core/query.ts';
import { load } from '../core/records.ts';
import { getSecret } from '../core/settings.ts';
import { emailOf } from '../automation/actions.ts';
import { onJob } from '../automation/jobs.ts';
import { isUnsubscribed, queueEmail, type Smtp } from './send.ts';

export function registerMailings(): void {
  onJob('mailing.run', async ({ id }) => {
    const m = db.get("SELECT * FROM mailings WHERE id = ? AND status = 'scheduled'", [id]);
    if (!m) return;
    const ctx = ctxFor(m.user_id);
    db.run("UPDATE mailings SET status = 'sending' WHERE id = ?", [id]);
    let rows: { id: number; module: string }[];
    if (m.campaign_id && !m.record_ids && !m.filter) rows = db.all('SELECT record_id AS id, module FROM campaign_members WHERE campaign_id = ?', [m.campaign_id]) as any;
    else {
      const w = whereFor(ctx, m.module, { filter: json<Filter | null>(m.filter, null), ids: json<number[] | undefined>(m.record_ids, undefined) });
      rows = (await db.read(`SELECT t.id FROM ${table(m.module)} t WHERE ${w.sql} LIMIT 50000`, w.params)).map((r) => ({ id: r.id, module: m.module }));
    }
    const perMinute = Math.max(1, getSecret<Smtp>('smtp')?.perMinute ?? 60);
    const seen = new Set<string>();
    let queued = 0, skipped = 0;
    for (let i = 0; i < rows.length; i += 100) {
      db.tx(() => {
        for (const r of rows.slice(i, i + 100)) {
          const rec = load(r.module, r.id);
          const email = rec && emailOf(r.module, rec);
          if (!rec || !email || seen.has(email) || rec.email_opt_out || isUnsubscribed(email)) { skipped++; continue; }
          seen.add(email);
          const ok = queueEmail({ module: r.module, recordId: r.id, rec, to: [email], subject: m.subject, body: m.body, templateId: m.template_id ?? undefined, userId: m.user_id, accountId: m.account_id, automated: true, mailingId: id, campaignId: m.campaign_id ?? undefined, runAt: new Date(Date.now() + Math.floor(queued / perMinute) * 60000).toISOString() });
          if (!ok) { skipped++; continue; }
          queued++;
          if (m.campaign_id) db.run("INSERT INTO campaign_members (campaign_id, record_id, module, status, added_at) VALUES (?, ?, ?, 'Sent', ?) ON CONFLICT(campaign_id, record_id) DO UPDATE SET status = CASE WHEN status = 'Planned' THEN 'Sent' ELSE status END", [m.campaign_id, r.id, r.module, now()]);
        }
      });
      await new Promise((r) => setImmediate(r));
    }
    db.run("UPDATE mailings SET status = 'sent', total = ?, queued = ?, skipped = ? WHERE id = ?", [rows.length, queued, skipped, id]);
    notify([m.user_id], 'data', `“${m.name}” is on its way to ${queued} ${queued === 1 ? 'person' : 'people'}`, { body: skipped ? `${skipped} skipped: no address, duplicate or opted out` : '' });
  });
}
