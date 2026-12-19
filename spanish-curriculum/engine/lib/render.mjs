import { esc, inline, plain, artColor, shuffle, derange, letters, puzzleWord, rng, emojify, noEmoji } from './util.mjs';
import { iconSvg } from './icons.mjs';
import { avatar, castName, CAST } from './cast.mjs';
import { crossword, wordsearch, cipher } from './puzzles.mjs';

/* default titles / steps per block type (es, en, step, icon) */
const D = {
  tree: ['El árbol familiar', 'The family tree', 'dis', '🌳'],
  vocab: ['Mira, escucha y repite', 'Look, listen and repeat', 'dis', '👀'],
  sounds: ['Los sonidos', 'The sounds', 'dis', '👂'],
  label: ['Escribe la palabra', 'Write the word under each picture', 'pra'],
  match: ['Une', 'Match the two columns', 'pra'],
  gap: ['Completa', 'Complete the sentences', 'pra'],
  choose: ['Elige', 'Circle the correct option', 'pra'],
  scramble: ['Ordena las palabras', 'Put the words in order', 'pra'],
  tr: ['Transforma', 'Rewrite the sentences', 'pra'],
  err: ['Caza errores', 'Each sentence has one mistake — fix it', 'pra'],
  conj: ['Completa la tabla', 'Complete the table', 'pra'],
  tf: ['¿Verdadero o falso?', 'True (V) or false (F)?', 'pra'],
  qa: ['Responde', 'Answer the questions', 'pra'],
  sort: ['Clasifica', 'Sort the words', 'pra'],
  odd: ['¿Cuál sobra?', 'Circle the odd one out', 'pra'],
  order: ['Ordena', 'Number the lines in order', 'pra'],
  read: ['Lee', 'Read', 'dis', '📖'],
  chat: ['Lee el chat', 'Read the chat', 'dis', '💬'],
  dialog: ['La conversación', 'The conversation', 'dis', '💬'],
  rule: ['Descubre la regla', 'Work out the rule', 'dis', '🔍'],
  phrases: ['Frases útiles', 'Useful phrases', 'dis', '💡'],
  fsw: ['Encuentra a alguien que…', 'Find someone who…', 'use', '🔎'],
  role: ['Juego de rol', 'Role-play', 'use', '🎭'],
  talk: ['¡Habla!', 'Speak', 'use', '🎤'],
  write: ['Escribe', 'Write', 'use', '✍️'],
  draw: ['Dibuja', 'Draw', 'use', '✏️'],
  mind: ['Mapa mental', 'Mind map', 'pra'],
  cross: ['Crucigrama', 'Crossword', 'pra', '🧩'],
  ws: ['Sopa de letras', 'Word search', 'pra', '🔎'],
  cipher: ['Código secreto', 'Secret code', 'pra', '🕵️'],
  escape: ['Escape room', 'Open the locks', 'pra', '🔐'],
  board: ['Juego de mesa', 'Board game', 'use', '🎲'],
  shadow: ['Escucha y repite', 'Shadowing: listen and repeat aloud', 'pra', '🔁'],
  menu: ['El menú', 'The menu', 'dis', '🍽️'],
  ticket: ['El billete', 'The ticket', 'dis', '🎫'],
  ad: ['El anuncio', 'The ad', 'dis', '📣'],
  form: ['Completa el formulario', 'Fill in the form', 'use', '📝'],
  sched: ['El horario', 'The timetable', 'dis', '🕒'],
  sign: ['El cartel', 'The sign', 'dis', '🪧'],
  map: ['El mapa', 'The map', 'dis', '🗺️'],
  listen: ['Escucha', 'Listening', 'pra', '🎧'],
  rubric: ['Evaluación', 'Assessment criteria', 'chk', '📊'],
  vocabtest: ['Vocabulario', 'Vocabulary', 'pra', '🧠'],
  cando: ['Ya puedo…', 'Now I can…', 'chk', '✅'],
  beyond: ['Más allá', 'Beyond the sheet: free input for this week', 'chk', '🧭'],
  score: ['Tu puntuación', 'Your score', 'chk', '📊'],
  alpha: ['El alfabeto', 'The alphabet', 'dis', '🔤'],
  lines: ['Notas', 'Notes', 'use', '📝'],
};

/* ---------- helpers ---------- */
const width = a => Math.min(46, Math.max(6, Math.round(plain(a).length * 1.25) + 4));
function blank(ans, ctx, opts = {}) {
  const a = plain(String(ans).split('|')[0]);
  ctx.blanks++;
  if (opts.example) return `<span class="ex-fill">${esc(a)}</span>`;
  const w = opts.full ? '' : ` style="width:${opts.w || width(a)}ch"`;
  return `<input class="bl${opts.full ? ' full' : ''}" data-a="${esc(String(ans).split('|').map(plain).join('|'))}"${w} autocomplete="off" spellcheck="false">`;
}
/** text with [answer](hint) blanks and {a*|b} choices → {html, ans:[]} */
function gapText(s, ctx, opts = {}) {
  // blanks/choices become placeholders first, so inline markup (**bold**, *italic*) may wrap them
  const ans = [];
  const parts = [];
  const re = /\[([^\]]+)\](?:\(([^)]+)\))?|\{([^}]*\|[^}]*)\}/g;
  const tok = String(s).replace(re, (_, b1, hint, ch) => {
    let html;
    if (b1 !== undefined) {
      ans.push(plain(b1.split('|')[0]));
      html = blank(b1, ctx, opts) + (hint ? ` <span class="hint">(${inline(hint)})</span>` : '');
    } else {
      const opsRaw = ch.split('|');
      const ok = opsRaw.findIndex(o => o.trim().endsWith('*'));
      const ops = opsRaw.map(o => o.trim().replace(/\*$/, ''));
      ans.push(ops[ok]);
      html = ops.map((o, i) => `<span class="opt${opts.example && i === ok ? ' ex-circ' : ''}" data-ok="${i === ok ? 1 : 0}">${inline(o)}</span>`).join('<span class="slash">/</span>');
    }
    parts.push(html);
    return `\u0001${parts.length - 1}\u0002`;
  });
  return { html: inline(tok).replace(/\u0001(\d+)\u0002/g, (_, i) => parts[+i]), ans };
}
const keyFromGap = s => s.replace(/\[([^\]]+)\](?:\(([^)]+)\))?/g, (m, a) => `<b>${esc(plain(a.split('|')[0]))}</b>`).replace(/\{([^}]*\|[^}]*)\}/g, (m, o) => `<b>${esc(o.split('|').find(x => x.trim().endsWith('*')).trim().replace(/\*$/, ''))}</b>`);
const keyInline = s => { const k = keyFromGap(s); return k.split(/(<b>.*?<\/b>)/).map(p => p.startsWith('<b>') ? p : inline(p)).join(''); };
const kList = arr => arr.map((a, i) => `<span class="muted">${i + 1}</span>&nbsp;${a}`).join(' &nbsp;·&nbsp; ');
const linesHtml = (n, grow, frame) => {
  const inner = frame ? frame.map(f => `<div class="ln">${inline(f)}</div>`).join('') + Array(Math.max(0, n - frame.length)).fill('<div class="ln"></div>').join('')
    : Array(n).fill('<div class="ln"></div>').join('');
  const total = frame ? Math.max(n, frame.length) : n;
  return `<div class="wl${frame ? ' frame' : ''}${grow ? ' grow' : ''}" style="--n:${total}">${frame ? '' : `<textarea rows="${total}" aria-label="write here"></textarea>`}${inner}</div>`;
};
const say = t => `<button class="say" data-say="${esc(plain(t))}" title="Escuchar">🔊</button>`;
const colsCls = (b, def = 1) => { const c = b.cols ?? def; return c > 1 ? ` c${c}` : ''; };
const exClass = (b, i) => (b.ex !== false && i === 0 && b.ex !== undefined) || (b.ex === 0 && i === 0) ? ' ex' : '';
const isEx = (b, i) => b.ex === 0 && i === 0;

