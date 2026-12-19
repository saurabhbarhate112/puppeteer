#!/usr/bin/env node
/* ¡Practica! worksheet builder
   node build.mjs                 → everything
   node build.mjs A1              → one level
   node build.mjs A1-M01          → one module
   flags: --no-pdf  --books (also merge level books)  --shots (PNG previews of first pages) */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ENGINE, esc, inline, plain, emojify, noEmoji, shuffle } from './lib/util.mjs';
import { iconSvg, unmappedEmoji, missingIcons } from './lib/icons.mjs';
import { renderSheet, KINDS } from './lib/render.mjs';
import { extrasForLevel } from './lib/extras.mjs';
import { factsEn, factsEs } from '../content/facts.mjs';

const ROOT = path.resolve(ENGINE, '..');
const CONTENT = path.join(ROOT, 'content');
const DIST = path.join(ROOT, 'dist');
const WEB = path.join(DIST, 'web');
const args = process.argv.slice(2);
const only = args.find(a => !a.startsWith('--'));
const NOPDF = args.includes('--no-pdf');

const LEVELS = (await import(pathToFileURL(path.join(CONTENT, 'levels.mjs')))).default;

/* ---------- load content ---------- */
const plan = [];  // ordered list of units: {lvl, mod, sheets:[...]}
for (const L of LEVELS) {
  const tests = fs.existsSync(path.join(CONTENT, L.id, 'tests.mjs')) ? (await import(pathToFileURL(path.join(CONTENT, L.id, 'tests.mjs')))).default : null;
  if (tests?.entry) plan.push({ L, mod: { id: 'T0', title: 'Prueba de nivel', en: 'Entry check', vocab: [], cando: [], sheets: [tests.entry] }, test: true });
  for (const [mi, mid] of L.modules.entries()) {
    const f = path.join(CONTENT, L.id, mid + '.mjs');
    if (!fs.existsSync(f)) continue;
    const mod = (await import(pathToFileURL(f) + '?v=' + Date.now())).default;
    mod.id = mid; mod.n = mi + 1;
    plan.push({ L, mod });
    if (tests?.check && L.checkAfter === mid) plan.push({ L, mod: { id: 'T1', title: 'Control', en: 'Checkpoint', vocab: [], cando: [], sheets: [tests.check] }, test: true });
  }
  if (tests?.examA) plan.push({ L, mod: { id: 'T2', title: 'Examen final', en: 'Level exam', vocab: [], cando: [], sheets: [tests.examA, tests.examB].filter(Boolean) }, test: true });
}

/* ---------- spaced-recall pools ---------- */
const seq = [];
for (const u of plan) {
  if (u.test) continue;
  u.mod.sheets.forEach((s, i) => {
    const pool = [];
    (s.exit?.items || []).forEach(x => pool.push(x));
    (s.pool || []).forEach(x => pool.push(x));
    if (s.kind === 'palabras') shuffle(u.mod.vocab, u.mod.id).slice(0, 8).forEach(v => pool.push(`${v[2] || ''} *${v[1]}* → [${v[0]}]`));
    seq.push({ sid: `${u.L.id}-${u.mod.id}-W${String(i + 1).padStart(2, '0')}`, lvl: u.L.id, mn: u.mod.n, wn: i + 1, pool, ptr: 0, sheet: s });
  });
}
const seqIdx = new Map(seq.map((s, i) => [s.sid, i]));
function recallFor(sid, lvl) {
  const n = seqIdx.get(sid);
  if (n == null || n === 0) return null;
  const out = [];
  const take = (j) => {
    const src = seq[j]; if (!src || !src.pool.length) return false;
    const item = src.pool[src.ptr % src.pool.length]; src.ptr++;
    if (out.some(o => o.p === item)) return false;
    out.push({ p: item, src: (src.lvl !== lvl ? src.lvl + '·' : '') + `M${src.mn}·H${src.wn}` });
    return true;
  };
  for (const d of [1, 2, 3, 7, 15, 30]) if (n - d >= 0) take(n - d);
  for (let d = 4; out.length < 6 && d <= n; d++) take(n - d);
  return out.slice(0, 6);
}

