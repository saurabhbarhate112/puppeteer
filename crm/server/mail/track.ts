/** Opens, clicks, unsubscribes and replies. */
import { db, now } from '../db/index.ts';
import { getField, table } from '../meta/service.ts';
import { systemCtx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { notify } from '../core/notify.ts';
import { load } from '../core/records.ts';
import { stopCadences } from '../automation/cadences.ts';
import { touch, type Signal } from '../automation/scoring.ts';
import { fireEvent } from '../automation/workflows.ts';

const people = (emailId: number) => db.all("SELECT record_id AS id, module FROM email_links WHERE email_id = ? AND module IN ('leads', 'contacts')", [emailId]);
const RANK = ['Planned', 'Sent', 'Opened', 'Clicked', 'Responded', 'Unsubscribed'];
export function campaignStatus(campaignId: number, recordId: number, status: string): void {
  const m = db.get('SELECT status FROM campaign_members WHERE campaign_id = ? AND record_id = ?', [campaignId, recordId]);
  if (m && RANK.indexOf(status) > RANK.indexOf(m.status)) db.run('UPDATE campaign_members SET status = ? WHERE campaign_id = ? AND record_id = ?', [status, campaignId, recordId]);
}

export function signal(e: any, type: 'open' | 'click' | 'reply', url?: string): void {
  const first = type === 'open' ? !e.opened_at : type === 'click' ? !e.clicks : !e.replied_at;
  db.tx(() => {
    db.insert('email_events', { email_id: e.id, type, at: now(), url: url ?? null });
    if (type === 'open') db.run('UPDATE emails SET opens = opens + 1, opened_at = COALESCE(opened_at, ?) WHERE id = ?', [now(), e.id]);
    if (type === 'click') db.run('UPDATE emails SET clicks = clicks + 1, opened_at = COALESCE(opened_at, ?), opens = MAX(opens, 1) WHERE id = ?', [now(), e.id]);
    if (type === 'reply') db.run('UPDATE emails SET replied_at = COALESCE(replied_at, ?) WHERE id = ?', [now(), e.id]);
    if (!first) return;
    const sig: Signal = type === 'open' ? 'email_opened' : type === 'click' ? 'email_clicked' : 'email_replied';
    for (const p of people(e.id)) {
      const ctx = systemCtx(e.user_id);
      touch(ctx, p.module, p.id, sig);
      if (e.campaign_id) campaignStatus(e.campaign_id, p.id, type === 'open' ? 'Opened' : type === 'click' ? 'Clicked' : 'Responded');
      if (type === 'reply') stopCadences(ctx, p.id, 'replied');
      fireEvent(ctx, p.module, p.id, sig as any);
      const rec = load(p.module, p.id);
      if (rec && e.user_id && !e.campaign_id) notify([e.user_id], 'email', `${rec.name} ${type === 'open' ? 'opened' : type === 'click' ? 'clicked a link in' : 'replied to'} “${e.subject}”`, { module: p.module, recordId: p.id });
    }
  });
}

export function unsubscribe(email: string, source: string): void {
  db.tx(() => {
    db.run('INSERT OR IGNORE INTO unsubscribes (email, at, source) VALUES (?, ?, ?)', [email.toLowerCase(), now(), source]);
    for (const m of ['leads', 'contacts']) {
      if (!getField(m, 'email_opt_out')) continue;
      for (const r of db.all(`SELECT id, name FROM ${table(m)} WHERE email = ? AND deleted_at IS NULL`, [email.toLowerCase()])) {
        db.run(`UPDATE ${table(m)} SET email_opt_out = 1 WHERE id = ?`, [r.id]);
        audit(systemCtx(), 'record.update', { module: m, recordId: r.id, name: r.name, details: { changes: { email_opt_out: ['No', 'Yes'] }, via: source } });
        for (const c of db.all('SELECT campaign_id FROM campaign_members WHERE record_id = ?', [r.id])) campaignStatus(c.campaign_id, r.id, 'Unsubscribed');
        stopCadences(systemCtx(), r.id, 'unsubscribed');
      }
    }
  });
}
export function resubscribe(email: string): void {
  db.run('DELETE FROM unsubscribes WHERE email = ?', [email.toLowerCase()]);
}