/* vocab lookup */
function pickVocab(ctx, sel) {
  const V = ctx.vocab;
  if (!sel || sel === 'all') return V;
  if (typeof sel === 'string' && /^\d+-\d+$/.test(sel)) { const [a, z] = sel.split('-').map(Number); return V.slice(a, z + 1); }
  return sel.map(x => typeof x === 'number' ? V[x] : (V.find(v => v[0] === x || v[0].replace(/^(el|la|los|las)\s+/, '') === x) || [x, '', '']));
}
const bare = w => w.replace(/^(el|la|los|las|un|una)\s+/i, '');

/* icon-only prompts ("🍚 → el [arroz]") get the English word added, so line icons are never ambiguous */
const EMO_ONLY = /^[\s\p{Extended_Pictographic}\p{RI}\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]+$/u;
function lookupEn(word, ctx) {
  const w = plain(word).toLowerCase().trim();
  const all = [...(ctx.vocab || []), ...(ctx.prevVocab || [])];
  const v = all.find(v => v[1] && [v[0], bare(v[0]), ...v[0].split(/\s*\/\s*/).map(bare)].map(x => x.toLowerCase()).includes(w));
  return v ? v[1] : null;
}
function clarify(item, ctx) {
  const m = String(item).match(/^([^→]*?)\s*→\s*(.*)$/);
  if (!m || !m[1].trim() || !EMO_ONLY.test(m[1])) return item;
  const a = (m[2].match(/\[([^\]|]+)/) || [])[1]; if (!a) return item;
  const pre = m[2].replace(/\[.*$/, '').trim();
  const en = lookupEn((pre ? pre + ' ' : '') + a, ctx) || lookupEn(a, ctx);
  return en ? `${m[1]} *${en}* → ${m[2]}` : item;
}

/* ---------- block renderers: return {body, key, step?, points?} ---------- */
const R = {};

R.tree = (b) => ({ body: `<div class="tree">${b.rows.map(row => `<div class="tr-row">${row.map(x => x === '+' ? '<span class="tr-c">+</span>' : `<div class="tr-p"><div class="pic">${esc(x[0])}</div><b>${inline(x[1])}</b>${x[2] ? `<span>${inline(x[2])}</span>` : ''}</div>`).join('')}</div>`).join('<div class="tr-v"></div>')}</div>` });
R.vocab = (b, ctx) => {
  const vs = b.items || pickVocab(ctx, b.w);
  const cols = b.cols || (vs.length > 15 ? 5 : vs.length % 4 === 0 || vs.length > 10 ? 4 : vs.length <= 6 ? 3 : 4);
  const body = `<div class="pd c${cols}">${vs.map(v => `<div class="card">${say(v[0])}<div class="pic">${esc(v[2] || '')}</div><div class="w">${artColor(v[0])}</div>${v[3] && ctx.showPron ? `<div class="pr">[${esc(v[3])}]</div>` : ''}${v[1] ? `<div class="t">${esc(v[1])}</div>` : ''}</div>`).join('')}</div>`;
  return { body };
};

R.sounds = (b, ctx) => ({
  body: `<div class="snd">${b.items.map(([l, how, eg, emo]) => `<div class="sc"><div class="ltr">${esc(l)}</div><div class="how">${inline(how)}</div><div class="eg">${emo ? esc(emo) : ''} ${inline(eg)} ${say(eg)}</div></div>`).join('')}</div>`,
});

R.label = (b, ctx) => {
  const vs = pickVocab(ctx, b.w);
  const cols = b.cols || (vs.length > 10 ? 6 : vs.length > 8 ? 5 : 4);
  const items = vs.map((v, i) => `<div class="card"><div class="pic">${esc(v[2])}</div>${isEx(b, i) ? `<div class="lbl-line" style="border:none"><span class="ex-fill">${esc(b.bare ? bare(v[0]) : v[0])}</span></div>` : `<div class="lbl-line">${blank(b.bare ? bare(v[0]) : v[0], ctx, { w: 14 }).replace('style="width:14ch"', '')}</div>`}</div>`).join('');
  const bank = b.bank === false ? '' : `<div class="bank"><span class="lbl">Banco</span>${shuffle(vs.map(v => b.bare ? bare(v[0]) : v[0]), ctx.sid + 'lb').map(w => `<span class="chip">${esc(w)}</span>`).join('')}</div>`;
  return { body: bank + `<div class="pd c${cols}">${items}</div>`, key: kList(vs.map(v => esc(b.bare ? bare(v[0]) : v[0]))), points: vs.length - (b.ex === 0 ? 1 : 0) };
};

R.match = (b, ctx) => {
  const L = b.pairs.map(p => p[0]), Rr = b.pairs.map(p => p[1]);
  const order = derange(Rr.map((_, i) => i), ctx.sid + ctx.n + 'm');
  const rows = L.map((l, i) => {
    const ri = order[i];
    const ans = letters[order.indexOf(i)];
    return `<div class="l"><span class="n">${i + 1}</span>${inline(l)}${b.say ? say(l) : ''}</div><div class="mid">${isEx(b, i) ? `<span class="box ex-fill" style="display:grid;place-items:center">${ans}</span>` : `<input class="box" maxlength="1" data-a="${ans}">`}</div><div class="r"><span class="n">${letters[i]}</span>${inline(Rr[ri])}</div>`;
  }).join('');
  const key = kList(L.map((_, i) => `<b>${letters[order.indexOf(i)]}</b>`));
  return { body: `<div class="match">${rows}</div>`, key, points: L.length - (b.ex === 0 ? 1 : 0) };
};

function listBlock(b, ctx, itemFn, keyFn, cls = '') {
  const lis = b.items.map((it, i) => `<li class="${isEx(b, i) ? 'ex' : ''}">${itemFn(it, i, isEx(b, i))}</li>`).join('');
  return { body: `<ol class="items${colsCls(b)} ${cls}">${lis}</ol>`, key: kList(b.items.map(keyFn)), points: b.items.length - (b.ex === 0 ? 1 : 0) };
}

R.gap = (b, ctx) => {
  let bank = '';
  if (b.bank) {
    const words = [];
    b.items.forEach((s, i) => { if (!isEx(b, i)) for (const m of s.matchAll(/\[([^\]]+)\]/g)) words.push(plain(m[1].split('|')[0])); });
    if (Array.isArray(b.bank)) words.push(...b.bank);
    const uniq = b.bankDup ? words : [...new Set(words)];
    bank = `<div class="bank"><span class="lbl">Banco</span>${shuffle(uniq, ctx.sid + ctx.n).map(w => `<span class="chip">${esc(w)}</span>`).join('')}</div>`;
  }
  const r = listBlock(b, ctx, (s, i, ex) => (ex ? '<span class="ex-tag">EJ.</span>' : '') + gapText(s, ctx, { example: ex }).html, s => keyInline(s).replace(/^.*$/, x => x));
  r.key = kList(b.items.map(s => { const g = [...s.matchAll(/\[([^\]]+)\]/g)].map(m => `<b>${esc(plain(m[1].split('|')[0]))}</b>`); return g.join(' / '); }));
  r.body = bank + r.body;
  return r;
};
R.choose = (b, ctx) => {
  const r = listBlock(b, ctx, (s, i, ex) => gapText(s, ctx, { example: ex }).html, s => s);
  r.key = kList(b.items.map(s => [...s.matchAll(/\{([^}]*\|[^}]*)\}/g)].map(m => `<b>${esc(m[1].split('|').find(x => x.trim().endsWith('*')).trim().replace(/\*$/, ''))}</b>`).join(' / ')));
  return r;
};
R.scramble = (b, ctx) => listBlock(b, ctx, (s, i, ex) => {
  const words = plain(s).split(/\s+/);
  const tiles = derange(words, ctx.sid + i + 'sc').map(w => `<span class="tile">${esc(w)}</span>`).join('');
  return `<div>${tiles}</div>${ex ? `<span class="ex-fill" style="display:block;border:none">${esc(plain(s))}</span>` : blank(s, ctx, { full: true })}`;
}, s => `<b>${esc(plain(s))}</b>`);
R.tr = (b, ctx) => listBlock(b, ctx, ([p, a], i, ex) => `<span>${inline(p)}</span> <span class="muted">→</span> ${ex ? `<span class="ex-fill">${esc(plain(a))}</span>` : blank(a, ctx, { full: plain(a).length > 22 })}`, ([p, a]) => `<b>${esc(plain(a))}</b>`);
R.err = (b, ctx) => listBlock(b, ctx, ([w, a], i, ex) => `<span style="text-decoration:${ex ? 'line-through' : 'none'}">${inline(w)}</span> ${ex ? `<span class="ex-fill">${esc(plain(a))}</span>` : blank(a, ctx, { full: true })}`, ([w, a]) => `<b>${inline(a)}</b>`);
R.qa = (b, ctx) => listBlock(b, ctx, (it, i, ex) => { const [q, a] = Array.isArray(it) ? it : [it, '']; return `<span class="q">${inline(q)}</span>${ex ? `<span class="ex-fill" style="display:block;border:none">${esc(plain(a))}</span>` : blank(a || '—', ctx, { full: true })}`; }, it => Array.isArray(it) && it[1] ? `<b>${inline(it[1])}</b>${b.open ? ' <span class="muted">(example)</span>' : ''}` : '<span class="muted">open answer</span>');
R.tf = (b, ctx) => {
  const r = listBlock(b, ctx, ([s, v], i, ex) => `<span class="st">${inline(s)}</span><span class="vf" data-ok="${v ? 'V' : 'F'}"><span class="${ex && v ? 'sel' : ''}">V</span><span class="${ex && !v ? 'sel' : ''}">F</span></span>`, ([s, v, c]) => `<b>${v ? 'V' : 'F'}</b>${c ? ` <span class="muted">${inline(c)}</span>` : ''}`, 'tf');
  return r;
};
R.odd = (b, ctx) => listBlock(b, ctx, (it, i, ex) => {
  const ws = it.slice(0, -1), k = it[it.length - 1];
  return ws.map((w, j) => `<span class="opt${ex && j === k ? ' ex-circ' : ''}" data-ok="${j === k ? 1 : 0}">${inline(w)}</span>`).join(' ');
}, it => `<b>${inline(it[it[it.length - 1]])}</b>`, 'odd');
R.order = (b, ctx) => {
  const idx = derange(b.lines.map((_, i) => i), ctx.sid + ctx.n + 'o');
  const body = `<div class="dlg">${idx.map(i => { const [who, t] = Array.isArray(b.lines[i]) ? b.lines[i] : [null, b.lines[i]]; return `<div class="dl">${`<input class="order-box" data-a="${i + 1}">`}${who ? `<div class="av-w">${avatar(who, 24)}</div>` : ''}<div class="bub">${who ? `<span class="nm">${esc(castName(who))}</span> ` : ''}${inline(noEmoji(t))}</div></div>`; }).join('')}</div>`;
  return { body, key: idx.map((i, j) => `<span class="muted">${letters[j]}</span>&nbsp;<b>${i + 1}</b>`).join(' · ') + ' <span class="muted">(top → bottom)</span>', points: b.lines.length };
};
R.sort = (b, ctx) => {
  const words = shuffle(b.items.map(x => x[0]), ctx.sid + 'so');
  const n = b.cols.length;
  const rows = Math.max(...b.cols.map((_, c) => b.items.filter(x => x[1] === c).length)) + (b.extra ?? 0);
  const body = `<div class="bank"><span class="lbl">Palabras</span>${words.map(w => `<span class="chip">${inline(w)}</span>`).join('')}</div><div class="sort" style="grid-template-columns:repeat(${n},1fr)">${b.cols.map(c => `<div class="col"><div class="ch">${inline(c)}</div><div class="cl">${Array(rows).fill('<div></div>').join('')}</div></div>`).join('')}</div>`;
  return { body, key: b.cols.map((c, ci) => `<i>${inline(c)}</i>: ${b.items.filter(x => x[1] === ci).map(x => `<b>${inline(x[0])}</b>`).join(', ')}`).join(' &nbsp;|&nbsp; '), points: b.items.length };
};
R.conj = (b, ctx) => {
  const pr = b.pron || ['yo', 'tú', 'él / ella / usted', 'nosotros/as', 'vosotros/as 🇪🇸', 'ellos / ellas / ustedes'];
  const verbs = b.verbs; // [{v:'hablar', f:['hablo',...], show:[0]}]
  const head = `<tr><th></th>${verbs.map(v => `<th>${inline(v.v)}${v.en ? ` <span class="en" style="font-size:11px">${esc(v.en)}</span>` : ''}</th>`).join('')}</tr>`;
  let pts = 0;
  const rows = pr.map((p, i) => `<tr><td>${inline(p)}</td>${verbs.map(v => { const shown = (v.show || [0]).includes(i); if (!shown) pts++; return `<td>${shown ? `<span class="ex-fill" style="border:none">${inline(v.f[i])}</span>` : blank(v.f[i], ctx, { w: 13 })}</td>`; }).join('')}</tr>`).join('');
  return { body: `<table class="rule">${head}${rows}</table>`, key: verbs.map(v => `<i>${esc(v.v)}</i>: ${v.f.map(f => `<b>${esc(plain(f))}</b>`).join(', ')}`).join('<br>'), points: pts };
};

