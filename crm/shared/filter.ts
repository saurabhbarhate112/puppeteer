import type { FieldDef, FieldType, Filter, FilterOp, Rule } from './types.ts';
import { isGroup } from './types.ts';
import { dateRange, zonedToUtc, type DateCtx } from './dates.ts';

export type Kind = 'text' | 'number' | 'date' | 'datetime' | 'boolean' | 'choice' | 'multi' | 'ref' | 'user' | 'none';

export function kindOf(type: FieldType, result?: string): Kind {
  switch (type) {
    case 'number': case 'decimal': case 'currency': case 'percent': case 'rollup': return 'number';
    case 'date': return 'date';
    case 'datetime': return 'datetime';
    case 'boolean': return 'boolean';
    case 'picklist': return 'choice';
    case 'multipicklist': return 'multi';
    case 'lookup': return 'ref';
    case 'user': return 'user';
    case 'formula': return result === 'text' ? 'text' : result === 'date' ? 'date' : result === 'boolean' ? 'boolean' : 'number';
    case 'subform': case 'file': case 'related': return 'none';
    default: return 'text';
  }
}

const EMPTY: [FilterOp, string][] = [['empty', 'is empty'], ['not_empty', 'is not empty']];
const DATE_OPS: [FilterOp, string][] = [
  ['relative', 'is'], ['on', 'is on'], ['before', 'is before'], ['after', 'is after'], ['date_between', 'is between'],
  ['last_n', 'in the last … days'], ['next_n', 'in the next … days'], ['older_n', 'more than … days ago'], ['later_n', 'more than … days ahead'], ...EMPTY,
];
export const OPS: Record<Kind, [FilterOp, string][]> = {
  text: [['contains', 'contains'], ['not_contains', 'does not contain'], ['is', 'is'], ['is_not', 'is not'], ['starts', 'starts with'], ['ends', 'ends with'], ...EMPTY],
  number: [['eq', 'equals'], ['ne', 'does not equal'], ['gt', 'is more than'], ['gte', 'is at least'], ['lt', 'is less than'], ['lte', 'is at most'], ['between', 'is between'], ...EMPTY],
  date: DATE_OPS, datetime: DATE_OPS,
  boolean: [['true', 'is yes'], ['false', 'is no']],
  choice: [['any', 'is any of'], ['none', 'is none of'], ...EMPTY],
  multi: [['any', 'includes any of'], ['none', 'includes none of'], ...EMPTY],
  ref: [['any', 'is any of'], ['none', 'is none of'], ...EMPTY],
  user: [['any', 'is any of'], ['none', 'is none of'], ...EMPTY],
  none: EMPTY,
};
/** Operators that take no value. */
export const NO_VALUE = new Set<FilterOp>(['empty', 'not_empty', 'true', 'false']);

export const emptyFilter = (): Filter => ({ logic: 'and', rules: [] });
export function hasRules(f: Filter | null | undefined): boolean {
  return !!f && Array.isArray(f.rules) && f.rules.some((r) => (isGroup(r) ? hasRules(r) : !!r.field));
}
export function countRules(f: Filter | null | undefined): number {
  return f ? f.rules.reduce((n, r) => n + (isGroup(r) ? countRules(r) : 1), 0) : 0;
}

/** Local-date range → comparable bounds for a stored value. */
export function boundsFor(kind: Kind, range: [string | null, string | null], tz: string): [string | null, string | null] {
  if (kind === 'date') return range;
  return [range[0] && zonedToUtc(range[0], '00:00', tz), range[1] && zonedToUtc(range[1], '00:00', tz)];
}

export interface EvalCtx extends DateCtx { userId?: number }

const isEmpty = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
const list = (v: any): string[] => (Array.isArray(v) ? v : isEmpty(v) ? [] : [v]).map(String);

/** Evaluate a filter in JavaScript – used for automation conditions and live form rules. */
export function matches(
  filter: Filter | null | undefined,
  get: (path: string) => any,
  field: (path: string) => Pick<FieldDef, 'type' | 'options'> | undefined,
  ctx: EvalCtx,
): boolean {
  if (!hasRules(filter)) return true;
  const results = filter!.rules.filter((r) => isGroup(r) ? hasRules(r) : !!r.field).map((r) =>
    isGroup(r) ? matches(r, get, field, ctx) : matchRule(r, get(r.field), field(r.field), ctx));
  return filter!.logic === 'or' ? results.some(Boolean) : results.every(Boolean);
}

export function matchRule(r: Rule, v: any, f: Pick<FieldDef, 'type' | 'options'> | undefined, ctx: EvalCtx): boolean {
  if (!f && r.field !== 'tags') return false;
  const kind = f ? kindOf(f.type, f.options?.result) : 'multi';
  if (r.op === 'empty') return isEmpty(v);
  if (r.op === 'not_empty') return !isEmpty(v);
  switch (kind) {
    case 'text': {
      const a = String(v ?? '').toLowerCase();
      const b = String(r.value ?? '').toLowerCase();
      if (r.op === 'is') return a === b;
      if (r.op === 'is_not') return a !== b;
      if (r.op === 'contains') return a.includes(b);
      if (r.op === 'not_contains') return !a.includes(b);
      if (r.op === 'starts') return a.startsWith(b);
      if (r.op === 'ends') return a.endsWith(b);
      return false;
    }
    case 'number': {
      if (isEmpty(v)) return r.op === 'ne';
      const a = Number(v), b = Number(r.value);
      switch (r.op) {
        case 'eq': return a === b;
        case 'ne': return a !== b;
        case 'gt': return a > b;
        case 'gte': return a >= b;
        case 'lt': return a < b;
        case 'lte': return a <= b;
        case 'between': return a >= b && a <= Number(r.value2);
      }
      return false;
    }
    case 'date': case 'datetime': {
      if (isEmpty(v)) return false;
      const range = dateRange(r.op, r.value, r.value2, ctx);
      if (!range) return false;
      const [lo, hi] = boundsFor(kind, range, ctx.tz);
      return (!lo || v >= lo) && (!hi || v < hi);
    }
    case 'boolean': return r.op === 'true' ? !!v : !v;
    default: {
      const want = new Set(list(r.value).map((x) => (x === 'me' ? String(ctx.userId ?? '') : x)));
      const hit = list(v).some((x) => want.has(x));
      return r.op === 'none' ? !hit : hit;
    }
  }
}