/* ---------- html pieces ---------- */
const dotsHtml = (k, N) => `<div class="prog">${Array.from({ length: N }, (_, i) => `<i class="${i < k ? 'done' : i === k ? 'cur' : ''}"></i>`).join('')}<em>${k + 1} / ${N}</em></div>`;
const logo = '<span class="logo"><i>¡</i>Practica<i>!</i></span>';
function headers(L, mod, sh, k, N, sid) {
  const kind = KINDS[sh.kind] || ['Hoja', 'Sheet', '📄'];
  const showEn = L.showEn;
  const modPill = mod.n ? `Módulo ${mod.n} · ${inline(mod.title)}` : inline(mod.title);
  const h1 = `<div class="h1"><div class="h1-top">${logo}<span class="sep"></span><span class="tag lv">${L.id} · ${esc(L.name)}</span><span class="tag">${modPill}</span><span class="sep"></span><span class="tag">${kind[2]} ${kind[0]}${showEn ? ` <span class="en">· ${kind[1]}</span>` : ''}</span>${dotsHtml(k, N)}</div>
    <div class="h1-title"><h1>${inline(noEmoji(sh.title))}</h1>${sh.te && showEn ? `<span class="sub">${inline(sh.te)}</span>` : ''}</div>
    <div class="h1-info"><div class="goal"><span class="gl">🎯 ${showEn ? 'Goal' : 'Meta'}</span><span>${inline(sh.goal || '')}</span></div><div class="chip-box">${iconSvg('clock')} ${sh.time || 20} min</div><div class="namebox"><div>${showEn ? 'Name' : 'Nombre'} <span></span></div><div>${showEn ? 'Date' : 'Fecha'} <span></span></div></div></div></div>`;
  const h2 = `<div class="h2">${logo}<span class="tag lv">${L.id}</span><span>${modPill}</span><span>·</span><span class="ttl">${inline(noEmoji(sh.title))}</span><span style="margin-left:auto">${kind[0]} · ${showEn ? 'Sheet' : 'Hoja'} ${k + 1} / ${N}</span></div>`;
  const ft = `<div class="foot"><span>¡Practica! Español · ${showEn ? 'Spanish through practice' : 'español practicando'}</span><span class="fid">${sid}</span><span class="pn"></span></div>`;
  return { h1, h2, ft };
}
function sheetSection(L, sid, hdr, bodyHtml, opts = {}) {
  return `<section class="sheet lv-${L.id}${opts.cls ? ' ' + opts.cls : ''}" data-id="${sid}" data-maxpages="${opts.maxpages || 2}" data-en="${L.showEn ? 1 : 0}"${opts.notes === false ? ' data-notes="0"' : ''}><div class="tpl"><div class="tpl-h1">${hdr.h1}</div><div class="tpl-h2">${hdr.h2}</div><div class="tpl-ft">${hdr.ft}</div></div><div class="flow">${bodyHtml}</div></section>`;
}
function keyBlocks(keys) {
  return keys.map(k => `<div class="keyblk"><h4><span class="num">${esc(k.num)}</span>${k.title}</h4><div class="ka">${k.html}</div></div>`).join('');
}
const page = (title, body, { web = false, sid = '', nav = '', keyPanel = '', lvl = 'A1' } = {}) => `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="stylesheet" href="../assets/style.css"></head>
<body class="${web ? 'web' : 'print'} lv-${lvl}" data-sid="${sid}">
${web ? `<div class="tb noprint"><button id="bt-check">${iconSvg('check')} <span>Comprobar</span></button><button id="bt-key" class="alt">${iconSvg('key')} Soluciones</button><button id="bt-dys" class="alt" title="Dyslexia-friendly font">Aa</button><button id="bt-print" class="alt" title="Print">${iconSvg('printer')}</button><button id="bt-reset" class="alt" title="Clear answers">${iconSvg('rotate')}</button></div>${nav}` : ''}
${body}
${keyPanel}
<script>window.__facts=${JSON.stringify((['A1', 'A2'].includes(lvl) ? factsEn : factsEs).map(f => inline(noEmoji(f))))};window.__factT=${JSON.stringify(['A1', 'A2'].includes(lvl) ? 'Did you know?' : '¿Sabías que…?')};window.__ic=${JSON.stringify({ bulb: iconSvg('bulb'), notes: iconSvg('notes') })}</script>
<script src="../assets/layout.js"></script></body></html>`;

