import { db, now } from '../db/index.ts';
import type { Ctx } from './access.ts';

export function audit(ctx: Pick<Ctx, 'user' | 'ip'> | null, action: string, x: { module?: string; recordId?: number; name?: string; details?: any } = {}): void {
  db.insert('audit_log', {
    at: now(), user_id: ctx?.user.id ?? null, ip: ctx?.ip ?? null, action, module: x.module ?? null, record_id: x.recordId ?? null, name: x.name ?? null,
    details: x.details === undefined ? null : JSON.stringify(x.details),
  });
}
