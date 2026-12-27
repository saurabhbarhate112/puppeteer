/**
 * Spreadsheet-style formulas for calculated fields and templates.
 * Hand-written tokenizer + recursive-descent parser: no eval, no access to anything but the values passed in.
 */
import { addDays, addMonths, diffDays, isDate } from './dates.ts';

type Node =
  | { t: 'num'; v: number } | { t: 'str'; v: string } | { t: 'field'; v: string } | { t: 'bool'; v: boolean }
  | { t: 'un'; op: string; a: Node } | { t: 'bin'; op: string; a: Node; b: Node } | { t: 'call'; fn: string; args: Node[] };

export class FormulaError extends Error {}

type Tok = { t: 'num' | 'str' | 'field' | 'id' | 'op' | 'end'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^\d*\.?\d+|^\d+\.?/.exec(src.slice(i));
      if (!m) throw new FormulaError(`Unexpected “${c}”`);
      out.push({ t: 'num', v: m[0] }); i += m[0].length; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\' && j + 1 < src.length) j++; s += src[j++]; }
      if (j >= src.length) throw new FormulaError('Missing closing quote');
      out.push({ t: 'str', v: s }); i = j + 1; continue;
    }
    if (c === '{') {
      const j = src.indexOf('}', i);
      if (j < 0) throw new FormulaError('Missing closing }');
      out.push({ t: 'field', v: src.slice(i + 1, j).trim() }); i = j + 1; continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
    const op = /^(<=|>=|<>|!=|==|&&|\|\||[-+*/%^&=<>(),!])/.exec(src.slice(i));
    if (!op) throw new FormulaError(`Unexpected “${c}”`);
    out.push({ t: 'op', v: op[0] }); i += op[0].length;
  }
  out.push({ t: 'end', v: '' });
  return out;
}

const PREC: Record<string, number> = { '||': 1, '&&': 2, '=': 3, '==': 3, '!=': 3, '<>': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '&': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '^': 8 };

export function parseFormula(src: string): Node {
  if (src.length > 5000) throw new FormulaError('Formula is too long');
  const toks = tokenize(src);
  let p = 0, depth = 0;
  const peek = () => toks[p];
  const expect = (v: string) => { if (peek().v !== v || peek().t !== 'op') throw new FormulaError(`Expected “${v}”`); p++; };
  function expr(min = 0): Node {
    if (++depth > 100) throw new FormulaError('Formula is nested too deeply');
    let a = unary();
    while (peek().t === 'op' && PREC[peek().v] > min) {
      const op = toks[p++].v;
      const b = expr(op === '^' ? PREC[op] - 1 : PREC[op]);
      a = { t: 'bin', op, a, b };
    }
    depth--;
    return a;
  }
  function unary(): Node {
    const k = peek();
    if (k.t === 'op' && (k.v === '-' || k.v === '+' || k.v === '!')) { p++; return { t: 'un', op: k.v, a: unary() }; }
    return primary();
  }
  function primary(): Node {
    const k = toks[p++];
    if (k.t === 'num') return { t: 'num', v: Number(k.v) };
    if (k.t === 'str') return { t: 'str', v: k.v };
    if (k.t === 'field') return { t: 'field', v: k.v };
    if (k.t === 'op' && k.v === '(') { const e = expr(); expect(')'); return e; }
    if (k.t === 'id') {
      const name = k.v.toUpperCase();
      if (name === 'TRUE' || name === 'FALSE') return { t: 'bool', v: name === 'TRUE' };
      if (peek().v !== '(') throw new FormulaError(`Put field names in braces, like {${k.v}}`);
      p++;
      const args: Node[] = [];
      if (!(peek().t === 'op' && peek().v === ')')) {
        do args.push(expr()); while (peek().t === 'op' && peek().v === ',' && ++p);
      }
      expect(')');
      if (!FUNCTIONS[name]) throw new FormulaError(`Unknown function ${name}`);
      return { t: 'call', fn: name, args };
    }
    throw new FormulaError(k.t === 'end' ? 'Formula is incomplete' : `Unexpected “${k.v}”`);
  }
  const ast = expr();
  if (peek().t !== 'end') throw new FormulaError(`Unexpected “${peek().v}”`);
  return ast;
}

