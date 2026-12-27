/** Bring the whole system up or down. Used by the server itself and by the tests. */
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { registerApprovals } from './automation/approvals.ts';
import { registerAssignment } from './automation/assignment.ts';
import { registerBlueprints } from './automation/blueprint.ts';
import { registerCadences } from './automation/cadences.ts';
import { startJobs, stopJobs } from './automation/jobs.ts';
import { startScheduler, stopScheduler } from './automation/scheduler.ts';
import { registerScoring } from './automation/scoring.ts';
import { registerWorkflows } from './automation/workflows.ts';
import { config, ensureDirs } from './config.ts';
import { db } from './db/index.ts';
import { migrate } from './db/schema.ts';
import { registerActivities } from './features/activities.ts';
import { registerEvents } from './features/events.ts';
import { registerImports } from './features/importer.ts';
import { registerIntegrations } from './features/integrations.ts';
import { registerInventory } from './features/inventory.ts';
import { registerMailings } from './mail/mailing.ts';
import { closeMail, registerMail } from './mail/send.ts';
import { streams } from './routes/stream.ts';

let registered = false;
export async function start(o: { listen?: boolean; scheduler?: boolean } = {}): Promise<FastifyInstance> {
  ensureDirs();
  db.open(config.dbFile);
  migrate();
  if (!registered) {
    registered = true;
    for (const r of [registerInventory, registerActivities, registerEvents, registerBlueprints, registerAssignment, registerScoring, registerWorkflows, registerApprovals, registerCadences, registerMail, registerMailings, registerImports, registerIntegrations]) r();
  }
  // Work that was in progress when the server last stopped starts again.
  db.run("UPDATE jobs SET status = 'pending' WHERE status = 'running'");
  db.run("UPDATE imports SET status = 'failed', errors = '[{\"row\":0,\"message\":\"The server was restarted during this import. Undo it and import the file again.\"}]' WHERE status = 'running'");
  const app = await buildApp();
  startJobs();
  if (o.scheduler !== false) startScheduler();
  if (o.listen !== false) await app.listen({ port: config.port, host: config.host });
  return app;
}
export async function stop(app: FastifyInstance): Promise<void> {
  stopScheduler();
  for (const s of [...streams]) s();
  await app.close();
  await stopJobs();
  closeMail();
  await db.close();
}
