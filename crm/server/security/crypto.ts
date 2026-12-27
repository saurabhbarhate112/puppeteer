import crypto from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { config } from '../config.ts';

const scrypt = promisify(crypto.scrypt) as (p: string, s: Buffer, len: number, o: crypto.ScryptOptions) => Promise<Buffer>;
let key: Buffer | null = null;

/** 32-byte master key kept next to the database; protects mailbox passwords, API secrets and encrypted fields. */
export function masterKey(): Buffer {
  if (key) return key;
  if (!fs.existsSync(config.keyFile)) fs.writeFileSync(config.keyFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  key = Buffer.from(fs.readFileSync(config.keyFile, 'utf8').trim(), 'hex');
  if (key.length !== 32) throw new Error(`${config.keyFile} is damaged: expected 64 hex characters`);
  return key;
}
export function replaceKey(hex: string): void { fs.writeFileSync(config.keyFile, hex, { mode: 0o600 }); key = null; }

export function encrypt(text: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return 'enc1:' + Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}
export function decrypt(value: string | null | undefined): string {
  if (!value) return '';
  if (!value.startsWith('enc1:')) return value;
  const b = Buffer.from(value.slice(5), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const isEncrypted = (v: unknown): boolean => typeof v === 'string' && v.startsWith('enc1:');

const N = process.env.CRM_TEST_FAST_HASH === '1' ? 2 ** 10 : 2 ** 16;
export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw.normalize('NFKC'), salt, 32, { N, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return `scrypt$${N}$${salt.toString('base64')}$${h.toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, { N: Number(n), r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return crypto.timingSafeEqual(want, got);
}
let dummy: Promise<string> | null = null;
/** Spend the same time on unknown accounts so login timing reveals nothing. */
export async function burnPassword(pw: string): Promise<void> { dummy ??= hashPassword('unused'); await verifyPassword(pw, await dummy); }

const COMMON = new Set(['password', 'password1', 'password123', '1234567890', '12345678910', 'qwertyuiop', 'qwerty12345', 'letmein123', 'welcome123', 'admin12345', 'iloveyou12', 'changeme123', '0123456789', '1111111111', 'administrator']);
export function passwordProblem(pw: string, about: string[] = []): string | null {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters';
  if (pw.length > 200) return 'Use at most 200 characters';
  if (new Set(pw).size < 5 || COMMON.has(pw.toLowerCase())) return 'That password is too easy to guess';
  const l = pw.toLowerCase();
  if (about.some((a) => a.length > 3 && l.includes(a.toLowerCase()))) return 'Do not include your name or email in the password';
  return null;
}

export const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
export const hmac = (s: string) => crypto.createHmac('sha256', masterKey()).update(s).digest('base64url');
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/* ---- Two-step sign-in (RFC 6238 TOTP) ---- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret(): string { return [...crypto.randomBytes(20)].map((b) => B32[b & 31]).join('') + [...crypto.randomBytes(12)].map((b) => B32[b & 31]).join(''); }
function b32decode(s: string): Buffer {
  let bits = 0, val = 0;
  const out: number[] = [];
  for (const ch of s) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export function totpAt(secret: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(msg).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}
/** Returns the matched time step (for replay protection) or 0. */
export function verifyTotp(secret: string, code: string, lastStep = 0): number {
  const nowStep = Math.floor(Date.now() / 30000);
  const c = code.replace(/\s/g, '');
  for (const s of [nowStep, nowStep - 1, nowStep + 1]) if (s > lastStep && safeEqual(totpAt(secret, s), c)) return s;
  return 0;
}
