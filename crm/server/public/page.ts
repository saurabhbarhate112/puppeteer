/** Small server-rendered pages for people outside the company: forms, bookings, quotes and the customer portal. */
import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { exactMoney, date as fmtDate, dateTime } from '../../shared/format.ts';
import { ACCENTS } from '../features/pdf.ts';
import { escapeHtml, formatOptions } from '../core/merge.ts';
import { org } from '../core/settings.ts';

export class Safe { s: string; constructor(s: string) { this.s = s; } toString() { return this.s; } }
export const raw = (s: string) => new Safe(s);
const put = (v: any): string => (v === null || v === undefined || v === false ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : escapeHtml(v));
/** Template tag that escapes everything interpolated into it. */
export const h = (t: TemplateStringsArray, ...v: any[]): Safe => new Safe(t.reduce((out, s, i) => out + s + (i < v.length ? put(v[i]) : ''), ''));
export const lines = (s: string) => raw(escapeHtml(s).replace(/\n/g, '<br>'));
export const cash = (v: any, currency: string) => exactMoney(Number(v) || 0, currency, formatOptions());
export const day = (v: any) => (v ? fmtDate(v, formatOptions()) : '');
export const moment = (v: any) => (v ? dateTime(v, formatOptions()) : '');

const CSS = (accent: string) => `
:root{--a:${accent};--ink:#17201c;--mute:#5c6963;--line:#dfe5e2;--bg:#f4f6f5;--card:#fff;--bad:#b3261e;--ok:#1f6b52}
@media(prefers-color-scheme:dark){html.auto{--ink:#e9efec;--mute:#9aa8a1;--line:#2c3632;--bg:#0f1412;--card:#171d1a;--bad:#ff8a80;--ok:#7fd0b0}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:620px;margin:0 auto;padding:40px 20px 64px}main.wide{max-width:960px}.embed{background:transparent}.embed main{padding:4px;max-width:none}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px;margin-bottom:18px}.embed .card{border:0;padding:12px;margin:0}
h1{font-size:24px;line-height:1.25;margin:0 0 8px;letter-spacing:-.015em;text-wrap:balance}h2{font-size:17px;margin:0 0 12px}p{margin:0 0 14px}.mute{color:var(--mute)}.small{font-size:13px}
.brand{font-weight:650;margin-bottom:18px;display:flex;justify-content:space-between;gap:16px;align-items:center;flex-wrap:wrap}.brand img{max-height:40px;max-width:180px;display:block}
label{display:block;font-weight:550;margin:0 0 5px;font-size:14px}.f{margin-bottom:16px}.req::after{content:" *";color:var(--bad)}
input,select,textarea{width:100%;font:inherit;color:inherit;background:var(--card);border:1px solid #b9c4be;border-radius:8px;padding:9px 11px;min-height:42px}textarea{min-height:110px;resize:vertical}
input[type=checkbox],input[type=radio]{width:18px;min-height:18px;height:18px;margin:0 8px 0 0;vertical-align:-4px;accent-color:var(--a)}label.c{font-weight:400;margin:6px 0}
:focus-visible{outline:2px solid var(--a);outline-offset:2px}.err{color:var(--bad);font-size:13px;margin-top:4px}.alert{border:1px solid var(--bad);color:var(--bad);border-radius:8px;padding:10px 14px;margin-bottom:16px}.good{border-color:var(--ok);color:var(--ok)}
button,.btn{font:inherit;font-weight:600;border:1px solid var(--a);background:var(--a);color:#fff;border-radius:8px;padding:10px 18px;min-height:42px;cursor:pointer;text-decoration:none;display:inline-block}button.alt,.btn.alt{background:transparent;color:var(--ink);border-color:#b9c4be}button:disabled{opacity:.5;cursor:default}
a{color:var(--a)}@media(prefers-color-scheme:dark){html.auto a:not(.btn){color:#8fd6b8}}.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.grow{flex:1;min-width:180px}.hp{position:absolute;left:-9999px;height:1px;width:1px;overflow:hidden}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th{font-size:13px;color:var(--mute);text-align:left;font-weight:550;padding:6px 10px 6px 0;border-bottom:1px solid var(--line)}td{padding:10px 10px 10px 0;border-bottom:1px solid var(--line);vertical-align:top}.r{text-align:right;padding-right:0}.scroll{overflow-x:auto}
.tag{display:inline-block;border:1px solid var(--line);border-radius:99px;padding:1px 10px;font-size:13px;white-space:nowrap}.sum td{border:0;padding:4px 0}.sum tr.t td{font-weight:650;font-size:17px;border-top:1px solid var(--line);padding-top:10px}
nav{display:flex;gap:18px;flex-wrap:wrap;margin-bottom:18px}nav a{color:var(--mute);text-decoration:none;font-weight:550;padding:4px 0}nav a.on{color:var(--ink);border-bottom:2px solid var(--a)}
.days{display:grid;grid-template-columns:repeat(auto-fill,minmax(82px,1fr));gap:8px;margin-bottom:18px}.slots{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}.pick{background:var(--card);color:var(--ink);border:1px solid #b9c4be;font-weight:550;padding:8px;min-height:44px}.pick[aria-pressed=true]{background:var(--a);color:#fff;border-color:var(--a)}
.msg{border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:10px}.msg.me{background:var(--bg)}@media(max-width:560px){main{padding:20px 14px 48px}.card{padding:20px}}`;

export interface PageOpts { title: string; body: Safe; embed?: boolean; wide?: boolean; script?: string; accent?: string; status?: number; /** Follow the visitor's dark mode. */ auto?: boolean; brand?: Safe | false }
export function page(req: FastifyRequest, reply: FastifyReply, o: PageOpts): FastifyReply {
  const nonce = crypto.randomBytes(16).toString('base64');
  const g = org();
  const accent = ACCENTS[o.accent ?? g.accent] ?? ACCENTS.navy;
  reply.header('content-security-policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors ${o.embed ? '*' : "'none'"}`);
  if (o.embed) reply.header('x-frame-options', ''); else reply.header('x-frame-options', 'DENY');
  reply.header('cache-control', 'no-store').type('text/html; charset=utf-8').code(o.status ?? 200);
  const brand = o.brand === false || o.embed ? '' : (o.brand ?? h`<div class="brand"><span>${g.logoFileId ? raw(`<img src="/logo" alt="${escapeHtml(g.company)}">`) : g.company}</span></div>`);
  const html = h`<!doctype html><html lang="en" class="${o.auto === false ? '' : 'auto'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${o.title}</title><style nonce="${nonce}">${raw(CSS(accent))}</style></head><body class="${o.embed ? 'embed' : ''}"><main class="${o.wide ? 'wide' : ''}">${brand}${o.body}</main>${o.script || o.embed ? raw(`<script nonce="${nonce}">${o.script ?? ''}${o.embed ? ';(function(){var s=function(){parent.postMessage({hearthHeight:document.documentElement.scrollHeight},"*")};s();new ResizeObserver(s).observe(document.body)})()' : ''}</script>`) : ''}</body></html>`;
  void req;
  return reply.send(html.s);
}
export const message = (req: FastifyRequest, reply: FastifyReply, title: string, text: string, x: Partial<PageOpts> = {}) => page(req, reply, { title, body: h`<div class="card"><h1>${title}</h1><p class="mute">${text}</p></div>`, ...x });
