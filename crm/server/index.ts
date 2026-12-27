import os from 'node:os';
import { config } from './config.ts';
import { start, stop } from './start.ts';

process.umask(0o077); // everything the CRM writes is for its own user only
try {
  const app = await start();
  const lan = config.host === '127.0.0.1' || config.host === 'localhost' ? [] : Object.values(os.networkInterfaces()).flat().filter((x) => x && x.family === 'IPv4' && !x.internal).map((x) => `http://${x!.address}:${config.port}`);
  console.log(`\n  Hearth CRM ${config.version} is running\n\n  Open   http://localhost:${config.port}\n${lan.map((u) => `         ${u}\n`).join('')}  Data   ${config.dataDir}\n\n  Press Ctrl+C to stop.\n`);
  let closing = false;
  const quit = async () => {
    if (closing) return;
    closing = true;
    const hard = setTimeout(() => process.exit(1), 10000);
    hard.unref();
    await stop(app).catch((e) => console.error(e));
    process.exit(0);
  };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
} catch (e: any) {
  if (e?.code === 'EADDRINUSE') console.error(`\n  Port ${config.port} is already in use. Is the CRM already running?\n  To use another port, set CRM_PORT, for example: CRM_PORT=4700 npm start\n`);
  else console.error(e);
  process.exit(1);
}
process.on('unhandledRejection', (e) => console.error('[error]', e));