R.read = (b, ctx) => {
  const st = b.style || 'story';
  const paras = (Array.isArray(b.text) ? b.text : String(b.text).split(/\n\n/)).map(p => `<p>${gapText(noEmoji(p), ctx).html}</p>`).join('');
  let head = '';
  if (st === 'email') head = `<div class="mh"><span>De:</span><b>${esc(b.from || '')}</b><span>Para:</span><span>${esc(b.to || '')}</span><span>Asunto:</span><b>${inline(b.subject || '')}</b></div>`;
  if (st === 'post') head = `<div class="ph">${avatar(b.who || 'sofia', 30)}<div><div class="nm">${esc(castName(b.who || 'sofia'))} <span class="hd">${esc(b.handle || '')}</span></div><div class="hd">${inline(b.place || '')}</div></div></div>`;
  const foot = st === 'post' ? `<div class="pf"><span>${iconSvg('heart')} ${b.likes ?? 124}</span><span>${iconSvg('message-circle')} ${b.comments ?? 18}</span><span>${iconSvg('share-3')} Compartir</span></div>` : '';
  const title = b.heading ? `<div class="rt">${b.hicon ? esc(b.hicon) : ''}${inline(b.heading)}${b.say ? say(paras) : ''}</div>` : '';
  const targets = [...String(Array.isArray(b.text) ? b.text.join(' ') : b.text).matchAll(/==(.+?)==/g)].map(m => m[1]);
  const key = targets.length ? `<span class="muted">${esc(b.ktitle || 'Highlighted forms')}:</span> ${targets.map(t => `<b>${inline(t)}</b>`).join(', ')}` : (b.key || null);
  return { body: `<div class="read ${st}">${head}${title}${paras}${foot}</div>${b.after ? `<div style="margin-top:6px">${inline(b.after)}</div>` : ''}`, key };
};

