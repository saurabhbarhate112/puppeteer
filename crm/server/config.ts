import fs from 'node:fs';
import path from 'node:path';

try { process.loadEnvFile?.(path.resolve('.env')); } catch { /* .env is optional */ }

const dataDir = path.resolve(process.env.CRM_DATA_DIR || 'data');

export const config = {
  version: '1.0.0',
  port: Number(process.env.CRM_PORT || 4600),
  /** Loopback by default: nobody else on the network can reach the CRM until you opt in. */
  host: process.env.CRM_HOST || '127.0.0.1',
  dataDir,
  dbFile: path.join(dataDir, 'crm.db'),
  filesDir: path.join(dataDir, 'files'),
  backupDir: path.join(dataDir, 'backups'),
  tmpDir: path.join(dataDir, 'tmp'),
  keyFile: path.join(dataDir, 'secret.key'),
  trustProxy: process.env.CRM_TRUST_PROXY === '1',
  /** Lets webhooks/chat/mail reach private network addresses. Off by default (SSRF protection). */
  allowPrivateHosts: process.env.CRM_ALLOW_PRIVATE_HOSTS === '1',
  maxUpload: Number(process.env.CRM_MAX_UPLOAD_MB || 50) * 1024 * 1024,
  /** Microsoft's own servers. Not a setting; tests point these at stand-ins. */
  microsoft: { login: 'https://login.microsoftonline.com', smtp: ['smtp.office365.com', 587] as [string, number], imap: ['outlook.office365.com', 993] as [string, number] },
  quiet: process.env.CRM_QUIET === '1',
};

export function ensureDirs(): void {
  for (const d of [config.dataDir, config.filesDir, config.backupDir, config.tmpDir]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
}
