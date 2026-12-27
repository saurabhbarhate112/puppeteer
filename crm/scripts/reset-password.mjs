/** Locked out? Run on the computer that holds the data:  npm run reset-password -- you@example.com */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { config } from '../server/config.ts';
import { db } from '../server/db/index.ts';
import { setPassword } from '../server/security/auth.ts';

const email = process.argv[2]?.trim().toLowerCase(), twoStep = process.argv.includes('--two-step-off');
if (!fs.existsSync(config.dbFile)) { console.error(`\n  No data found in ${config.dataDir}. Run this from the folder you start the CRM in.\n`); process.exit(1); }
db.open(config.dbFile);
const people = db.all('SELECT id, name, email, active FROM users ORDER BY id'), u = people.find((p) => p.email.toLowerCase() === email);
if (!u) {
  console.error(`\n  ${email ? `Nobody uses ${email} here.` : 'Say whose password to reset:  npm run reset-password -- you@example.com'}\n\n  People in this CRM:\n${people.map((p) => `    ${p.email}  (${p.name}${p.active ? '' : ', not active'})`).join('\n')}\n`);
  await db.close(); process.exit(1);
}
const pw = randomBytes(12).toString('base64url');
await setPassword(u.id, pw, true);
db.run('DELETE FROM sessions WHERE user_id = ?', [u.id]);
db.run('UPDATE users SET active = 1 WHERE id = ?', [u.id]);
if (twoStep) db.run('UPDATE users SET totp_secret = NULL, totp_enabled = 0, recovery = '[]' WHERE id = ?', [u.id]);
db.insert('audit_log', { at: new Date().toISOString(), user_id: null, ip: null, action: 'user.reset_password', module: null, record_id: null, name: u.name, details: JSON.stringify({ from: 'command line', twoStepOff: twoStep }) });
await db.close();
console.log(`\n  New password for ${u.name}:  ${pw}\n\n  Sign in with it. You are then asked to choose your own.${twoStep ? '\n  Two-step sign-in is off.' : '\n  Lost the phone for two-step sign-in too? Add --two-step-off'}\n`);
