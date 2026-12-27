import { db } from './index.ts';

/** Ordered, append-only list. Each entry runs once, inside a transaction. */
const MIGRATIONS: string[] = [
  /* 1 — base schema */ `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE id_seq (id INTEGER PRIMARY KEY CHECK (id = 1), next INTEGER NOT NULL);
  INSERT INTO id_seq VALUES (1, 1000);

  CREATE TABLE roles (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, parent_id INTEGER REFERENCES roles(id), share_peers INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '');
  CREATE TABLE profiles (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '', system INTEGER NOT NULL DEFAULT 0, perms TEXT NOT NULL);
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
    role_id INTEGER NOT NULL REFERENCES roles(id), profile_id INTEGER NOT NULL REFERENCES profiles(id),
    active INTEGER NOT NULL DEFAULT 1, phone TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', timezone TEXT NOT NULL DEFAULT '',
    signature TEXT NOT NULL DEFAULT '', prefs TEXT NOT NULL DEFAULT '{}', notify TEXT NOT NULL DEFAULT '{}',
    totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0, totp_last INTEGER NOT NULL DEFAULT 0, recovery TEXT NOT NULL DEFAULT '[]',
    must_change INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT, available INTEGER NOT NULL DEFAULT 1,
    calendar_token TEXT, last_login_at TEXT, created_at TEXT NOT NULL);
  CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL, seen_at TEXT NOT NULL, expires_at TEXT NOT NULL, ip TEXT, ua TEXT) WITHOUT ROWID;
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE api_keys (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, prefix TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, readonly INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, used_at TEXT, expires_at TEXT);
  CREATE TABLE user_groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '', members TEXT NOT NULL DEFAULT '[]');

  CREATE TABLE modules (key TEXT PRIMARY KEY, label TEXT NOT NULL, plural TEXT NOT NULL, icon TEXT NOT NULL, grp TEXT NOT NULL, position INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, custom INTEGER NOT NULL DEFAULT 0, sharing TEXT NOT NULL DEFAULT 'read', features TEXT NOT NULL DEFAULT '{}') WITHOUT ROWID;
  CREATE TABLE fields (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, key TEXT NOT NULL, label TEXT NOT NULL, type TEXT NOT NULL, options TEXT NOT NULL DEFAULT '{}', required INTEGER NOT NULL DEFAULT 0, uniq INTEGER NOT NULL DEFAULT 0, system INTEGER NOT NULL DEFAULT 0, readonly INTEGER NOT NULL DEFAULT 0, encrypted INTEGER NOT NULL DEFAULT 0, personal INTEGER NOT NULL DEFAULT 0, help TEXT NOT NULL DEFAULT '', default_value TEXT, position INTEGER NOT NULL DEFAULT 0, UNIQUE(module, key));
  CREATE TABLE picklist_sets (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, options TEXT NOT NULL);
  CREATE TABLE layouts (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, sections TEXT NOT NULL, profile_ids TEXT NOT NULL DEFAULT '[]');
  CREATE TABLE layout_rules (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, cond TEXT NOT NULL, effect TEXT NOT NULL);
  CREATE TABLE validation_rules (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, cond TEXT NOT NULL, message TEXT NOT NULL, field TEXT);
  CREATE TABLE pipelines (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, is_default INTEGER NOT NULL DEFAULT 0, stages TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE lock_rules (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, cond TEXT NOT NULL);

  CREATE TABLE views (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, owner_id INTEGER, shared INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'table', filter TEXT NOT NULL, columns TEXT NOT NULL, sort TEXT NOT NULL DEFAULT '[]', group_field TEXT, system INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX views_module ON views(module);
  CREATE TABLE sharing_rules (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, from_who TEXT, cond TEXT, to_who TEXT NOT NULL, access TEXT NOT NULL);
  CREATE TABLE record_members (record_id INTEGER NOT NULL, module TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, access TEXT NOT NULL DEFAULT 'read', role TEXT NOT NULL DEFAULT '', split REAL NOT NULL DEFAULT 0, PRIMARY KEY (record_id, user_id)) WITHOUT ROWID;
  CREATE INDEX record_members_user ON record_members(user_id, module);
  CREATE TABLE territories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, parent_id INTEGER REFERENCES territories(id), manager_id INTEGER, members TEXT NOT NULL DEFAULT '[]', rules TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL DEFAULT 0);

  CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, color TEXT NOT NULL DEFAULT 'gray');
  CREATE TABLE record_tags (record_id INTEGER NOT NULL, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, module TEXT NOT NULL, PRIMARY KEY (record_id, tag_id)) WITHOUT ROWID;
  CREATE INDEX record_tags_tag ON record_tags(tag_id, module);
  CREATE TABLE notes (id INTEGER PRIMARY KEY, module TEXT NOT NULL, record_id INTEGER NOT NULL, user_id INTEGER, body TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, internal INTEGER NOT NULL DEFAULT 1, portal_author TEXT, created_at TEXT NOT NULL, updated_at TEXT);
  CREATE INDEX notes_record ON notes(record_id, id);
  CREATE TABLE files (id INTEGER PRIMARY KEY, sha TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, user_id INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX files_sha ON files(sha);
  CREATE TABLE attachments (id INTEGER PRIMARY KEY, file_id INTEGER NOT NULL REFERENCES files(id), module TEXT NOT NULL, record_id INTEGER NOT NULL, user_id INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX attachments_record ON attachments(record_id);
  CREATE TABLE folders (id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE, owner_id INTEGER, shared INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
  CREATE TABLE documents (id INTEGER PRIMARY KEY, folder_id INTEGER REFERENCES folders(id) ON DELETE CASCADE, file_id INTEGER NOT NULL REFERENCES files(id), name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1, history TEXT NOT NULL DEFAULT '[]', user_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX documents_folder ON documents(folder_id);
  CREATE TABLE line_items (id INTEGER PRIMARY KEY, module TEXT NOT NULL, record_id INTEGER NOT NULL, product_id INTEGER, product_name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', quantity REAL NOT NULL, unit_price REAL NOT NULL, discount REAL NOT NULL DEFAULT 0, discount_type TEXT NOT NULL DEFAULT 'percent', tax_rate REAL NOT NULL DEFAULT 0, total REAL NOT NULL, position INTEGER NOT NULL);
  CREATE INDEX line_items_record ON line_items(record_id, position);
  CREATE INDEX line_items_product ON line_items(product_id);
  CREATE TABLE payments (id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL, paid_on TEXT NOT NULL, amount REAL NOT NULL, method TEXT NOT NULL DEFAULT '', reference TEXT NOT NULL DEFAULT '', user_id INTEGER, created_at TEXT NOT NULL);
  CREATE INDEX payments_invoice ON payments(invoice_id);
  CREATE TABLE stock_moves (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, qty REAL NOT NULL, reason TEXT NOT NULL, module TEXT, record_id INTEGER, user_id INTEGER, at TEXT NOT NULL);
  CREATE INDEX stock_moves_product ON stock_moves(product_id, id);
  CREATE INDEX stock_moves_record ON stock_moves(record_id);
  CREATE TABLE price_entries (id INTEGER PRIMARY KEY, price_book_id INTEGER NOT NULL, product_id INTEGER NOT NULL, min_qty REAL NOT NULL DEFAULT 1, price REAL, discount REAL, UNIQUE(price_book_id, product_id, min_qty));
  CREATE TABLE contact_roles (record_id INTEGER NOT NULL, contact_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT '', PRIMARY KEY (record_id, contact_id)) WITHOUT ROWID;
  CREATE INDEX contact_roles_contact ON contact_roles(contact_id);
  CREATE TABLE stage_history (id INTEGER PRIMARY KEY, module TEXT NOT NULL, record_id INTEGER NOT NULL, field TEXT NOT NULL, from_value TEXT, to_value TEXT, amount REAL, at TEXT NOT NULL, user_id INTEGER, seconds INTEGER);
  CREATE INDEX stage_history_record ON stage_history(record_id, id);
  CREATE INDEX stage_history_at ON stage_history(module, field, at);

  CREATE TABLE audit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, user_id INTEGER, ip TEXT, action TEXT NOT NULL, module TEXT, record_id INTEGER, name TEXT, details TEXT);
  CREATE INDEX audit_record ON audit_log(record_id, id) WHERE record_id IS NOT NULL;
  CREATE INDEX audit_user ON audit_log(user_id, id);
  CREATE INDEX audit_action ON audit_log(action, id);
  CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END;

  CREATE TABLE jobs (id INTEGER PRIMARY KEY, type TEXT NOT NULL, payload TEXT NOT NULL, run_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5, error TEXT, key TEXT, record_id INTEGER, created_at TEXT NOT NULL, done_at TEXT);
  CREATE INDEX jobs_due ON jobs(run_at) WHERE status = 'pending';
  CREATE INDEX jobs_key ON jobs(key) WHERE key IS NOT NULL;
  CREATE INDEX jobs_status ON jobs(status, id);
  CREATE TABLE notifications (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, at TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', module TEXT, record_id INTEGER, read INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX notifications_user ON notifications(user_id, id);
  CREATE TABLE follows (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, record_id INTEGER NOT NULL, module TEXT NOT NULL, PRIMARY KEY (user_id, record_id)) WITHOUT ROWID;
  CREATE INDEX follows_record ON follows(record_id);
  CREATE TABLE recents (user_id INTEGER NOT NULL, record_id INTEGER NOT NULL, module TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (user_id, record_id)) WITHOUT ROWID;
  CREATE INDEX recents_at ON recents(user_id, at);
  CREATE TABLE reminders (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, module TEXT NOT NULL, record_id INTEGER NOT NULL, at TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX reminders_due ON reminders(at) WHERE sent = 0;
  CREATE INDEX reminders_record ON reminders(record_id);

  CREATE TABLE email_accounts (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, email TEXT NOT NULL, smtp TEXT, imap TEXT, shared INTEGER NOT NULL DEFAULT 0, inbound TEXT NOT NULL DEFAULT 'match', state TEXT NOT NULL DEFAULT '{}', last_sync_at TEXT, last_error TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
  CREATE TABLE email_templates (id INTEGER PRIMARY KEY, name TEXT NOT NULL, module TEXT, folder TEXT NOT NULL DEFAULT 'General', subject TEXT NOT NULL, body TEXT NOT NULL, user_id INTEGER, shared INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT);
  CREATE TABLE emails (id INTEGER PRIMARY KEY, direction TEXT NOT NULL, account_id INTEGER, user_id INTEGER, from_addr TEXT NOT NULL, to_addrs TEXT NOT NULL, cc TEXT NOT NULL DEFAULT '', bcc TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL, html TEXT NOT NULL DEFAULT '', body_text TEXT NOT NULL DEFAULT '', message_id TEXT, in_reply_to TEXT, thread TEXT, status TEXT NOT NULL, error TEXT, at TEXT NOT NULL, token TEXT UNIQUE, opens INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, opened_at TEXT, replied_at TEXT, template_id INTEGER, campaign_id INTEGER, cadence_id INTEGER, mailing_id INTEGER, file_ids TEXT NOT NULL DEFAULT '[]', is_read INTEGER NOT NULL DEFAULT 1, private INTEGER NOT NULL DEFAULT 0);
  CREATE UNIQUE INDEX emails_message ON emails(message_id) WHERE message_id IS NOT NULL;
  CREATE INDEX emails_thread ON emails(thread);
  CREATE INDEX emails_mailing ON emails(mailing_id) WHERE mailing_id IS NOT NULL;
  CREATE INDEX emails_at ON emails(at);
  CREATE INDEX emails_campaign ON emails(campaign_id) WHERE campaign_id IS NOT NULL;
  CREATE INDEX emails_user ON emails(user_id, at);
  CREATE TABLE email_links (email_id INTEGER NOT NULL REFERENCES emails(id) ON DELETE CASCADE, record_id INTEGER NOT NULL, module TEXT NOT NULL, PRIMARY KEY (record_id, email_id)) WITHOUT ROWID;
  CREATE INDEX email_links_email ON email_links(email_id);
  CREATE TABLE email_events (id INTEGER PRIMARY KEY, email_id INTEGER NOT NULL REFERENCES emails(id) ON DELETE CASCADE, type TEXT NOT NULL, at TEXT NOT NULL, url TEXT);
  CREATE INDEX email_events_email ON email_events(email_id);
  CREATE TABLE unsubscribes (email TEXT PRIMARY KEY COLLATE NOCASE, at TEXT NOT NULL, source TEXT NOT NULL DEFAULT '') WITHOUT ROWID;
  CREATE TABLE messages (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, direction TEXT NOT NULL, module TEXT, record_id INTEGER, user_id INTEGER, number TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, error TEXT, external_id TEXT, at TEXT NOT NULL);
  CREATE INDEX messages_record ON messages(record_id, id);

  CREATE TABLE workflows (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, trigger_def TEXT NOT NULL, branches TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, runs INTEGER NOT NULL DEFAULT 0, last_run_at TEXT, created_by INTEGER, created_at TEXT NOT NULL);
  CREATE TABLE workflow_runs (id INTEGER PRIMARY KEY, workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, record_id INTEGER NOT NULL, at TEXT NOT NULL, key TEXT, status TEXT NOT NULL, detail TEXT);
  CREATE UNIQUE INDEX workflow_runs_key ON workflow_runs(workflow_id, record_id, key) WHERE key IS NOT NULL;
  CREATE INDEX workflow_runs_wf ON workflow_runs(workflow_id, id);
  CREATE TABLE blueprints (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, field TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, cond TEXT, pipeline_id INTEGER, transitions TEXT NOT NULL, slas TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL);
  CREATE TABLE sla_timers (id INTEGER PRIMARY KEY, blueprint_id INTEGER NOT NULL REFERENCES blueprints(id) ON DELETE CASCADE, record_id INTEGER NOT NULL, state TEXT NOT NULL, due_at TEXT NOT NULL, fired INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX sla_due ON sla_timers(due_at) WHERE fired = 0;
  CREATE INDEX sla_record ON sla_timers(record_id);
  CREATE TABLE approval_processes (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, run_on TEXT NOT NULL DEFAULT 'create_edit', cond TEXT NOT NULL, steps TEXT NOT NULL, on_approve TEXT NOT NULL DEFAULT '[]', on_reject TEXT NOT NULL DEFAULT '[]', lock_record INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE approvals (id INTEGER PRIMARY KEY, process_id INTEGER REFERENCES approval_processes(id) ON DELETE CASCADE, module TEXT NOT NULL, record_id INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', step INTEGER NOT NULL DEFAULT 0, approvers TEXT NOT NULL DEFAULT '[]', decisions TEXT NOT NULL DEFAULT '[]', requested_by INTEGER, created_at TEXT NOT NULL, done_at TEXT);
  CREATE INDEX approvals_record ON approvals(record_id);
  CREATE INDEX approvals_status ON approvals(status, id);
  CREATE TABLE assignment_rules (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, entries TEXT NOT NULL, fallback_id INTEGER, state TEXT NOT NULL DEFAULT '{}');
  CREATE TABLE scoring_rules (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, rules TEXT NOT NULL, signals TEXT NOT NULL DEFAULT '{}');
  CREATE TABLE touchpoints (record_id INTEGER NOT NULL, signal TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, last_at TEXT, PRIMARY KEY (record_id, signal)) WITHOUT ROWID;
  CREATE TABLE cadences (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, steps TEXT NOT NULL, exit_on TEXT NOT NULL DEFAULT '["replied"]', enrol TEXT, created_at TEXT NOT NULL);
  CREATE TABLE cadence_enrollments (id INTEGER PRIMARY KEY, cadence_id INTEGER NOT NULL REFERENCES cadences(id) ON DELETE CASCADE, module TEXT NOT NULL, record_id INTEGER NOT NULL, step INTEGER NOT NULL DEFAULT 0, next_at TEXT, status TEXT NOT NULL DEFAULT 'active', user_id INTEGER, created_at TEXT NOT NULL, ended_at TEXT, reason TEXT);
  CREATE INDEX cadence_due ON cadence_enrollments(next_at) WHERE status = 'active';
  CREATE INDEX cadence_record ON cadence_enrollments(record_id);
  CREATE TABLE macros (id INTEGER PRIMARY KEY, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'macro', icon TEXT NOT NULL DEFAULT '', actions TEXT NOT NULL DEFAULT '[]', url TEXT, user_id INTEGER, shared INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0);

  CREATE TABLE campaign_members (campaign_id INTEGER NOT NULL, record_id INTEGER NOT NULL, module TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Planned', added_at TEXT NOT NULL, PRIMARY KEY (campaign_id, record_id)) WITHOUT ROWID;
  CREATE INDEX campaign_members_record ON campaign_members(record_id);
  CREATE TABLE mailings (id INTEGER PRIMARY KEY, name TEXT NOT NULL, module TEXT NOT NULL, filter TEXT, record_ids TEXT, campaign_id INTEGER, account_id INTEGER, subject TEXT NOT NULL, body TEXT NOT NULL, template_id INTEGER, status TEXT NOT NULL, run_at TEXT NOT NULL, user_id INTEGER, total INTEGER NOT NULL DEFAULT 0, queued INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE webforms (id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL, module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, active INTEGER NOT NULL DEFAULT 1, fields TEXT NOT NULL, settings TEXT NOT NULL, visits INTEGER NOT NULL DEFAULT 0, submissions INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT NOT NULL);
  CREATE TABLE webform_entries (id INTEGER PRIMARY KEY, form_id INTEGER NOT NULL REFERENCES webforms(id) ON DELETE CASCADE, at TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, record_id INTEGER, referrer TEXT, ip TEXT);
  CREATE INDEX webform_entries_form ON webform_entries(form_id, id);
  CREATE TABLE booking_pages (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', duration INTEGER NOT NULL DEFAULT 30, buffer INTEGER NOT NULL DEFAULT 0, notice_hours INTEGER NOT NULL DEFAULT 4, days_ahead INTEGER NOT NULL DEFAULT 21, hours TEXT NOT NULL, location TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE portal_users (id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT, invite_hash TEXT, invite_expires TEXT, active INTEGER NOT NULL DEFAULT 1, failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_login_at TEXT, created_at TEXT NOT NULL);
  CREATE TABLE portal_sessions (id TEXT PRIMARY KEY, portal_user_id INTEGER NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE public_links (token TEXT PRIMARY KEY, module TEXT NOT NULL, record_id INTEGER NOT NULL, created_at TEXT NOT NULL, viewed_at TEXT, views INTEGER NOT NULL DEFAULT 0, decision TEXT, decided_at TEXT, decided_by TEXT, decided_ip TEXT) WITHOUT ROWID;
  CREATE INDEX public_links_record ON public_links(record_id);

  CREATE TABLE reports (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', folder TEXT NOT NULL DEFAULT 'My reports', module TEXT NOT NULL REFERENCES modules(key) ON DELETE CASCADE, def TEXT NOT NULL, owner_id INTEGER, shared INTEGER NOT NULL DEFAULT 1, system INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT);
  CREATE TABLE report_schedules (id INTEGER PRIMARY KEY, report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, frequency TEXT NOT NULL, day INTEGER NOT NULL DEFAULT 1, time TEXT NOT NULL DEFAULT '08:00', format TEXT NOT NULL DEFAULT 'xlsx', recipients TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, last_run_at TEXT, next_run_at TEXT);
  CREATE TABLE dashboards (id INTEGER PRIMARY KEY, name TEXT NOT NULL, owner_id INTEGER, shared INTEGER NOT NULL DEFAULT 0, widgets TEXT NOT NULL, system INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
  CREATE TABLE forecast_targets (period TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, amount REAL NOT NULL, PRIMARY KEY (period, user_id)) WITHOUT ROWID;
  CREATE TABLE currencies (code TEXT PRIMARY KEY, name TEXT NOT NULL, symbol TEXT NOT NULL, rate REAL NOT NULL, active INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID;
  CREATE TABLE imports (id INTEGER PRIMARY KEY, module TEXT NOT NULL, file_name TEXT NOT NULL, user_id INTEGER, status TEXT NOT NULL, options TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, errors TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, done_at TEXT);
  CREATE TABLE web_tabs (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'globe', position INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE consents (id INTEGER PRIMARY KEY, record_id INTEGER NOT NULL, module TEXT NOT NULL, purpose TEXT NOT NULL, basis TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, user_id INTEGER);
  CREATE INDEX consents_record ON consents(record_id);

  CREATE VIRTUAL TABLE search USING fts5(title, body, module UNINDEXED, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3');
  `,
  'ALTER TABLE email_accounts ADD COLUMN oauth TEXT;',
  // The navy look replaced green as the standard one.
  `UPDATE settings SET value = json_set(value, '$.accent', 'navy') WHERE key = 'org' AND json_extract(value, '$.accent') = 'pine';`,
];

export function migrate(): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)');
  let v = db.value<number>('SELECT MAX(version) FROM schema_version') ?? 0;
  for (; v < MIGRATIONS.length; v++) {
    db.tx(() => {
      db.exec(MIGRATIONS[v]);
      db.run('INSERT INTO schema_version VALUES (?)', [v + 1]);
    });
  }
  db.reset();
}

/** Record ids are unique across every module, so notes, files, emails… can point at any record. */
export function nextIds(count = 1): number {
  const first = db.value<number>('SELECT next FROM id_seq');
  db.run('UPDATE id_seq SET next = next + ?', [count]);
  return first;
}
