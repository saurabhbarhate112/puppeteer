import DOMPurify from 'dompurify';
import { Bold, Braces, Heading, Image, Italic, Link2, List, ListOrdered, Quote, Redo2, RemoveFormatting, Underline, Undo2 } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { ask, Menu, useFieldProps, useLabelled, type MenuItem } from './kit.tsx';

const ALLOW = { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'video', 'audio', 'base', 'meta', 'link', 'title'], FORBID_ATTR: ['id', 'class', 'srcset', 'autofocus', 'name'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|cid:|data:image\/(?:png|jpe?g|gif|webp);|\/|#|\{\{)/i };
export const clean = (html: string) => DOMPurify.sanitize(html ?? '', ALLOW);
/** Someone else's HTML: cleaned, links open in a new tab, and it cannot leave its box. */
export function Html({ html, images = true }: { html: string; images?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const d = new DOMParser().parseFromString(clean(html), 'text/html');
    for (const a of d.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; }
    for (const e of d.querySelectorAll<HTMLElement>('[style]')) if (/position|z-index|url\(/i.test(e.getAttribute('style') ?? '')) { e.style.position = ''; e.style.zIndex = ''; if (!images) e.style.background = ''; }
    if (!images) for (const i of d.querySelectorAll('img')) if (/^https?:/i.test(i.getAttribute('src') ?? '')) i.replaceWith(d.createTextNode(i.alt ? `[${i.alt}]` : ''));
    ref.current?.replaceChildren(...[...d.body.childNodes]);
  }, [html, images]);
  return <div className="html" ref={ref} style={{ overflow: 'auto', position: 'relative', contain: 'content' }} />;
}
/** A small text editor for email. What you see is what is sent. */
export function Editor({ value, onChange, minHeight = 180, merge, label, extra, disabled }: { value: string; onChange: (html: string) => void; minHeight?: number; merge?: MenuItem[]; label?: string; extra?: ReactNode; disabled?: boolean }) {
  const box = useRef<HTMLDivElement>(null), last = useRef<string | null>(null), range = useRef<Range | null>(null), props = useFieldProps(), named = useLabelled(label);
  useEffect(() => { const el = box.current; if (el && value !== last.current) { el.innerHTML = clean(value); last.current = value; } }, [value]);
  const emit = () => { const h = box.current!.innerHTML; const v = /^(\s|<br>|<p><br><\/p>|<div><br><\/div>)*$/.test(h) ? '' : h; last.current = v; onChange(v); };
  const keep = () => { const s = getSelection(); if (s?.rangeCount && box.current?.contains(s.anchorNode)) range.current = s.getRangeAt(0).cloneRange(); };
  const back = () => { box.current?.focus(); const s = getSelection(); if (range.current && s) { s.removeAllRanges(); s.addRange(range.current); } };
  const run = (cmd: string, arg?: string) => { back(); document.execCommand('styleWithCSS', false, 'true'); document.execCommand(cmd, false, arg); keep(); emit(); };
  const link = async () => {
    keep();
    const text = range.current?.toString() ?? '', url = await ask({ title: 'Add a link', yes: 'Add', input: { label: 'Address', placeholder: 'https://', required: true } });
    if (!url) return;
    const u = /^(https?:|mailto:|tel:|\{\{)/i.test(url) ? url : url.includes('@') && !url.includes('/') ? `mailto:${url}` : `https://${url}`;
    if (text) run('createLink', u); else { const a = document.createElement('a'); a.href = u; a.textContent = url; run('insertHTML', a.outerHTML + '&nbsp;'); }
  };
  const picture = async () => { keep(); const url = await ask({ title: 'Add a picture', body: 'The picture must be on the web so that everyone you write to can see it.', yes: 'Add', input: { label: 'Address of the picture', placeholder: 'https://', required: true } }); if (url && /^https?:/i.test(url)) { const i = document.createElement('img'); i.src = url; i.style.maxWidth = '100%'; run('insertHTML', i.outerHTML); } };
  const b = (l: string, icon: ReactNode, fn: () => void) => <button type="button" title={l} aria-label={l} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={fn}>{icon}</button>;
  return (
    <div className="rte">
      <div className="rte-bar" role="toolbar" aria-label="Formatting">
        {b('Bold', <Bold size={15} />, () => run('bold'))}{b('Italic', <Italic size={15} />, () => run('italic'))}{b('Underline', <Underline size={15} />, () => run('underline'))}
        {b('Heading', <Heading size={15} />, () => run('formatBlock', document.queryCommandValue('formatBlock') === 'h3' ? 'p' : 'h3'))}
        {b('List', <List size={15} />, () => run('insertUnorderedList'))}{b('Numbered list', <ListOrdered size={15} />, () => run('insertOrderedList'))}{b('Quote', <Quote size={15} />, () => run('formatBlock', document.queryCommandValue('formatBlock') === 'blockquote' ? 'p' : 'blockquote'))}
        {b('Link', <Link2 size={15} />, link)}{b('Picture', <Image size={15} />, picture)}{b('Clear formatting', <RemoveFormatting size={15} />, () => { run('removeFormat'); run('formatBlock', 'p'); })}{b('Undo', <Undo2 size={15} />, () => run('undo'))}{b('Redo', <Redo2 size={15} />, () => run('redo'))}
        {merge && merge.length > 0 && <Menu align="start" label="Insert a field" button={(p) => <button type="button" {...p} disabled={disabled} onMouseDown={(e) => { keep(); e.preventDefault(); }} style={{ display: 'inline-flex', gap: 5, padding: '0 8px', alignItems: 'center' }}><Braces size={14} />Insert field</button>} items={merge.map((m) => ({ ...m, onClick: m.hint !== undefined && typeof m.hint === 'string' ? () => run('insertText', m.hint as string) : m.onClick }))} />}
        {extra && <><span className="grow" />{extra}</>}
      </div>
      <div {...props} {...named} ref={box} className="rte-body html" role="textbox" aria-multiline aria-label={label ?? ('aria-labelledby' in named ? undefined : 'Text')} contentEditable={!disabled} suppressContentEditableWarning style={{ minHeight }} onInput={emit} onBlur={() => { keep(); }} onKeyUp={keep} onMouseUp={keep}
        onFocus={() => { document.execCommand('defaultParagraphSeparator', false, 'p'); }}
        onPaste={(e) => { const html = e.clipboardData.getData('text/html'); e.preventDefault(); if (html) { const d = document.createElement('div'); d.innerHTML = clean(html); for (const x of d.querySelectorAll<HTMLElement>('[style]')) x.removeAttribute('style'); document.execCommand('insertHTML', false, d.innerHTML); } else document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }} />
    </div>
  );
}
