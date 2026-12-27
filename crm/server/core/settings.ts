import { db, json } from '../db/index.ts';
import { decrypt, encrypt } from '../security/crypto.ts';

export interface OrgSettings {
  company: string; tagline: string; address: string; email: string; phone: string; website: string; taxId: string; logoFileId: number | null;
  timezone: string; currency: string; locale: string; dateFormat: 'dmy' | 'mdy' | 'ymd'; weekStart: number; fiscalStart: number;
  businessHours: { days: number[]; start: string; end: string }; holidays: string[];
  baseUrl: string; accent: string; terms: string; footer: string;
}
const ORG: OrgSettings = {
  company: 'My company', tagline: '', address: '', email: '', phone: '', website: '', taxId: '', logoFileId: null,
  timezone: 'UTC', currency: 'USD', locale: 'en-US', dateFormat: 'dmy', weekStart: 1, fiscalStart: 1,
  businessHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }, holidays: [],
  baseUrl: '', accent: 'pine', terms: '', footer: '',
};
export interface SecuritySettings { sessionHours: number; idleMinutes: number; require2fa: boolean; allowedIps: string[]; maxFailed: number; lockMinutes: number; auditDays: number; exportAdminsOnly: boolean }
const SECURITY: SecuritySettings = { sessionHours: 168, idleMinutes: 0, require2fa: false, allowedIps: [], maxFailed: 8, lockMinutes: 15, auditDays: 0, exportAdminsOnly: false };
export interface BackupSettings { enabled: boolean; hour: number; keep: number; extraDir: string }
const BACKUP: BackupSettings = { enabled: true, hour: 2, keep: 14, extraDir: '' };

const DEFAULTS: Record<string, any> = { org: ORG, security: SECURITY, backup: BACKUP };
const cache = new Map<string, any>();

export function getSetting<T = any>(key: string, fallback?: T): T {
  if (!cache.has(key)) {
    const raw = db.get('SELECT value FROM settings WHERE key = ?', [key]);
    const v = raw ? json(raw.value, null) : null;
    cache.set(key, DEFAULTS[key] ? { ...DEFAULTS[key], ...(v ?? {}) } : v);
  }
  return cache.get(key) ?? (fallback as T);
}
export function setSetting(key: string, value: any): void {
  db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
  cache.delete(key);
}
export const clearSettings = () => cache.clear();
export const org = () => getSetting<OrgSettings>('org');
export const security = () => getSetting<SecuritySettings>('security');

/** Integration credentials are stored encrypted as one JSON blob per provider. */
export function getSecret<T = any>(key: string): T | null {
  const v = getSetting<string>('secret:' + key);
  return v ? (JSON.parse(decrypt(v)) as T) : null;
}
export function setSecret(key: string, value: any): void { setSetting('secret:' + key, value === null ? null : encrypt(JSON.stringify(value))); }

/** Address other people can reach the CRM on – used in emails, web forms and tracking links. */
let lastOrigin = '';
export const noteOrigin = (o: string) => { lastOrigin ||= o; };
export const baseUrl = () => (org().baseUrl || lastOrigin || 'http://localhost:4600').replace(/\/+$/, '');