R.dialog = (b, ctx) => {
  const right = b.right || ['sam'];
  const lines = b.lines.map(([who, t0]) => {
    const t = noEmoji(t0);
    const r = right.includes(who);
    const g = gapText(t, ctx);
    return `<div class="dl${r ? ' r' : ''}">${avatar(who, 26)}<div class="bub"><span class="nm">${esc(castName(who))}</span> ${g.html}${b.say !== false ? ' ' + say(t.replace(/\[([^\]]+)\]/g, '$1')) : ''}</div></div>`;
  }).join('');
  const ans = b.lines.flatMap(([, t]) => [...t.matchAll(/\[([^\]]+)\]/g)].map(m => `<b>${esc(plain(m[1].split('|')[0]))}</b>`));
  const tg = b.lines.flatMap(([, t]) => [...t.matchAll(/==(.+?)==/g)].map(m => `<b>${inline(m[1])}</b>`));
  return { body: `<div class="dlg">${b.scene ? `<div class="scene">${iconSvg('map-pin')} ${inline(b.scene)}</div>` : ''}${lines}</div>`, key: ans.length ? kList(ans) : tg.length ? `<span class="muted">${esc(b.ktitle || 'Highlighted')}:</span> ${tg.join(', ')}` : null, points: ans.length };
};
R.chat = (b, ctx) => {
  const right = b.right || ['sam'];
  const lines = b.lines.map(([who, t0]) => {
    const t = noEmoji(t0);
    const r = right.includes(who);
    return `<div class="m${r ? ' r' : ''}">${avatar(who, 22)}<div class="bub"><span class="who">${esc(castName(who))}</span>${gapText(t, ctx).html}</div></div>`;
  }).join('');
  const ans = b.lines.flatMap(([, t]) => [...t.matchAll(/\[([^\]]+)\]/g)].map(m => `<b>${esc(plain(m[1].split('|')[0]))}</b>`));
  const tg = b.lines.flatMap(([, t]) => [...t.matchAll(/==(.+?)==/g)].map(m => `<b>${inline(m[1])}</b>`));
  return { body: `<div class="chat"><div class="top">${iconSvg('message-circle')} ${b.group ? esc(noEmoji(b.group)) : 'Chat'}</div>${lines}</div>`, key: ans.length ? kList(ans) : tg.length ? `<span class="muted">${esc(b.ktitle || 'Highlighted')}:</span> ${tg.join(', ')}` : null, points: ans.length };
};

R.rule = (b, ctx) => {
  const head = b.cols ? `<tr>${b.cols.map(c => `<th>${inline(c)}</th>`).join('')}</tr>` : '';
  const ans = [];
  const rows = b.rows.map(r => `<tr>${r.map(c => { const g = gapText(String(c), ctx); ans.push(...g.ans); return `<td${/[\p{L}]\[|\][\p{L}]/u.test(String(c)) && plain(String(c).replace(/\[|\]/g, '')).length < 22 ? ' class="nw"' : ''}>${g.html}</td>`; }).join('')}</tr>`).join('');
  const note = b.note ? `<div style="margin-top:6px;font-size:12.4px">${gapText(b.note, ctx).html}</div>` : '';
  if (b.note) ans.push(...[...b.note.matchAll(/\[([^\]]+)\]/g)].map(m => plain(m[1])));
  return { body: `<table class="rule">${head}${rows}</table>${note}`, key: ans.length ? kList(ans.map(a => `<b>${esc(a)}</b>`)) : null, points: ans.length };
};

R.tip = (b) => {
  const k = b.kind || 'tip';
  const T = { ojo: ['alert-triangle', '¡Ojo!'], tip: ['bulb', 'Truco'], cultura: ['world', 'Cultura'], esp: ['🇪🇸', 'En España'], pron: ['ear', 'Pronunciación'], arg: ['🇦🇷', 'En Argentina'] }[k];
  const ic = /^\p{RI}/u.test(T[0]) ? T[0] : iconSvg(T[0]);
  return { raw: `<div class="tip ${k === 'tip' ? 'tip-' : k}${b.cls ? ' ' + b.cls : ''}"><div class="tt">${ic} ${esc(noEmoji(b.title || T[1]))}</div>${inline(noEmoji(b.text))}</div>` };
};

R.phrases = (b) => ({ body: `<div class="phr${b.cols === 1 ? ' c1' : ''}">${b.items.map(([es, en]) => `<div><span class="es">${inline(es)} ${say(es)}</span>${en ? `<span class="en">${inline(en)}</span>` : ''}</div>`).join('')}</div>` });

R.fsw = (b, ctx) => ({
  body: `<table class="grid"><tr><th style="width:44%">${ctx.showEn ? 'Find someone who…' : 'Encuentra a alguien que…'}</th><th>${ctx.showEn ? 'Your question' : 'Tu pregunta'}</th><th style="width:20%">${ctx.showEn ? 'Name' : 'Nombre'}</th></tr>${b.items.map(([p, q], i) => `<tr><td>${inline(p)}</td><td>${i === 0 && q ? `<span class="ex-fill" style="border:none">${esc(q)}</span>` : '<input class="bl" style="width:100%;border:none">'}</td><td></td></tr>`).join('')}</table>`,
  key: b.items.some(x => x[1]) ? kList(b.items.map(x => x[1] ? `<b>${esc(x[1])}</b>` : '—')) : null,
});

R.role = (b, ctx) => {
  const card = (c, cls, L) => `<div class="rc ${cls}"><span class="scis">${iconSvg('scissors')}</span><div class="rh"><span class="rl">${L}</span>${c.who ? avatar(c.who, 24) : ''}${inline(c.title)}</div>${c.text ? `<div>${inline(c.text)}</div>` : ''}<ul>${c.tasks.map(t => `<li>${inline(t)}</li>`).join('')}</ul></div>`;
  return { body: `<div class="roles">${card(b.a, 'a', 'A')}${card(b.b, 'b', 'B')}</div>` };
};