/* ---------- build ---------- */
fs.mkdirSync(path.join(WEB, 'assets'), { recursive: true });
fs.mkdirSync(path.join(WEB, '_print'), { recursive: true });
fs.cpSync(path.join(ENGINE, 'assets'), path.join(WEB, 'assets'), { recursive: true });

const jobs = []; // print html files to render
const index = []; // for web index
for (const L of LEVELS) fs.mkdirSync(path.join(WEB, L.id), { recursive: true });

const allSids = [];
for (const u of plan) u.mod.sheets.forEach((s, i) => allSids.push(`${u.L.id}-${u.mod.id}-W${String(i + 1).padStart(2, '0')}`));

const seenVocab = [];
for (const u of plan) {
  const { L, mod } = u;
  const mid = `${L.id}-${mod.id}`;
  const prevVocab = seenVocab.slice(-160);
  if (!u.test) seenVocab.push(...(mod.vocab || []).filter(v => v[1]));
  if (only && !mid.startsWith(only) && only !== L.id) continue;
  const N = mod.sheets.length;
  const printSecs = [], keySecs = [], bookKey = [];
  mod.sheets.forEach((sh, k) => {
    const sid = `${mid}-W${String(k + 1).padStart(2, '0')}`;
    const ctx = { lvl: L.id, showEn: L.showEn, showPron: L.showPron, sid, vocab: mod.vocab || [], prevVocab, mod, L };
    const sheet = { ...sh, recall: sh.recall === false || u.test ? null : (sh.recall || recallFor(sid, L.id)) };
    let { html, keys } = renderSheet(sheet, ctx);
    const hdr = headers(L, mod, sh, k, N, sid);
    html = emojify(html);
    const H = { h1: emojify(hdr.h1), h2: emojify(hdr.h2), ft: hdr.ft };
    const sec = sheetSection(L, sid, H, html, { maxpages: sh.maxpages || 2, notes: sh.notes });
    printSecs.push(sec);
    const kb = emojify(keyBlocks(keys));
    const kh = { h1: `<div class="h2">${logo}<span class="tag lv">${L.id}</span><span class="ttl">🔑 Soluciones · ${inline(noEmoji(sh.title))}</span><span style="margin-left:auto">${sid}</span></div>`, h2: '', ft: H.ft };
    keySecs.push(sheetSection(L, sid + '-KEY', kh, `<div class="blk s-chk plain">${kb}</div>`, { maxpages: 1, notes: false, cls: 'keysheet' }));
    bookKey.push(`<div class="blk plain keysec"><h3>${sid.replace(/^.*-W/, 'Hoja ')} · ${inline(noEmoji(sh.title))}</h3>${kb}</div>`);
    // interactive web page
    const i = allSids.indexOf(sid);
    const prev = allSids[i - 1], next = allSids[i + 1];
    const nav = `<div class="nav noprint"><a href="${prev ? `../${prev.slice(0, 2)}/${prev}.html` : '../index.html'}">← ${prev || 'Índice'}</a><a href="../index.html">☰ Índice</a><a href="${next ? `../${next.slice(0, 2)}/${next}.html` : '../index.html'}">${next || 'Índice'} →</a></div>`;
    const keyPanel = `<div class="keypanel noprint"><div class="in"><div class="key-head"><h2>🔑 Soluciones</h2><button id="bt-close" style="margin-left:auto">Close</button></div>${kb}</div></div>`;
    fs.writeFileSync(path.join(WEB, L.id, sid + '.html'), page(`${sid} · ${plain(sh.title)}`, sec, { web: true, sid, nav, keyPanel, lvl: L.id }).replaceAll('{A}', '../assets/'));
    index.push({ L, mod, sh, sid, k });
  });
  const bookKeyHdr = { h1: `<div class="h2">${logo}<span class="tag lv">${L.id}</span><span class="ttl">🔑 Soluciones · ${mod.n ? 'Módulo ' + mod.n + ' · ' : ''}${inline(mod.title)}</span></div>`, h2: `<div class="h2">${logo}<span class="ttl">🔑 Soluciones · ${inline(mod.title)}</span></div>`, ft: `<div class="foot"><span>¡Practica! Español</span><span class="fid">${mid}</span><span class="pn"></span></div>` };
  const bookKeySec = sheetSection(L, mid + '-KEYS', bookKeyHdr, emojify(bookKey.join('')), { maxpages: 4, notes: false, cls: 'keysheet' });
  const file = path.join(WEB, '_print', mid + '.html');
  fs.writeFileSync(file, page(mid, printSecs.join('\n') + keySecs.join('\n') + bookKeySec, { lvl: L.id }).replaceAll('{A}', '../assets/'));
  jobs.push({ L, mod, mid, file, sids: mod.sheets.map((_, k) => `${mid}-W${String(k + 1).padStart(2, '0')}`) });
}

