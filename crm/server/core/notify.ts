import { db, json, marks, now } from '../db/index.ts';
import { usersById } from './access.ts';
import { emit } from './bus.ts';
import { getSecret } from './settings.ts';

/** Every notification people can switch on or off, per channel. `email` = default for the email channel. */
export const NOTIFY_TYPES = {
  assigned: { label: 'A record is assigned to me', email: false },
  mention: { label: 'Someone mentions me in a note', email: true },
  follow: { label: 'A record I follow changes', email: false },
  reminder: { label: 'Reminders for tasks, calls and meetings', email: false },
  approval: { label: 'Something needs my approval, or mine was decided', email: true },
  email: { label: 'A customer opens or replies to my email', email: false },
  form: { label: 'A web form, booking or portal request arrives', email: true },
  automation: { label: 'Alerts from workflows and process deadlines', email: false },
  data: { label: 'Imports, exports and backups finish or fail', email: false },
} as const;
export type NotifyType = keyof typeof NOTIFY_TYPES;

let mailer: ((userId: number, title: string, body: string, module?: string, recordId?: number) => void) | null = null;
export const setNotifyMailer = (f: typeof mailer) => { mailer = f; };

export function notify(userIds: (number | null | undefined)[], type: NotifyType, title: string, x: { body?: string; module?: string; recordId?: number; except?: number } = {}): void {
  const ids = [...new Set(userIds.filter((u): u is number => !!u && u !== x.except))].filter((u) => usersById().get(u)?.active);
  if (!ids.length) return;
  const prefs = new Map(db.all(`SELECT id, notify FROM users WHERE id IN (${marks(ids.length)})`, ids).map((r) => [r.id, json<any>(r.notify, {})]));
  for (const id of ids) {
    const p = prefs.get(id)?.[type] ?? {};
    if (p.app !== false) {
      const n = { user_id: id, at: now(), type, title: title.slice(0, 200), body: (x.body ?? '').slice(0, 500), module: x.module ?? null, record_id: x.recordId ?? null };
      const nid = db.insert('notifications', n);
      db.afterCommit(() => emit({ type: 'notification', userId: id, data: { ...n, id: nid, read: 0 } }));
    }
    if ((p.email ?? NOTIFY_TYPES[type].email) && getSecret('smtp')) mailer?.(id, title, x.body ?? '', x.module, x.recordId);
  }
}