R.talk = (b, ctx) => ({
  body: `<div class="talk"><div class="timer">${b.secs || 30}<small>${ctx.showEn ? 'SECONDS' : 'SEGUNDOS'}</small></div><div style="flex:1">${inline(b.prompt)}${b.points ? `<ul>${b.points.map(p => `<li>${inline(p)}</li>`).join('')}</ul>` : ''}</div></div><div class="stars"><span>${iconSvg('microphone')} ${ctx.showEn ? 'Record yourself, then listen back:' : 'Grábate y escúchate:'}</span><span><i class="bx"></i>${ctx.showEn ? 'I spoke for the whole time' : 'Hablé todo el tiempo'}</span><span><i class="bx"></i>${ctx.showEn ? 'I used 3+ new words' : 'Usé 3+ palabras nuevas'}</span><span><i class="bx"></i>${ctx.showEn ? 'I didn\'t stop to translate' : 'No traduje mentalmente'}</span></div>`,
});

R.write = (b, ctx) => {
  const model = b.model ? `<div class="read note" style="margin-bottom:7px">${b.modelTitle ? `<div class="rt">${inline(b.modelTitle)}</div>` : ''}${String(b.model).split(/\n\n/).map(p => `<p>${inline(p)}</p>`).join('')}</div>` : '';
  const prompt = b.prompt ? `<div style="margin-bottom:4px">${inline(b.prompt)}</div>` : '';
  const chk = b.check ? `<div class="chk">${b.check.map(c => `<span>${inline(c)}</span>`).join('')}</div>` : '';
  return { body: model + prompt + linesHtml(b.lines ?? 4, b.grow !== false, b.frame) + chk, key: b.sample ? `<span class="muted">Sample:</span> ${inline(b.sample)}` : null };
};
R.lines = (b) => ({ body: linesHtml(b.lines ?? 3, b.grow !== false) });
R.draw = (b) => ({ body: `${b.prompt ? `<div>${inline(b.prompt)}</div>` : ''}<div class="drawbox grow-box" style="border:1px dashed var(--ink3);border-radius:5px;height:${b.h || 30}mm;margin-top:5px"></div>` });

R.mind = (b, ctx) => {
  const n = b.branches.length;
  const pos = b.branches.map((_, i) => { const a = (-90 + i * 360 / n) * Math.PI / 180; return [50 + 38 * Math.cos(a), 50 + 38 * Math.sin(a)]; });
  const lines = pos.map(([x, y]) => `<line x1="50" y1="50" x2="${x}" y2="${y}" stroke="currentColor" stroke-width=".35"/>`).join('');
  const boxes = b.branches.map((br, i) => { const [x, y] = pos[i]; return `<div style="position:absolute;left:${x}%;top:${y}%;transform:translate(-50%,-50%);background:#fff;border:1px solid var(--line2);border-radius:4px;padding:3px 8px;min-width:28%;text-align:center;font-size:11.5px"><b>${inline(br)}</b><div style="border-bottom:1px solid var(--line);height:20px"></div><div style="border-bottom:1px solid var(--line);height:20px"></div></div>`; }).join('');
  return { body: `<div class="mind" style="height:${b.h || 72}mm;color:var(--sc)"><svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%">${lines}</svg><div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:var(--sc);color:#fff;border-radius:4px;padding:6px 16px;font:400 17px var(--ff-h);text-align:center">${inline(b.center)}</div>${boxes}</div>` };
};

R.cross = (b, ctx) => {
  const vs = b.items ? b.items : pickVocab(ctx, b.w).map(v => [v[0], (v[2] ? v[2] + ' ' : '') + (b.clue === 'emoji' ? '' : v[1])]);
  const entries = vs.map(([w, clue]) => ({ w: puzzleWord(w), clue: EMO_ONLY.test(clue) ? `${clue} ${lookupEn(w, ctx) || ''}`.trim() : clue, src: w }));
  const cw = crossword(entries, ctx.sid + 'cw', b.max || 13);
  const cs = Math.min(7.4, Math.floor((b.gridW || 100) / cw.w * 10) / 10);
  const cells = (fill) => cw.grid.map((row, y) => `<tr>${row.map((ch, x) => { if (!ch) return '<td></td>'; const n = cw.starts.get(y + ',' + x); return `<td class="c${fill ? ' k' : ''}">${n ? `<sup>${n}</sup>` : ''}${fill ? ch : `<input maxlength="1" data-a="${ch}">`}</td>`; }).join('')}</tr>`).join('');
  const clue = p => `<li><b>${p.n}</b> ${inline(p.clue)} <span class="muted">(${p.w.length})</span></li>`;
  const body = `<div class="puz"><table class="cw" style="--cs:${cs}mm">${cells(false)}</table><div class="clues">${cw.across.length ? `<div><h4>→ Horizontales</h4><ol>${cw.across.map(clue).join('')}</ol></div>` : ''}${cw.down.length ? `<div><h4>↓ Verticales</h4><ol>${cw.down.map(clue).join('')}</ol></div>` : ''}</div></div>${b.note !== false ? `<div class="muted" style="font-size:11px;margin-top:4px">${ctx.showEn ? 'No accents or articles in the puzzle. Ñ is its own letter!' : 'Sin tildes ni artículos. ¡La Ñ es una letra!'}</div>` : ''}`;
  const key = `<table class="cw" style="--cs:4.2mm;font-size:9px">${cells(true).replace(/<sup>\d+<\/sup>/g, '')}</table>`;
  if (cw.missing) console.warn(`  ! crossword ${ctx.sid}: ${cw.missing} words not placed`);
  return { body, key, points: cw.across.length + cw.down.length };
};

R.ws = (b, ctx) => {
  const vs = b.items ? b.items.map(w => [w, '', '']) : pickVocab(ctx, b.w);
  const words = vs.map(v => puzzleWord(v[0]));
  const size = b.size || 12;
  const dirs = b.dirs || (/^A/.test(ctx.lvl) ? [[0, 1], [1, 0], [1, 1]] : [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0]]);
  const ws = wordsearch(words, size, dirs, ctx.sid + 'ws');
  const hit = new Set(); ws.placements.forEach(p => { for (let k = 0; k < p.w.length; k++) hit.add((p.y + p.dy * k) + ',' + (p.x + p.dx * k)); });
  const grid = (k) => ws.g.map((r, y) => `<tr>${r.map((c, x) => `<td class="${k && hit.has(y + ',' + x) ? 'hit' : ''}">${c}</td>`).join('')}</tr>`).join('');
  const list = `<div class="wsl">${vs.filter((_, i) => ws.placements.some(p => p.w === words[i])).map(v => `<span>${v[2] ? esc(v[2]) + ' ' : ''}${b.showWords === false ? `<span style="display:inline-block;width:${Math.max(10, v[0].length * 1.2)}ch;border-bottom:1px solid var(--ink3)"></span>` : esc(bare(v[0]))}</span>`).join('')}</div>`;
  return { body: `<div class="puz"><table class="wsg" style="--cs:${b.cs || 6.6}mm;border:1px solid var(--ink)">${grid(false)}</table><div style="flex:1">${b.side ? `<div style="margin-bottom:6px;font-size:12.4px">${inline(b.side)}</div>` : ''}${list}</div></div>`, key: `<table class="wsg" style="--cs:3.8mm;font-size:8.5px">${grid(true)}</table>`, points: ws.placements.length };
};

