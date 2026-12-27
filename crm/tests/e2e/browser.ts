/**
 * A real browser on a real CRM with throw-away data. Every test file gets its own server, so files can run side by side.
 * Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium) and a built web app (npm run build:web).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, test } from 'node:test';
import { base, finish, PASSWORD } from '../helper.ts';

const root = path.resolve(import.meta.dirname, '../..');
if (!fs.existsSync(path.join(root, 'dist/web/index.html'))) throw new Error('Build the web app first: npm run build:web');
let chromium: any;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { throw new Error('These tests need Playwright: npm i -D playwright && npx playwright install chromium'); }

const browser = await chromium.launch(), contexts: any[] = [];
export const problems: string[] = [];
/** Answers with these codes are part of what is being tested. */
export const expected: RegExp[] = [];
const SHOTS = process.env.CRM_E2E_SHOTS;

export async function person(o: { email?: string; password?: string; signedIn?: boolean; ctx?: any } = {}): Promise<any> {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: 'Europe/Berlin', locale: 'en-GB', acceptDownloads: true, ...o.ctx });
  contexts.push(ctx);
  ctx.setDefaultTimeout(5000);
  if (o.signedIn !== false) { const r = await ctx.request.post(base + '/api/login', { headers: { 'x-crm': '1' }, data: { email: o.email ?? 'ada@example.com', password: o.password ?? PASSWORD } }); assert.ok(r.ok(), 'sign-in for the test failed'); }
  const watch = (p: any) => {
    const at = () => new URL(p.url()).pathname, add = (s: string) => { if (!expected.some((e) => e.test(s))) problems.push(`${at()}: ${s}`); };
    p.on('pageerror', (e: Error) => add(`error ${e.message.slice(0, 300)}`));
    p.on('console', (m: any) => { if (m.type() === 'error' && !/status of/.test(m.text())) add(`console ${m.text().slice(0, 300)}`); });
    p.on('response', (r: any) => { if (r.status() >= 400) add(`${r.status()} ${r.request().method()} ${r.url().replace(base, '')}`); });
  };
  ctx.on('page', watch);
  return new Proxy(await ctx.newPage(), { get: (p, k) => { if (k in tools) return (...a: any[]) => (tools as any)[k](p, ...a); const v = p[k]; return typeof v === 'function' ? v.bind(p) : v; } });
}
const top = (p: any) => p.locator('dialog[open]').last();
/** The front-most dialog when there is one, else the page. */
const scope = async (p: any) => ((await p.locator('dialog[open]').count()) ? top(p) : p);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const label = (l: string | RegExp) => (typeof l === 'string' ? new RegExp(`^${esc(l)}\\*?$`) : l);
const tools = {
  async visit(p: any, url: string) { await p.goto(base + url); await tools.settle(p); },
  async settle(p: any) { await p.waitForFunction(() => document.querySelector('#root')?.childElementCount && !document.querySelector('.skel, .boot-wait')); await p.waitForTimeout(80); },
  /** Click a button, link, menu entry or tab by the words on it. */
  async press(p: any, name: string | RegExp, o: { nth?: number; exact?: boolean; main?: boolean } = {}) {
    const s = o.main ? p.locator('main') : await scope(p), n = typeof name === 'string' ? (o.exact === false ? name : new RegExp(`^${esc(name)}$`)) : name;
    const l = p.getByRole('menuitem', { name: n }).or(s.getByRole('button', { name: n })).or(s.getByRole('tab', { name: n })).or(s.getByRole('radio', { name: n })).or(s.getByRole('link', { name: n }));
    await l.nth(o.nth ?? 0).click();
  },
  async fill(p: any, l: string | RegExp, value: string) { const s = await scope(p); await s.getByLabel(label(l)).first().fill(value); },
  /** An entry of an open menu; a hint may follow its name. */
  async entry(p: any, name: string) { await p.getByRole('menuitem', { name: new RegExp(`^${esc(name)}`) }).or(p.getByRole('menuitemcheckbox', { name: new RegExp(`^${esc(name)}`) })).or(p.getByRole('menuitemradio', { name: new RegExp(`^${esc(name)}`) })).first().click(); },
  async tick(p: any, l: string | RegExp, on = true) { const s = await scope(p); await s.getByLabel(l).first().setChecked(on); },
  /** Choose in a drop-down: the browser's own, or ours with search. */
  async choose(p: any, l: string | RegExp, value: string | string[]) {
    const s = await scope(p), el = s.getByLabel(label(l)).first();
    if ((await el.evaluate((e: Element) => e.tagName)) === 'SELECT') { await el.selectOption({ label: value }); return; }
    await el.click();
    for (const v of [value].flat()) {
      const box = p.getByRole('searchbox').last();
      if (await box.isVisible()) await box.fill(v);
      await p.getByRole('option', { name: v, exact: false }).first().click();
    }
    if (Array.isArray(value)) await p.keyboard.press('Escape');
  },
  /** The front-most dialog is gone: it saved. */
  async closed(p: any) { await p.waitForFunction(() => !document.querySelector('dialog[open]')); await tools.settle(p); },
  async save(p: any, name: string | RegExp = 'Save') { const n = await p.locator('dialog[open]').count(); await tools.press(p, name); await p.waitForFunction((k: number) => document.querySelectorAll('dialog[open]').length < k, n); await tools.settle(p); },
  async sees(p: any, text: string | RegExp) { await p.getByText(text).filter({ visible: true }).first().waitFor(); },
  async misses(p: any, text: string | RegExp) { await p.waitForFunction(() => true); assert.equal(await p.getByText(text).filter({ visible: true }).count(), 0, `“${text}” should not be on the page`); },
  async toast(p: any, text: string | RegExp) { await p.locator('.toasts').getByText(text).first().waitFor(); },
  /** A labelled value on a record page. */
  value: (p: any, l: string) => p.locator('.kv').filter({ has: p.locator('dt', { hasText: new RegExp(`^${esc(l)}$`) }) }).locator('dd').first().innerText().then((t: string) => t.trim()),
  async shot(p: any, name: string) { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); },
};
/** One step of a longer story: the steps after a failed one are skipped, because they build on it. */
let broken = false;
export const step = (name: string, fn: () => Promise<void>): void => void test(name, async (t) => { if (broken) return t.skip('an earlier step failed'); try { await fn(); } catch (e) { broken = true; await picture(name); throw e; } });
/** What a failing test saw. Set CRM_E2E_SHOTS to a folder to keep pictures. */
export async function picture(name: string): Promise<void> {
  if (!SHOTS) return;
  let i = 0;
  for (const c of contexts) for (const p of c.pages()) await p.screenshot({ path: path.join(SHOTS, `${name.replace(/\W+/g, '-').slice(0, 60)}-${i++}.png`) }).catch(() => undefined);
}
after(async () => { await browser.close(); await finish(); assert.deepEqual(problems, [], 'nothing went wrong behind the scenes'); });
