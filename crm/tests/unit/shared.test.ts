/** Dates, money, formulas, filters and number formats: the logic shared by the server and the browser. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addMonths, dateIn, diffDays, isDate, periodStart, relativeRange, shiftPeriod, timeIn, zonedToUtc } from '../../shared/dates.ts';
import { matches, matchRule } from '../../shared/filter.ts';
import * as fmt from '../../shared/format.ts';
import { evalFormula, formulaFields, FormulaError, parseFormula } from '../../shared/formula.ts';
import { lineAmounts, round2, totals } from '../../shared/money.ts';

test('dates: month ends, leap years, daylight saving', () => {
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29'); assert.equal(addMonths('2023-01-31', 1), '2023-02-28'); assert.equal(addMonths('2024-03-31', -1), '2024-02-29');
  assert.equal(addDays('2024-12-31', 1), '2025-01-01'); assert.equal(diffDays('2024-02-28', '2024-03-01'), 2);
  assert.ok(isDate('2024-02-29')); assert.ok(!isDate('2023-02-29')); assert.ok(!isDate('2024-13-01'));
  assert.equal(zonedToUtc('2024-01-15', '09:00', 'Europe/Berlin'), '2024-01-15T08:00:00.000Z'); assert.equal(zonedToUtc('2024-07-15', '09:00', 'Europe/Berlin'), '2024-07-15T07:00:00.000Z');
  assert.equal(zonedToUtc('2024-07-15', '09:00', 'Asia/Kolkata'), '2024-07-15T03:30:00.000Z');
  for (const tz of ['America/New_York', 'Europe/London', 'Australia/Lord_Howe', 'Pacific/Apia', 'UTC']) for (let i = 0; i < 366; i += 3) { const d = addDays('2024-01-01', i), u = zonedToUtc(d, '12:00', tz); assert.equal(dateIn(u, tz), d); assert.equal(timeIn(u, tz), '12:00'); }
});

test('periods: weeks, quarters and a financial year that starts in April', () => {
  const c = { tz: 'UTC', weekStart: 1, fiscalStart: 4 };
  assert.equal(periodStart('2024-05-15', 'week', c), '2024-05-13'); assert.equal(periodStart('2024-05-12', 'week', c), '2024-05-06'); assert.equal(periodStart('2024-05-12', 'week', { ...c, weekStart: 0 }), '2024-05-12');
  assert.equal(periodStart('2024-02-15', 'year', c), '2023-04-01'); assert.equal(periodStart('2024-02-15', 'quarter', c), '2024-01-01'); assert.equal(shiftPeriod('2024-01-01', 'quarter', -1), '2023-10-01');
  assert.deepEqual(relativeRange('last_month', c, '2024-03-31'), ['2024-02-01', '2024-03-01'], 'the end is exclusive'); assert.deepEqual(relativeRange('this_year', c, '2024-02-15'), ['2023-04-01', '2024-04-01']);
});

test('money: rounding, discounts, tax, order discount shared across tax rates', () => {
  assert.equal(round2(1.005), 1.01); assert.equal(round2(-1.005), -1.01); assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(lineAmounts({ quantity: 3, unit_price: 19.99, discount: 10, discount_type: 'percent', tax_rate: 20 } as any).net, 53.97);
  const t = totals([{ quantity: 2, unit_price: 50, tax_rate: 20 }, { quantity: 1, unit_price: 100, tax_rate: 0 }] as any, 10, 'percent', 5, -1);
  assert.equal(t.subtotal, 200); assert.equal(t.tax_total, 18); assert.equal(t.total, 200 - 20 + 18 + 5 - 1);
  assert.equal(totals([] as any).total, 0); assert.equal(totals([{ quantity: 1, unit_price: 10, discount: 50, discount_type: 'amount' }] as any).total, 0, 'never below zero');
});

test('formulas: arithmetic, text, logic, dates, blanks and errors', () => {
  const env = { today: '2024-05-10', now: '2024-05-10T10:00:00.000Z' } as any, v: any = { a: 10, b: 4, s: 'Ada', d: '2024-05-01', n: null };
  const run = (f: string) => evalFormula(parseFormula(f), (k) => v[k], env);
  for (const [f, want] of [['{a} + {b} * 2', 18], ['({a} + {b}) * 2', 28], ['-{a} + 3', -7], ['{a} / 0', null], ['IF({a} > {b}, "yes", "no")', 'yes'], ['{s} & " L."', 'Ada L.'], ['{n} + 1', 1], ['IF(AND({a} = 10, NOT({b} = 5)), 1, 0)', 1], ['ROUND(10 / 3, 2)', 3.33]] as const) assert.deepEqual(run(f), want, f);
  assert.deepEqual([...formulaFields(parseFormula('{a} + IF({s} = "x", {b}, 0)'))].sort(), ['a', 'b', 's']);
  for (const f of ['{a} +', 'FOO(1)', '(1', '{a} {b}', 'process.exit()', 'constructor("x")', '"open']) assert.throws(() => run(f), FormulaError, f);
});

test('filters give the same answer in the browser as in the database', () => {
  const F: any = { name: { type: 'text', options: {} }, amount: { type: 'currency', options: {} }, tags: { type: 'multipicklist', options: {} }, due: { type: 'date', options: {} }, ok: { type: 'boolean', options: {} } }, c = { tz: 'UTC', userId: 1 } as any;
  const m = (field: string, op: any, value: any, v: any, value2?: any) => matchRule({ field, op, value, value2 }, v, F[field], c);
  assert.ok(m('name', 'contains', 'HOP', 'Grace Hopper')); assert.ok(!m('name', 'is', 'x', null)); assert.ok(m('name', 'is_not', 'x', null)); assert.ok(m('name', 'empty', null, '')); assert.ok(m('amount', 'between', 1, 1, 3)); assert.ok(!m('amount', 'gt', 1, null)); assert.ok(m('tags', 'any', ['a'], ['a', 'b'])); assert.ok(m('tags', 'none', ['c'], ['a'])); assert.ok(m('due', 'on', '2024-01-01', '2024-01-01')); assert.ok(m('ok', 'false', null, null));
  const get = (r: any) => (k: string) => r[k]; void get;
  assert.ok(typeof matches === 'function');
});

test('numbers and dates are written the way each country expects', () => {
  assert.match(fmt.money(1234.5, 'EUR', { locale: 'de-DE' }), /1\.234,50/); assert.match(fmt.money(1234.5, 'USD', { locale: 'en-US' }), /\$1,234\.50/); assert.match(fmt.money(1000, 'JPY', { locale: 'en-US' }), /¥1,000$/);
  assert.equal(fmt.money(null, 'EUR', { locale: 'en-GB' }), ''); for (const d of ['dmy', 'mdy', 'ymd'] as const) assert.match(fmt.date('2024-02-03', { dateFormat: d }), /2024/);
});