R.cipher = (b, ctx) => {
  const { map, ABC } = cipher(ctx.sid + ctx.n);
  const msg = b.text;
  const norm = ch => { const u = ch.toUpperCase(); if (u === 'Ñ') return 'Ñ'; return u.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
  const hide = new Set(b.hide || []);
  const keyGrid = `<div class="cipher-key">${[...ABC].map(l => `<div class="${hide.has(l) ? 'hid' : ''}"><b>${l}</b>${map[l]}</div>`).join('')}</div>`;
  const words = msg.split(/\s+/).map(w => `<div class="wd">${[...w].map(ch => { const n = norm(ch); return map[n] ? `<div class="cc"><span class="sym">${map[n]}</span><span class="slot"></span></div>` : `<div class="cc p"><span class="sym">&nbsp;</span><span class="slot" style="font:600 14px var(--ff-b)">${esc(ch)}</span></div>`; }).join('')}</div>`).join('');
  return { body: `${keyGrid}<div class="cipher-msg">${words}</div>${b.then ? `<div style="margin-top:8px">${inline(b.then)} ${blank(b.thenA || '', ctx, { full: true })}</div>` : ''}`, key: `<b>${esc(b.text)}</b>${b.thenA ? ` — ${esc(b.thenA)}` : ''}`, points: 1 };
};

R.escape = (b, ctx) => {
  const r = rng(ctx.sid + 'esc');
  const codes = [];
  const locks = b.locks.map((L, li) => {
    let code = '';
    const items = L.items.map(([q, ops, ok]) => {
      const digs = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], ctx.sid + li + q).slice(0, ops.length);
      code += digs[ok];
      return `<li>${inline(q)}<br>${ops.map((o, j) => `<span class="o">${inline(o)}<sub>${digs[j]}</sub></span>`).join(' ')}</li>`;
    }).join('');
    codes.push(code);
    return `<div class="lock"><div class="lh">🔒 ${inline(L.title || ('Candado ' + (li + 1)))}<span class="dg">${L.items.length} ${ctx.showEn ? 'digits' : 'dígitos'}</span></div><ol>${items}</ol><div class="code" style="justify-content:flex-start;margin-top:4px">🔑 ${L.items.map(() => '<span class="cb" style="width:24px;height:28px"></span>').join('')}</div></div>`;
  }).join('');
  return { body: `${b.story ? `<div style="margin-bottom:7px">${inline(b.story)}</div>` : ''}<div class="locks">${locks}</div>${b.final ? `<div class="code">🚪 ${inline(b.final)}</div>` : ''}`, key: codes.map((c, i) => `🔒${i + 1}: <b>${c}</b>`).join(' &nbsp; '), points: b.locks.length };
};

R.board = (b, ctx) => {
  const sq = ['__S', ...b.squares, '__F'];
  const cols = 6, rows = Math.ceil(sq.length / cols);
  const cells = sq.map((s, i) => {
    const row = Math.floor(i / cols); let col = i % cols; if (row % 2) col = cols - 1 - col;
    const cls = s === '__S' ? 's' : s === '__F' ? 'f' : (s.startsWith('!') ? 'x' : '');
    const txt = s === '__S' ? (ctx.showEn ? '🚩 START' : '🚩 SALIDA') : s === '__F' ? '🏁 ¡META!' : s.replace(/^!/, '');
    return `<div class="sq ${cls}" style="grid-row:${row + 1};grid-column:${col + 1}"><span class="n">${i}</span>${inline(txt)}</div>`;
  }).join('');
  return { body: `<div class="board" style="grid-template-rows:repeat(${rows},auto)">${cells}</div>${b.rules ? `<div class="solo" style="margin-top:6px">${inline(b.rules)}</div>` : ''}` };
};

R.shadow = (b, ctx) => listBlock({ ...b, items: b.items }, ctx, (it) => { const [es, en] = Array.isArray(it) ? it : [it]; return `<span><b>${inline(es)}</b> ${say(es.replace(/[·ˈ]/g, ''))}${en ? ` <span class="en">${inline(en)}</span>` : ''}</span><span class="rep"><i></i><i></i><i></i></span>`; }, () => '', 'shadow');
const _shadow = R.shadow; R.shadow = (b, ctx) => { const r = _shadow(b, ctx); r.key = null; r.points = 0; return r; };

/* realia */
R.menu = (b) => ({ body: `<div class="menu"><div class="mt">${inline(b.name)}</div>${b.sub ? `<div class="ms">${inline(b.sub)}</div>` : ''}<div class="${b.cols === 1 ? '' : 'cols'}">${b.sections.map(([s, items]) => `<div style="break-inside:avoid"><div class="sec">${inline(s)}</div>${items.map(([n, p]) => `<div class="it"><span>${inline(n)}</span><span class="dl2"></span><span class="pr">${esc(p)}</span></div>`).join('')}</div>`).join('')}</div></div>` });
R.ticket = (b) => ({ body: `<div class="ticket"><div class="tm"><div class="th">${inline(b.name || b.title)}</div><div class="tf">${b.fields.map(([k, v]) => `<div><small>${inline(k)}</small><b>${inline(v)}</b></div>`).join('')}</div></div><div class="ts">${inline(b.stub || '')}</div></div>` });
R.ad = (b) => ({ body: `<div class="ad"><div class="ai">${esc(b.pic || '📣')}</div><div style="flex:1"><div class="ah">${inline(b.name || b.title)}</div>${b.text ? `<div>${inline(b.text)}</div>` : ''}${b.list ? `<ul>${b.list.map(l => `<li>${inline(l)}</li>`).join('')}</ul>` : ''}${b.price ? `<span class="ap">${inline(b.price)}</span>` : ''}${b.contact ? ` <span class="muted">${inline(b.contact)}</span>` : ''}</div></div>` });
R.form = (b, ctx) => ({ body: `<div class="form"><div class="fh">${inline(b.name || b.title)}</div>${b.fields.map(f => { const [lab, w2] = Array.isArray(f) ? f : [f, false]; return `<div class="ff${w2 ? ' w2' : ''}">${inline(lab)}<input class="bl" autocomplete="off"></div>`; }).join('')}</div>` });
R.sched = (b) => ({ body: `<table class="sched"><tr>${b.cols.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${b.rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>` });
R.sign = (b) => ({ body: `<div class="sign">${b.icon ? `<div class="sgi">${esc(b.icon)}</div>` : ''}${inline(b.text)}</div>` });

