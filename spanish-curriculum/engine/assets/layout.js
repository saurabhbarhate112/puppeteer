/* ¡Practica! — pagination + interactivity (runs in browser and in the PDF renderer) */
(function () {
  const LINE = 27; // px per writing line
  const report = [];

  function mk(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }

  function layoutSheet(sheet) {
    const tpl = sheet.querySelector('.tpl');
    const h1 = tpl.querySelector('.tpl-h1').innerHTML, h2 = tpl.querySelector('.tpl-h2').innerHTML, ft = tpl.querySelector('.tpl-ft').innerHTML;
    const flow = sheet.querySelector('.flow');
    const blocks = [...flow.children];
    let pages = [];
    const cols = sheet.classList.contains('keysheet');
    const over = (el) => cols ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1;
    let overflow = false;
    const paginate = () => {
      pages = []; overflow = false;
      const newPage = (first) => {
        const p = mk(`<div class="page${first ? ' p1' : ''}">${first ? h1 : h2}<div class="pg-body"></div>${ft}</div>`);
        sheet.appendChild(p); pages.push(p); return p.querySelector('.pg-body');
      };
      let body = newPage(true);
      for (const b of blocks) {
        if (b.dataset.break && body.children.length) body = newPage(false);
        body.appendChild(b);
        if (over(body) && body.children.length > 1) {
          body.removeChild(b);
          body = newPage(false);
          body.appendChild(b);
        }
        if (over(body)) overflow = true;
      }
    };
    const maxp = +(sheet.dataset.maxpages || 2);
    // a last page that holds only the exit check is wasteful: compact to pull it back
    const onlyExit = () => { if (cols || pages.length < 2) return false; const kids = [...pages[pages.length - 1].querySelector('.pg-body').children]; return kids.length > 0 && kids.every(k => k.classList.contains('push-end')); };
    const levels = ['', 'tight', 'tighter'];
    const res = [];
    const run = (lvl) => {
      blocks.forEach(b => flow.appendChild(b)); pages.forEach(p => p.remove());
      sheet.classList.remove('tight', 'tighter'); if (lvl) sheet.classList.add(lvl);
      paginate();
      return { lvl, ok: pages.length <= maxp && !overflow, lone: onlyExit() };
    };
    for (const lvl of levels) { const r = run(lvl); res.push(r); if (r.ok && !r.lone) break; }
    const best = res.find(r => r.ok && !r.lone) || res.find(r => r.ok) || res[res.length - 1];
    if (best !== res[res.length - 1]) run(best.lvl);
    // fill free space: writing lines / boxes grow; exit block stays at the bottom
    for (const p of (cols ? [] : pages)) {
      const pb = p.querySelector('.pg-body');
      const grows = [...pb.querySelectorAll('.wl.grow, .grow-box')];
      const free = () => {
        const kids = [...pb.children]; if (!kids.length) return pb.clientHeight;
        const gap = parseFloat(getComputedStyle(pb).rowGap) || 0;
        const used = kids.reduce((s, k) => s + k.getBoundingClientRect().height, 0) + gap * (kids.length - 1);
        return pb.clientHeight - used - 2;
      };
      let f = free();
      if (grows.length && f > LINE) {
        const lines = grows.filter(g => g.classList.contains('wl'));
        const boxes = grows.filter(g => g.classList.contains('grow-box'));
        if (lines.length) {
          let add = Math.floor(f / LINE);
          let i = 0;
          while (add > 0 && i < 400) {
            const g = lines[i % lines.length];
            g.appendChild(mk('<div class="ln"></div>'));
            const n = g.querySelectorAll('.ln').length; g.style.setProperty('--n', n);
            const ta = g.querySelector('textarea'); if (ta) ta.rows = n;
            add--; i++;
          }
          while (over(pb)) { const g = lines.find(x => x.querySelectorAll('.ln').length > 1 && x.lastElementChild.classList.contains('ln')); if (!g) break; g.lastElementChild.remove(); g.style.setProperty('--n', g.querySelectorAll('.ln').length); }
        } else if (boxes.length) {
          const per = Math.floor(f / boxes.length);
          boxes.forEach(bx => { bx.style.height = (bx.getBoundingClientRect().height + per - 4) + 'px'; });
        }
        f = free();
      }
      if (p !== pages[pages.length - 1] && f > 135 && window.__facts && window.__facts.length) {
        let h = 0; const key = sheet.dataset.id + pages.indexOf(p); for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
        const fact = mk(`<div class="tip cultura filler"><div class="tt">${(window.__ic || {}).bulb || ''} ¿Sabías que…? <span class="en">${sheet.dataset.en === '1' ? 'Did you know?' : ''}</span></div>${window.__facts[h % window.__facts.length]}</div>`);
        pb.appendChild(fact);
        if (over(pb)) fact.remove(); else f = free();
      }
      if (p !== pages[pages.length - 1] && f > 12 && pb.children.length > 1) {
        const g0 = parseFloat(getComputedStyle(pb).rowGap) || 0;
        let add = Math.min(f / (pb.children.length - 1), 16);
        pb.style.rowGap = (g0 + add) + 'px';
        while (over(pb) && add > 0) { add = Math.max(0, add - 1); pb.style.rowGap = (g0 + add) + 'px'; }
        f = free();
        if (f > 20) pb.querySelectorAll('ol.items').forEach(ol => { ol.style.rowGap = (parseFloat(getComputedStyle(ol).rowGap) + Math.min(6, f / 60)) + 'px'; });
        if (over(pb)) { pb.querySelectorAll('ol.items').forEach(ol => ol.style.rowGap = ''); }
      }
      if (!grows.length && f > 150 && p === pages[pages.length - 1] && sheet.dataset.notes !== '0') {
        const n = Math.floor((f - 70) / LINE);
        if (n >= 3) {
          const note = mk(`<div class="blk s-use notes"><div class="bh"><span class="ico">${(window.__ic || {}).notes || ''}</span><span class="bt">Mis notas</span><span class="be">${sheet.dataset.en === '1' ? 'New words, questions, mistakes to remember' : 'Palabras nuevas, dudas, errores'}</span></div><div class="wl" style="--n:${n}"><textarea rows="${n}"></textarea>${'<div class="ln"></div>'.repeat(n)}</div></div>`);
          const exit = pb.querySelector('.push-end');
          pb.insertBefore(note, exit || null);
          while (over(pb) && note.querySelectorAll('.ln').length > 2) note.querySelector('.ln').remove();
          sheet.dataset.notesLines = note.querySelectorAll('.ln').length;
        }
      }
    }
    pages.forEach((p, i) => { const pn = p.querySelector('.pn'); if (pn) pn.textContent = `${i + 1} / ${pages.length}`; });
    report.push({ id: sheet.dataset.id, pages: pages.length, overflow, tooLong: pages.length > maxp, notes: +(sheet.dataset.notesLines || 0), tight: sheet.classList.contains('tighter') ? 2 : sheet.classList.contains('tight') ? 1 : 0 });
    flow.remove();
  }

  function init() {
    document.querySelectorAll('.sheet').forEach(layoutSheet);
    window.__layout = report;
    window.__layoutDone = true;
    interactive();
  }

  /* ---------- interactivity ---------- */
  function norm(s) { return String(s).toLowerCase().replace(/[¡!¿?.,;:"“”'’()]/g, '').replace(/\s+/g, ' ').trim(); }
  function noAcc(s) { return s.normalize('NFD').replace(/[\u0300-\u0302\u0304-\u036f]/g, ''); }
  function interactive() {
    if (!document.body.classList.contains('web')) return;
    const id = document.body.dataset.sid;
    const inputs = [...document.querySelectorAll('.sheet input, .sheet textarea')];
    const saved = JSON.parse(localStorage.getItem('practica:' + id) || '{}');
    inputs.forEach((el, i) => { if (saved[i] != null) el.value = saved[i]; el.addEventListener('input', () => { saved[i] = el.value; localStorage.setItem('practica:' + id, JSON.stringify(saved)); }); });
    document.querySelectorAll('.sheet .opt').forEach(o => o.addEventListener('click', () => { [...o.parentElement.querySelectorAll('.opt')].filter(x => x.closest('li') === o.closest('li') && Math.abs([...o.parentElement.children].indexOf(x) - [...o.parentElement.children].indexOf(o)) < 6).forEach(x => x.classList.remove('sel')); o.classList.add('sel'); }));
    document.querySelectorAll('.vf span, .conf5 i, .rubric td.rs i').forEach(o => o.addEventListener('click', () => { [...o.parentElement.children].forEach(x => x.classList.remove('sel')); o.classList.add('sel'); }));
    document.querySelectorAll('.say').forEach(btn => btn.addEventListener('click', () => speak(btn.dataset.say)));
    const q = s => document.querySelector(s);
    q('#bt-check') && q('#bt-check').addEventListener('click', check);
    q('#bt-key') && q('#bt-key').addEventListener('click', () => q('.keypanel').classList.add('on'));
    q('.keypanel') && q('.keypanel').addEventListener('click', e => { if (e.target.classList.contains('keypanel') || e.target.id === 'bt-close') q('.keypanel').classList.remove('on'); });
    q('#bt-reset') && q('#bt-reset').addEventListener('click', () => { if (confirm('¿Borrar todas tus respuestas?')) { localStorage.removeItem('practica:' + id); location.reload(); } });
    q('#bt-print') && q('#bt-print').addEventListener('click', () => window.print());
    q('#bt-dys') && q('#bt-dys').addEventListener('click', () => document.body.classList.toggle('dys'));
  }
  function check() {
    let ok = 0, tot = 0;
    document.querySelectorAll('.sheet input[data-a]').forEach(el => {
      const alts = el.dataset.a.split('|').map(norm); const v = norm(el.value);
      el.classList.remove('ok', 'bad', 'near');
      tot++;
      if (!v) return;
      if (alts.includes(v)) { el.classList.add('ok'); ok++; }
      else if (alts.map(noAcc).includes(noAcc(v))) { el.classList.add('near'); el.title = '¡Casi! Revisa las tildes (accents).'; }
      else el.classList.add('bad');
    });
    document.querySelectorAll('.sheet li').forEach(li => {
      const opts = [...li.querySelectorAll(':scope .opt')]; if (!opts.length) return;
      opts.forEach(o => { o.classList.remove('ok', 'bad'); if (o.classList.contains('sel')) { tot++; o.classList.add(o.dataset.ok === '1' ? 'ok' : 'bad'); if (o.dataset.ok === '1') ok++; } });
    });
    document.querySelectorAll('.sheet .vf[data-ok]').forEach(vf => { tot++; const s = vf.querySelector('.sel'); [...vf.children].forEach(x => x.classList.remove('ok', 'bad')); if (s) { const good = s.textContent === vf.dataset.ok; s.classList.add(good ? 'ok' : 'bad'); if (good) ok++; } });
    const r = document.querySelector('#bt-check');
    r.innerHTML = `${ok} / ${tot} correct`; r.classList.add('res');
  }
  let voice = null;
  function speak(t) {
    if (!('speechSynthesis' in window)) return alert('Audio not supported in this browser.');
    const u = new SpeechSynthesisUtterance(t);
    const vs = speechSynthesis.getVoices();
    voice = voice || vs.find(v => /es[-_](MX|US|419)/i.test(v.lang)) || vs.find(v => /^es/i.test(v.lang));
    if (voice) u.voice = voice; u.lang = voice ? voice.lang : 'es-MX'; u.rate = 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
  // load every declared font before measuring (content sits in display:none until paginated)
  const start = () => Promise.all([...document.fonts].map(f => f.load().catch(() => null))).then(() => document.fonts.ready).then(init);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
