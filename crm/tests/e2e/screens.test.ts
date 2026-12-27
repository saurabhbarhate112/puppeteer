/** Opens every screen, on a desk and on a phone, light and dark: nothing may fail, overflow, or be nameless for a screen reader. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECTIONS } from '../../web/src/settings/sections.ts';
import { setup } from '../helper.ts';
import { person } from './browser.ts';

const admin = await setup({ sample: true });
const boot = await admin.get('/boot'), modules: string[] = boot.modules.map((m: any) => m.key);
const pages = ['/home', '/calendar', '/mail', '/mailings', '/reports', '/dashboards', '/forecast', '/approvals', '/documents', '/help', ...SECTIONS.map((s) => `/settings/${s.key}`), ...modules.map((m) => `/settings/modules/${m}`)];
for (const m of modules) {
  pages.push(`/m/${m}`);
  const r = (await admin.list(m, [], { pageSize: 1 }))[0];
  if (r) pages.push(`/m/${m}/${r.id}`);
}
pages.push('/m/leads/import', '/m/contacts/duplicates');
/** Controls without a name, pictures without text, two things with one id, and content wider than the window. */
const inspect = () => {
  const out: string[] = [], seen = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }, brief = (e: Element) => e.outerHTML.slice(0, 140);
  for (const e of document.querySelectorAll('button, a[href], [role=button], [role=combobox], [role=menuitem]')) if (seen(e) && !(e.textContent?.trim() || e.getAttribute('aria-label') || e.getAttribute('title') || e.getAttribute('aria-labelledby') || e.querySelector('img[alt]:not([alt=""])'))) out.push('no name: ' + brief(e));
  for (const e of document.querySelectorAll('input:not([type=hidden]), select, textarea, [role=combobox], [contenteditable=true]')) if (seen(e) && !((e as HTMLInputElement).labels?.length || e.getAttribute('aria-label') || e.getAttribute('title') || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby')!)))) out.push('no label: ' + brief(e));
  for (const e of document.querySelectorAll('img:not([alt])')) out.push('no alt: ' + brief(e));
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id), twice = ids.filter((x, i) => ids.indexOf(x) !== i); if (twice.length) out.push('same id twice: ' + twice[0]);
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`wider than the window by ${document.documentElement.scrollWidth - innerWidth}px`);
  if (!document.querySelector('h1')) out.push('no heading');
  return out;
};
async function sweep(o: any): Promise<string[]> {
  const queue = [...pages], bad: string[] = [];
  await Promise.all(Array.from({ length: 3 }, async () => {
    const p = await person({ ctx: o });
    for (;;) {
      const url = queue.shift(); if (!url) return;
      await p.visit(url);
      for (const x of await p.evaluate(inspect)) bad.push(`${url}: ${x}`);
      if (await p.getByText(/nothing at this address|Something went wrong/i).count()) bad.push(`${url}: broken page`);
    }
  }));
  return bad;
}
test('every screen on a desk', async () => { assert.deepEqual(await sweep({}), []); });
test('every screen on a phone, dark', async () => { assert.deepEqual(await sweep({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' }), []); });
test('every “new” form opens with named fields', async () => {
  const queue = [...modules], bad: string[] = [];
  await Promise.all(Array.from({ length: 3 }, async () => { const p = await person(); for (;;) {
    const m = queue.shift(); if (!m) return;
    await p.visit(`/m/${m}`);
    await p.getByRole('button', { name: /^New / }).last().click(); await p.locator('dialog[open] .dlg-foot').waitFor();
    for (const x of await p.evaluate(inspect)) bad.push(`new ${m}: ${x}`);
    await p.keyboard.press('Escape'); if (await p.getByRole('button', { name: 'Leave' }).count()) await p.press('Leave');
  } }));
  assert.deepEqual(bad, []);
});
test('keyboard only: menus and drop-downs take the focus and give it back', async () => {
  const p = await person(), focused = () => p.evaluate(() => document.activeElement?.getAttribute('role') ?? document.activeElement?.tagName);
  await p.visit('/m/deals');
  const more = p.locator('main').getByRole('button', { name: /^More/ }).first(); await more.focus(); await p.keyboard.press('Enter');
  assert.match(String(await focused()), /^menuitem/); await p.keyboard.press('ArrowDown'); assert.match(String(await focused()), /^menuitem/);
  await p.keyboard.press('Escape'); assert.equal(await p.locator('[role=menu]').count(), 0);
  await p.press('New deal'); await p.settle();
  await p.locator('dialog[open]').getByRole('combobox', { name: /Company/ }).click(); assert.equal(await focused(), 'searchbox');
  await p.keyboard.press('Escape'); assert.equal(await p.locator('dialog[open]').count(), 1, 'Escape closes the list, not the form');
});