/* street map: blocks between named streets; you = [streetRow, streetCol] intersection */
R.map = (b, ctx) => {
  const C = b.cols, Rn = b.blocks.length, H = b.h || 16, G = 7;
  const cell = (c) => {
    if (typeof c === 'string' && c.startsWith('park:')) return `<div class="bk park">${iconSvg('trees')}<span>${inline(c.slice(5))}</span></div>`;
    return `<div class="bk">${(c || []).map(([ic, n]) => `<div class="pl">${esc(ic)}<span>${inline(n)}</span></div>`).join('')}</div>`;
  };
  const colX = j => `calc(${G / 2}mm + ${j} * ((100% - ${(C + 1) * G}mm) / ${C} + ${G}mm))`;
  const rowY = k => `${G / 2 + k * (H + G)}mm`;
  const [yk, yj] = b.you || [-1, -1];
  // street names move to the far end of their line when the "you are here" marker sits on it
  const sh = (b.streetsH || []).map((n, k) => n ? `<span class="st h${k === yk && yj < C / 2 ? ' far' : ''}" style="top:${rowY(k)}">${inline(n)}</span>` : '').join('');
  const sv = (b.streetsV || []).map((n, j) => n ? `<span class="st v${j === yj && yk < Rn / 2 ? ' far' : ''}" style="left:${colX(j)}">${inline(n)}</span>` : '').join('');
  const you = b.you ? `<span class="you${yj >= C / 2 ? ' rt' : ''}" style="left:${colX(yj)};top:${rowY(yk)}"><i></i><em>${ctx.showEn ? 'You are here' : 'Usted está aquí'}</em></span>` : '';
  return { body: `<div class="map" style="--C:${C};--H:${H}mm;--G:${G}mm">${b.blocks.flat().map(cell).join('')}${sh}${sv}${you}</div>` };
};

/* auto blocks */
function pickBeyond(ctx) { const all = ctx.L.beyond || []; const k = (ctx.mod.n || 1) - 1; return [0, 1, 2].map(i => all[(k * 3 + i) % all.length]).filter(Boolean); }
R.alpha = (b) => ({ body: `<div style="display:grid;grid-template-columns:repeat(${b.cols || 9},1fr);gap:4px">${b.items.map(([l, n]) => `<div style="border:1px solid var(--line);border-radius:4px;text-align:center;padding:3px 2px 4px"><div style="font:400 19px/1.1 var(--ff-h);color:var(--sc)">${esc(l)}</div><div style="font-size:11px;font-weight:500">${inline(n)}</div>${say(n)}</div>`).join('')}</div>` });
R.recall = (b, ctx) => {
  if (!b.items.length) return { body: '<div class="muted">—</div>' };
  const ans = [];
  const body = `<div class="rgrid">${b.items.map((it, i) => { const g = gapText(clarify(it.p, ctx), ctx); ans.push(...g.ans); return `<div class="ri"><span class="rn">${i + 1}</span><span class="rp">${g.html}</span>${it.src ? `<span class="src">${esc(it.src)}</span>` : ''}</div>`; }).join('')}</div>`;
  return { body, key: kList(b.items.map(it => [...it.p.matchAll(/\[([^\]]+)\]/g)].map(m => `<b>${esc(plain(m[1].split('|')[0]))}</b>`).join(' / '))) };
};
R.vocabtest = (b, ctx) => {
  let items = b.items;
  if (!items) {
    const cur = shuffle(ctx.vocab.filter(v => v[1]), ctx.sid + 'vt').slice(0, b.n ?? 8);
    const prev = shuffle(ctx.prevVocab || [], ctx.sid + 'vp').slice(0, b.prev ?? 4);
    items = [...cur, ...prev].map(v => ({ p: `${v[2] || ''} <i>${esc(v[1])}</i>`, a: v[0] }));
  }
  return listBlock({ items, cols: b.cols ?? 2 }, ctx, it => `${it.p} → ${blank(it.a, ctx, { w: 16 })}`, it => `<b>${esc(it.a)}</b>`);
};
const conf5 = () => `<span class="conf5">${[1, 2, 3, 4, 5].map(n => `<i>${n}</i>`).join('')}</span>`;
R.cando = (b, ctx) => ({ body: `<div class="cdl"><div class="hd">${ctx.showEn ? 'I can…' : 'Puedo…'}</div><div class="hd">${ctx.showEn ? 'Confidence 1–5' : 'Seguridad 1–5'}</div>${(b.items || ctx.mod.cando || []).map(c => `<div>${inline(c)}</div><div>${conf5()}</div>`).join('')}</div>` });
R.beyond = (b, ctx) => ({ body: `<div class="beyond">${(b.items || pickBeyond(ctx)).map(([t, d]) => `<div><b>${inline(t)}</b>${inline(d)}</div>`).join('')}</div>` });
R.score = (b, ctx) => ({ body: '%%SCORE%%' });

/* listening: each item {s: script, q: question with [gaps] or {a*|b}}; scripts go to the key so a partner can read them */
const answersOf = q => [...q.matchAll(/\[([^\]]+)\]|\{([^}]*\|[^}]*)\}/g)].map(m => m[1] ? plain(m[1].split('|')[0]) : m[2].split('|').find(x => x.trim().endsWith('*')).trim().replace(/\*$/, ''));
R.listen = (b, ctx) => {
  const en = ctx.showEn;
  const note = `<div class="lnote">${iconSvg('headphones')}<span>${en ? 'Listen twice. <b>Digital version:</b> press the speaker icon. <b>On paper:</b> a partner reads each script aloud from the answer key.' : 'Escucha dos veces. <b>Versión digital:</b> pulsa el altavoz. <b>En papel:</b> otra persona lee los textos de las soluciones.'}</span></div>`;
  const r = listBlock(b, ctx, (it, i, ex) => `<span class="trk">${say(it.s)}</span>${(ex ? '<span class="ex-tag">EJ.</span>' : '') + gapText(it.q, ctx, { example: ex }).html}`,
    it => `<span class="muted">“${esc(it.s)}”</span> → ${answersOf(it.q).map(a => `<b>${esc(a)}</b>`).join(' / ')}`, 'listen');
  r.body = note + r.body;
  return r;
};

/* rubric: rows [criterion, descriptor] scored 0–max (self, partner or teacher) */
R.rubric = (b, ctx) => {
  const max = b.max ?? 2, en = ctx.showEn;
  const rows = b.rows.map(([c, d]) => `<tr><td><b>${inline(c)}</b>${d ? `<div class="muted">${inline(d)}</div>` : ''}</td><td class="rs">${Array.from({ length: max + 1 }, (_, k) => `<i>${k}</i>`).join('')}</td></tr>`).join('');
  return { body: `<table class="rule rubric"><tr><th>${en ? 'Criterion' : 'Criterio'}</th><th>${en ? 'Circle' : 'Rodea'} 0–${max}</th></tr>${rows}</table>${b.note ? `<div class="muted" style="margin-top:4px">${inline(b.note)}</div>` : ''}`, points: b.rows.length * max };
};