const num = (v: any) => { const n = typeof v === 'boolean' ? Number(v) : Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const str = (v: any) => (v === null || v === undefined ? '' : String(v));
const blank = (v: any) => v === null || v === undefined || v === '';
const nums = (a: any[]) => a.flat().filter((x) => !blank(x)).map(num);
const round = (n: number, d: number) => { const k = 10 ** d; return Math.round((n + Math.sign(n) * Number.EPSILON) * k) / k; };

interface Env { today: string; now: string }
export const FUNCTIONS: Record<string, { help: string; fn: (a: any[], env: Env) => any }> = {
  IF: { help: 'IF(condition, value if yes, value if no)', fn: () => null },
  AND: { help: 'AND(a, b, …)', fn: (a) => a.every(Boolean) },
  OR: { help: 'OR(a, b, …)', fn: (a) => a.some(Boolean) },
  NOT: { help: 'NOT(a)', fn: (a) => !a[0] },
  SUM: { help: 'SUM(a, b, …)', fn: (a) => nums(a).reduce((x, y) => x + y, 0) },
  AVG: { help: 'AVG(a, b, …)', fn: (a) => { const n = nums(a); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null; } },
  MIN: { help: 'MIN(a, b, …)', fn: (a) => { const n = nums(a); return n.length ? Math.min(...n) : null; } },
  MAX: { help: 'MAX(a, b, …)', fn: (a) => { const n = nums(a); return n.length ? Math.max(...n) : null; } },
  ROUND: { help: 'ROUND(number, decimals)', fn: (a) => round(num(a[0]), num(a[1])) },
  FLOOR: { help: 'FLOOR(number)', fn: (a) => Math.floor(num(a[0])) },
  CEIL: { help: 'CEIL(number)', fn: (a) => Math.ceil(num(a[0])) },
  ABS: { help: 'ABS(number)', fn: (a) => Math.abs(num(a[0])) },
  CONCAT: { help: 'CONCAT(text, text, …)', fn: (a) => a.map(str).join('') },
  UPPER: { help: 'UPPER(text)', fn: (a) => str(a[0]).toUpperCase() },
  LOWER: { help: 'LOWER(text)', fn: (a) => str(a[0]).toLowerCase() },
  TRIM: { help: 'TRIM(text)', fn: (a) => str(a[0]).trim() },
  LEN: { help: 'LEN(text)', fn: (a) => str(a[0]).length },
  LEFT: { help: 'LEFT(text, count)', fn: (a) => str(a[0]).slice(0, Math.max(0, num(a[1]))) },
  RIGHT: { help: 'RIGHT(text, count)', fn: (a) => (num(a[1]) > 0 ? str(a[0]).slice(-num(a[1])) : '') },
  CONTAINS: { help: 'CONTAINS(text, search)', fn: (a) => str(a[0]).toLowerCase().includes(str(a[1]).toLowerCase()) },
  REPLACE: { help: 'REPLACE(text, find, replacement)', fn: (a) => (str(a[1]) ? str(a[0]).split(str(a[1])).join(str(a[2])) : str(a[0])) },
  ISBLANK: { help: 'ISBLANK(value)', fn: (a) => blank(a[0]) },
  COALESCE: { help: 'COALESCE(a, b, …) – first non-empty value', fn: (a) => a.find((x) => !blank(x)) ?? null },
  TODAY: { help: 'TODAY()', fn: (_a, e) => e.today },
  NOW: { help: 'NOW()', fn: (_a, e) => e.now },
  DAYS_BETWEEN: { help: 'DAYS_BETWEEN(start date, end date)', fn: (a) => (blank(a[0]) || blank(a[1]) ? null : diffDays(str(a[0]), str(a[1]))) },
  ADD_DAYS: { help: 'ADD_DAYS(date, days)', fn: (a) => (isDate(str(a[0]).slice(0, 10)) ? addDays(str(a[0]).slice(0, 10), num(a[1])) : null) },
  ADD_MONTHS: { help: 'ADD_MONTHS(date, months)', fn: (a) => (isDate(str(a[0]).slice(0, 10)) ? addMonths(str(a[0]).slice(0, 10), num(a[1])) : null) },
  YEAR: { help: 'YEAR(date)', fn: (a) => (blank(a[0]) ? null : num(str(a[0]).slice(0, 4))) },
  MONTH: { help: 'MONTH(date)', fn: (a) => (blank(a[0]) ? null : num(str(a[0]).slice(5, 7))) },
  DAY: { help: 'DAY(date)', fn: (a) => (blank(a[0]) ? null : num(str(a[0]).slice(8, 10))) },
};

export function evalFormula(ast: Node, get: (field: string) => any, env: Env): any {
  const ev = (n: Node): any => {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'field': return get(n.v);
      case 'un': { const a = ev(n.a); return n.op === '!' ? !a : n.op === '-' ? -num(a) : num(a); }
      case 'call':
        if (n.fn === 'IF') return ev(n.args[0]) ? (n.args[1] ? ev(n.args[1]) : null) : (n.args[2] ? ev(n.args[2]) : null);
        return FUNCTIONS[n.fn].fn(n.args.map(ev), env);
      case 'bin': {
        if (n.op === '&&') return !!ev(n.a) && !!ev(n.b);
        if (n.op === '||') return !!ev(n.a) || !!ev(n.b);
        const a = ev(n.a), b = ev(n.b);
        switch (n.op) {
          case '+': return typeof a === 'string' && typeof b === 'string' && Number.isNaN(Number(a)) ? a + b : num(a) + num(b);
          case '-': return isDate(a) && isDate(b) ? diffDays(b, a) : num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': return num(b) === 0 ? null : num(a) / num(b);
          case '%': return num(b) === 0 ? null : num(a) % num(b);
          case '^': return num(num(a) ** num(b));
          case '&': return str(a) + str(b);
        }
        const both = typeof a === 'number' || typeof b === 'number';
        const x = both ? num(a) : str(a), y = both ? num(b) : str(b);
        switch (n.op) {
          case '=': case '==': return x === y;
          case '!=': case '<>': return x !== y;
          case '<': return x < y;
          case '>': return x > y;
          case '<=': return x <= y;
          case '>=': return x >= y;
        }
      }
    }
    return null;
  };
  return ev(ast);
}

/** Field names referenced by a formula. */
export function formulaFields(ast: Node, out = new Set<string>()): Set<string> {
  if (ast.t === 'field') out.add(ast.v);
  else if (ast.t === 'un') formulaFields(ast.a, out);
  else if (ast.t === 'bin') { formulaFields(ast.a, out); formulaFields(ast.b, out); }
  else if (ast.t === 'call') ast.args.forEach((a) => formulaFields(a, out));
  return out;
}
export const isVolatile = (src: string) => /\b(TODAY|NOW)\s*\(/i.test(src);
