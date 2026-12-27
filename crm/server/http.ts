/** Small helpers shared by every route file. */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Ctx } from './core/access.ts';
import { bad, notFound } from './core/errors.ts';

export interface Req extends FastifyRequest { ctx: Ctx; sid?: string; keyId?: number; params: any; query: any; body: any }
export type Reply = FastifyReply;

const WORDS: Record<string, string> = { too_small: 'is too short or missing', too_big: 'is too long', invalid_type: 'is missing or not valid', invalid_format: 'is not valid', invalid_value: 'is not one of the choices', invalid_union: 'is not valid', unrecognized_keys: 'is not known' };
/** Messages written in this code, rather than the library's own technical ones. */
const ours = (i: { code: string; message: string }) => i.code === 'custom' || !/^(Invalid|Too (small|big)|Unrecognized)/.test(i.message);
export function parse<S extends z.ZodType>(s: S, v: unknown): z.output<S> {
  const r = s.safeParse(v ?? {});
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[i.path.join('.') || '_'] ??= ours(i) ? i.message : `This ${WORDS[i.code] ?? 'is not valid'}`;
  const i = r.error.issues[0], label = String(i.path.filter((p) => typeof p === 'string').at(-1) ?? 'The request').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  throw bad(ours(i) ? i.message : `${label[0].toUpperCase()}${label.slice(1)} ${WORDS[i.code] ?? 'is not valid'}`, fields);
}
export function num(v: unknown): number { const n = Number(v); if (!Number.isSafeInteger(n) || n < 1) throw notFound(); return n; }

/* Building blocks for request schemas. */
export const text = (max = 200) => z.string().trim().max(max);
export const name = z.string().trim().min(1).max(120);
export const id = z.number().int().positive();
export const maybeId = id.nullish().transform((v) => v ?? null);
export const email = z.string().trim().toLowerCase().max(254).regex(/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$|^[^\s@<>,;"]+@localhost$/);
export const person = z.object({ type: z.enum(['user', 'role', 'role_below', 'group', 'everyone', 'manager', 'owner']), id: id.optional() });
export const people = z.array(person).max(200);
export const json = z.any();
/** Filters are compiled (and checked field by field) by the query engine; here we only bound their size. */
export const filter = z.object({ logic: z.enum(['and', 'or']), rules: z.array(z.any()).max(100) }).refine((f) => JSON.stringify(f).length < 60000, 'That filter is too large');
export const maybeFilter = filter.nullish().transform((v) => (v?.rules.length ? v : null));
export { z };