/* ---------- block wrapper ---------- */
export function renderBlock(b, ctx) {
  if (b.t === 'row') {
    const inner = b.items.map((c, i) => `<div style="flex:${(b.w && b.w[i]) || 1}">${renderBlock(c, ctx)}</div>`).join('');
    return `<div class="row${b.grow ? ' grow-row' : ''}">${inner}</div>`;
  }
  const fn = R[b.t];
  if (!fn) throw new Error(`Unknown block type "${b.t}" in ${ctx.sid}`);
  const def = D[b.t] || ['', '', 'pra'];
  const step = b.step || def[2] || 'pra';
  const numbered = !['rec', 'chk'].includes(step) && b.num !== false && !['tip'].includes(b.t);
  const num = numbered ? ++ctx.n : null;
  const res = fn(b, ctx);
  if (res.raw) return res.raw;
  const title = b.title ?? def[0];
  const te = b.te ?? (b.title ? '' : def[1]);
  const showTe = ctx.showEn && te;
  const icon = b.icon || def[3];
  const stepLbl = { rec: 'Recuerda', dis: 'Descubre', pra: 'Practica', use: 'Úsalo', chk: '¿Lo logré?' }[step];
  const head = b.head === false ? '' : `<div class="bh">${num ? `<span class="num">${num}</span>` : `<span class="ico">${icon ? esc(icon) : '•'}</span>`}<span class="bt">${inline(title)}</span>${showTe ? `<span class="be">${inline(te)}</span>` : ''}${b.points !== false && res.points && ctx.scoring ? `<span class="pts">___ / ${res.points}</span>` : ''}<span class="step">${stepLbl}</span></div>`;
  const instr = b.i ? `<div class="bi">${b.icon2 ? esc(b.icon2) + ' ' : ''}<span>${inline(b.i)}</span>${ctx.showEn && b.ie ? `<span class="en">${inline(b.ie)}</span>` : ''}</div>` : '';
  const solo = b.solo ? `<div class="solo"><b>${ctx.showEn ? 'Solo?' : '¿Sin compañero/a?'}</b> ${inline(b.solo)}</div>` : '';
  const after = b.after && !['read'].includes(b.t) ? `<div style="margin-top:6px">${inline(b.after)}</div>` : '';
  if (res.key && b.key !== false) ctx.keys.push({ num: num ?? (step === 'rec' ? 'R' : '✓'), title: inline(title), html: res.key });
  if (res.points && ctx.scoring && b.points !== false) ctx.points.push({ title: plain(title), pts: res.points });
  const grow = /class="wl[^"]*grow|grow-box/.test(res.body) ? ' has-grow' : '';
  return `<div class="blk s-${step}${b.tint ? ' tint' : ''}${b.cls ? ' ' + b.cls : ''}${b.end ? ' push-end' : ''}${grow}"${b.brk ? ' data-break="1"' : ''}>${head}${instr}${res.body}${after}${solo}</div>`;
}

/* ---------- sheet ---------- */
export const KINDS = {
  palabras: ['Palabras', 'Words', '🖼️'], descubre: ['Descubre', 'Discover', '🔍'], practica: ['Practica', 'Practice', '✏️'],
  dialogo: ['Diálogo', 'Conversation', '💬'], mundo: ['Mundo real', 'Real world', '🌎'], habla: ['Habla', 'Speak', '🗣️'],
  hablaescribe: ['Habla y escribe', 'Speak & write', '🗣️'], escribe: ['Escribe', 'Write', '✍️'], cultura: ['Cultura', 'Culture', '🎭'],
  juego: ['Juego', 'Game', '🎲'], repaso: ['Repaso', 'Review', '🏆'],
  entry: ['Prueba de nivel', 'Entry check', '🧭'], check: ['Control', 'Checkpoint', '📍'], examA: ['Examen A', 'Level exam: reading, listening & writing', '🎓'], examB: ['Examen B', 'Level exam: speaking', '🎤'],
};

export function renderSheet(sh, ctx) {
  ctx.n = 0; ctx.keys = []; ctx.points = []; ctx.blanks = 0;
  ctx.scoring = !!sh.scoring;
  const blocks = [];
  if (sh.recall) blocks.push(renderBlock({ t: 'recall', step: 'rec', title: 'Recuerda', te: ctx.showEn ? '2-minute warm-up from earlier sheets · no peeking!' : 'Calentamiento de 2 minutos · ¡sin mirar!', icon: '🔁', items: sh.recall, cls: 'recall tint' }, ctx));
  for (const b of sh.blocks) blocks.push(renderBlock(b, ctx));
  if (sh.exit) blocks.push(renderExit(sh, ctx));
  let html = blocks.join('\n');
  if (ctx.scoring) {
    const total = ctx.points.reduce((s, p) => s + p.pts, 0);
    const pass = Math.ceil(total * 0.8);
    const mid = Math.ceil(total * 0.6);
    const en = ctx.showEn;
    const redo = esc(sh.redo || (en ? 'sheets 2 and 3' : 'las hojas 2 y 3'));
    const lbl = en ? ['Mastered', 'Nearly there', 'Review'] : ['Dominado', 'Casi', 'Repasa'];
    html = html.replace('%%SCORE%%', `<div class="score">${ctx.points.map((p, i) => `<div class="sb">${i + 1}. ${esc(p.title)} <span></span>/ ${p.pts}</div>`).join('')}<div class="sb tot">TOTAL <span></span>/ ${total}</div></div><div class="bands">${sh.bands
      ? `<div class="band g"><b>${pass}–${total} · ${sh.bands[0][0] || lbl[0]}</b>${inline(sh.bands[0][1])}</div><div class="band a"><b>${mid}–${pass - 1} · ${sh.bands[1][0] || lbl[1]}</b>${inline(sh.bands[1][1])}</div><div class="band r"><b>0–${mid - 1} · ${sh.bands[2][0] || lbl[2]}</b>${inline(sh.bands[2][1])}</div>`
      : en
      ? `<div class="band g"><b>${pass}–${total} · Mastered</b>Move on to the next module.</div><div class="band a"><b>${mid}–${pass - 1} · Nearly there</b>Redo the blocks where you lost points, then move on.</div><div class="band r"><b>0–${mid - 1} · Review</b>Redo ${redo}; retry this review in 2 days.</div>`
      : `<div class="band g"><b>${pass}–${total} · Dominado</b>Pasa al siguiente módulo.</div><div class="band a"><b>${mid}–${pass - 1} · Casi</b>Repite los bloques con errores y sigue.</div><div class="band r"><b>0–${mid - 1} · Repasa</b>Repite ${redo} y vuelve a intentarlo en 2 días.</div>`}</div>`);
  }
  return { html, keys: ctx.keys };
}

function renderExit(sh, ctx) {
  const items = sh.exit.items.slice(0, 3);
  const ans = [];
  const lis = items.map(it => { const g = gapText(clarify(it, ctx), ctx); ans.push(g.ans.map(a => `<b>${esc(a)}</b>`).join(' / ')); return `<li>${g.html}</li>`; }).join('');
  ctx.keys.push({ num: '✓', title: '¿Lo logré?', html: kList(ans) });
  const en = ctx.showEn;
  return `<div class="blk s-chk push-end exitblk"><div class="bh"><span class="ico">✅</span><span class="bt">¿Lo logré?</span>${en ? '<span class="be">Exit check · 3 questions, no notes</span>' : '<span class="be">3 preguntas, sin mirar</span>'}<span class="step">1 min</span></div><div class="exit"><div><ol class="items${items.every(i => plain(i).length < 26) ? ' c3' : ' c2'}">${lis}</ol><div class="cando"><b>${en ? 'Can do:' : 'Ya puedo:'}</b> ${inline(sh.exit.cando)}</div></div><div class="selfck"><div class="sline">${en ? 'Score' : 'Puntos'} <span></span> / 3</div><div class="sline cf">${en ? 'Confidence' : 'Seguridad'} ${conf5()}</div></div></div></div>`;
}