/* extras (covers, flashcards, trackers, certificates) */
const extraJobs = [];
for (const L of LEVELS) {
  if (only && !only.startsWith(L.id)) continue;
  if (only && only.length > 2) continue;
  const units = plan.filter(u => u.L === L);
  for (const ex of extrasForLevel(L, units, { headers, sheetSection, page, logo })) {
    const f = path.join(WEB, '_print', ex.id + '.html');
    fs.writeFileSync(f, emojify(ex.html).replaceAll('{A}', '../assets/'));
    extraJobs.push({ L, id: ex.id, file: f, kind: ex.kind });
  }
}

if (unmappedEmoji.size) console.warn('  ! emoji without icon (dropped): ' + [...unmappedEmoji].join(' '));
if (missingIcons.size) console.warn('  ! missing icon files: ' + [...missingIcons].join(' '));

/* web index */
{
  const byL = LEVELS.map(L => {
    const rows = index.filter(x => x.L === L);
    if (!rows.length) return '';
    const mods = [...new Set(rows.map(r => r.mod))];
    return `<section class="lv-${L.id}" style="margin:0 0 24px"><h2 style="font:400 26px var(--ff-h);color:var(--lv-d)">${L.id} · ${esc(L.name)} <span class="en" style="font-size:15px">${esc(L.en)}</span></h2>${mods.map(m => `<div style="background:#fff;border:1px solid var(--line);border-radius:6px;padding:10px 16px;margin:8px 0"><div style="font:600 14px var(--ff-b)">${m.n ? 'Módulo ' + m.n + ' · ' : ''}${inline(m.title)} <span class="en">${esc(m.en || '')}</span></div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${rows.filter(r => r.mod === m).map(r => `<a href="${L.id}/${r.sid}.html" style="text-decoration:none;color:var(--ink);background:var(--lv-t);border-radius:4px;padding:4px 10px;font-size:12px;display:inline-flex;gap:5px;align-items:center">${(KINDS[r.sh.kind] || ['', '', '📄'])[2]} ${r.k + 1}. ${inline(noEmoji(r.sh.title))}</a>`).join('')}</div></div>`).join('')}</section>`;
  }).join('');
  fs.writeFileSync(path.join(WEB, 'index.html'), emojify(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>¡Practica! Español · Índice</title><link rel="stylesheet" href="assets/style.css"></head><body style="padding:30px;max-width:980px;margin:0 auto"><h1 style="font:400 40px var(--ff-h);margin:0">${logo.replace('logo', 'logo" style="font-size:40px')} Español</h1><p class="muted">Interactive worksheets: type your answers, press the speaker icon to listen, and press Comprobar to check. Every sheet prints on A4.</p>${byL}</body></html>`).replaceAll('{A}', 'assets/'));
}

console.log(`HTML: ${jobs.length} modules, ${index.length} sheets, ${extraJobs.length} extras`);
if (NOPDF) process.exit(0);

/* ---------- PDF ---------- */
const { createRequire } = await import('node:module');
const { chromium } = createRequire(import.meta.url)('playwright');
const { PDFDocument } = await import('pdf-lib');
const browser = await chromium.launch();
const ctxB = await browser.newContext();
const PDF = path.join(DIST, 'pdf');
const problems = [];
async function renderFile(file) {
  const pg = await ctxB.newPage();
  await pg.goto(pathToFileURL(file).href, { waitUntil: 'load' });
  await pg.waitForFunction(() => window.__layoutDone === true, null, { timeout: 60000 });
  const rep = await pg.evaluate(() => window.__layout);
  const buf = await pg.pdf({ preferCSSPageSize: true, printBackground: true });
  if (args.some(a => a.startsWith('--shots'))) {
    fs.mkdirSync(path.join(DIST, 'shots'), { recursive: true });
    const n = await pg.evaluate(() => document.querySelectorAll('.page').length);
    for (let i = 0; i < Math.min(n, +(args.find(a => a.startsWith('--shots='))?.split('=')[1] || 40)); i++) {
      const el = (await pg.$$('.page'))[i];
      await el.screenshot({ path: path.join(DIST, 'shots', `${path.basename(file, '.html')}-p${String(i + 1).padStart(2, '0')}.png`) });
    }
  }
  await pg.close();
  return { rep, buf };
}
const pdfCache = {};
const SPARSE = +(process.env.SPARSE ?? 12); // "Mis notas" lines above this = last page mostly empty, add content
for (const j of jobs) {
  const { rep, buf } = await renderFile(j.file);
  const src = await PDFDocument.load(buf);
  let p = 0;
  const ranges = {};
  for (const r of rep) { ranges[r.id] = [p, p + r.pages]; p += r.pages; if (r.overflow || r.tooLong) problems.push(`${r.id}: ${r.overflow ? 'OVERFLOW ' : ''}${r.tooLong ? `too long (${r.pages}p)` : ''}`); }
  const dir = path.join(PDF, j.L.id, j.mid); fs.mkdirSync(dir, { recursive: true });
  for (const sid of j.sids) {
    const out = await PDFDocument.create();
    const idx = [];
    for (let i = ranges[sid][0]; i < ranges[sid][1]; i++) idx.push(i);
    for (let i = ranges[sid + '-KEY'][0]; i < ranges[sid + '-KEY'][1]; i++) idx.push(i);
    (await out.copyPages(src, idx)).forEach(pp => out.addPage(pp));
    out.setTitle(`${sid} · ¡Practica! Español`); out.setAuthor('¡Practica! Español');
    fs.writeFileSync(path.join(dir, `${sid}.pdf`), await out.save());
  }
  // module workbook: sheets + module key
  const mb = await PDFDocument.create();
  const idx = [];
  for (const sid of j.sids) for (let i = ranges[sid][0]; i < ranges[sid][1]; i++) idx.push(i);
  for (let i = ranges[j.mid + '-KEYS'][0]; i < ranges[j.mid + '-KEYS'][1]; i++) idx.push(i);
  (await mb.copyPages(src, idx)).forEach(pp => mb.addPage(pp));
  mb.setTitle(`${j.mid} · ¡Practica! Español`);
  const mbytes = await mb.save();
  fs.writeFileSync(path.join(dir, `${j.mid}-module.pdf`), mbytes);
  pdfCache[j.mid] = mbytes;
  const shRep = rep.filter(r => !r.id.endsWith('KEY') && !r.id.endsWith('KEYS'));
  const sparse = shRep.filter(r => r.notes > SPARSE && !/-T\d/.test(r.id)).map(r => `${r.id.slice(-3)}:${r.notes}`);
  console.log(`  ✓ ${j.mid}  (${shRep.map(r => r.pages).join(',')} pages)${sparse.length ? `  · sparse last page (notes lines): ${sparse.join(' ')}` : ''}`);
}
for (const e of extraJobs) {
  const { rep, buf } = await renderFile(e.file);
  rep.forEach(r => { if (r.overflow || r.tooLong) problems.push(`${r.id}: overflow/too long`); });
  const dir = path.join(PDF, e.L.id, '_extras'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${e.id}.pdf`), buf);
  console.log(`  ✓ ${e.id}`);
}
await browser.close();
if (problems.length) { console.log('\nLAYOUT PROBLEMS:\n' + problems.join('\n')); fs.writeFileSync(path.join(DIST, 'problems.txt'), problems.join('\n')); }
else { console.log('No layout problems.'); try { fs.unlinkSync(path.join(DIST, 'problems.txt')); } catch { } }
