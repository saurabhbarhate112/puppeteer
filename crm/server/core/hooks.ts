/** Extension points of the record engine. Automation, inventory and activities plug in here. */
import type { Ctx } from './access.ts';

export interface SaveEvent {
  module: string;
  id: number;
  kind: 'create' | 'update';
  /** Record after the change. */ rec: any;
  /** Record before the change (updates only). */ old: any | null;
  changed: string[];
  bulk: boolean;
}
type Before = (ctx: Ctx, e: { module: string; kind: 'create' | 'update'; rec: any; old: any | null; changed: Set<string>; opts: any }) => void;
type After = (ctx: Ctx, e: SaveEvent) => void;
type Deleted = (ctx: Ctx, module: string, recs: any[]) => void;

export const hooks = {
  beforeSave: [] as Before[],
  /** Bookkeeping that always runs (stock, reminders, last activity). */
  afterSave: [] as After[],
  /** User-configured automation; skipped for silent writes. */
  automate: [] as After[],
  deleted: [] as Deleted[],
  restored: [] as Deleted[],
};
