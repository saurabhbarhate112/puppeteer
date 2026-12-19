import { ENGINE } from './paths.mjs';
import { emojiToHtml } from './icons.mjs';
export { ENGINE };

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function hash(s) {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return h >>> 0;
}
export function rng(seed) {
  let a = typeof seed === 'string' ? hash(seed) : seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle(arr, seed) {
  const r = rng(String(seed)); const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** shuffle so that (for n>1) no element stays in its original place when possible */
export function derange(arr, seed) {
  if (arr.length < 2) return arr.slice();
  for (let k = 0; k < 40; k++) {
    const idx = shuffle(arr.map((_, i) => i), seed + ':' + k);
    if (idx.every((v, i) => v !== i)) return idx.map(i => arr[i]);
  }
  return [...arr.slice(1), arr[0]];
}
export const letters = 'abcdefghijklmnopqrstuvwxyz';

/* ---------- emoji → line icons / flags ---------- */
export const EMO = /(\p{RI}\p{RI}|(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)\p{EMod}?(?:\u200D(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F?)\p{EMod}?)*)/gu;
/** replace emoji in text nodes (never inside tags/attributes) */
export function emojify(html) {
  return html.split(/(<[^>]*>)/).map(part => part.startsWith('<') ? part : part.replace(EMO, m => emojiToHtml(m))).join('');
}
/** remove emoji from running prose (dialogues, chats, reading texts, tips) */
export const noEmoji = s => String(s ?? '').replace(EMO, '').replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?;:)])/g, '$1').trim();

/* ---------- inline markup ----------
  **bold**  *italic*  ==target== (hidden highlight, shown in key)  ^^ending^^ (coloured ending)
  ((English gloss))  el/la articles coloured when written as {el} {la}
*/
export function inline(s) {
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
    .replace(/==(.+?)==/g, '<span class="tg">$1</span>')
    .replace(/\^\^(.+?)\^\^/g, '<span class="end">$1</span>')
    .replace(/\(\((.+?)\)\)/g, '<span class="en">($1)</span>')
    .replace(/\{(el|la|los|las|un|una)\}/g, (m, a) => `<span class="${/^(el|los|un)$/.test(a) ? 'el' : 'la'}">${a}</span>`)
    .replace(/\n/g, '<br>');
  return h;
}

/** strip markup → plain text (for answers / speech) */
export const plain = s => String(s ?? '').replace(/\*\*|==|\^\^/g, '').replace(/\(\((.+?)\)\)/g, '').replace(/\{(el|la|los|las|un|una)\}/g, '$1').replace(/\*/g, '').trim();

/** colour a Spanish noun phrase by article */
export function artColor(w) {
  const m = /^(el|la|los|las|un|una|unos|unas)\s+(.*)$/i.exec(w);
  if (!m) return esc(w);
  const cls = /^(el|los|un|unos)$/i.test(m[1]) ? 'el' : 'la';
  return `<span class="${cls}">${esc(m[1])}</span> ${esc(m[2])}`;
}

export const stripAccents = s => s.normalize('NFD').replace(/[\u0300-\u0302\u0304-\u036f]/g, '').normalize('NFC');
/** uppercase for puzzles: keep Ñ, drop other accents, remove spaces/punctuation */
export function puzzleWord(w) {
  const noArt = w.replace(/^(el|la|los|las|un|una)\s+/i, '');
  return noArt.toUpperCase().replace(/Ñ/g, '\u0001').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0001/g, 'Ñ').replace(/[^A-ZÑ]/g, '');
}
