/** Everything the browser says to the server goes through here. */
export class ApiError extends Error {
  status: number; fields: Record<string, string>; data: any;
  constructor(status: number, message: string, fields: Record<string, string> = {}, data: any = undefined) { super(message); this.status = status; this.fields = fields ?? {}; this.data = data; }
}
let onSignedOut: () => void = () => {};
export const whenSignedOut = (fn: () => void) => { onSignedOut = fn; };

async function call<T>(method: string, path: string, body?: any, o: { signal?: AbortSignal; background?: boolean; form?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-crm': '1' };
  if (o.background) headers['x-background'] = '1';
  if (o.form) headers['x-form'] = '1';
  const raw = body instanceof FormData;
  if (body !== undefined && !raw) headers['content-type'] = 'application/json';
  let r: Response;
  try { r = await fetch('/api' + path, { method, headers, body: body === undefined ? undefined : raw ? body : JSON.stringify(body), signal: o.signal, credentials: 'same-origin' }); }
  catch (e: any) { if (e?.name === 'AbortError') throw e; throw new ApiError(0, 'The CRM cannot be reached. Check that it is running, then try again.'); }
  const isJson = (r.headers.get('content-type') ?? '').includes('json');
  if (r.ok) return (r.status === 204 ? undefined : isJson ? await r.json() : await r.text()) as T;
  const e = isJson ? await r.json().catch(() => ({})) : {};
  if (r.status === 401 && !/^\/(login|boot|me\/|setup)/.test(path)) onSignedOut();
  throw new ApiError(r.status, e.error ?? `Something went wrong (${r.status})`, e.fields, e.data);
}
export const api = {
  get: <T = any>(path: string, signal?: AbortSignal) => call<T>('GET', path, undefined, { signal }),
  peek: <T = any>(path: string) => call<T>('GET', path, undefined, { background: true }),
  post: <T = any>(path: string, body: any = {}, o?: { signal?: AbortSignal; form?: boolean }) => call<T>('POST', path, body, o),
  put: <T = any>(path: string, body: any = {}) => call<T>('PUT', path, body),
  patch: <T = any>(path: string, body: any = {}, o?: { form?: boolean }) => call<T>('PATCH', path, body, o),
  del: <T = any>(path: string, body?: any) => call<T>('DELETE', path, body),
};
/** Upload with progress. */
export function upload<T = any>(path: string, files: File[] | File, fields: Record<string, string> = {}, onProgress?: (share: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    for (const x of Array.isArray(files) ? files : [files]) f.append('file', x, x.name);
    const x = new XMLHttpRequest();
    x.open('POST', '/api' + path);
    x.setRequestHeader('x-crm', '1');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onerror = () => reject(new ApiError(0, 'The upload was interrupted. Try again.'));
    x.onload = () => {
      let d: any = {};
      try { d = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status < 300) resolve(d); else reject(new ApiError(x.status, d.error ?? 'The upload failed', d.fields, d.data));
    };
    x.send(f);
  });
}
/** Download a file the server creates from a POST. */
export async function download(path: string, body?: any, method = 'POST'): Promise<void> {
  const r = await fetch('/api' + path, { method, headers: { 'x-crm': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
  if (!r.ok) { const e = await r.json().catch(() => ({})); throw new ApiError(r.status, e.error ?? 'The download failed', e.fields, e.data); }
  const cd = r.headers.get('content-disposition') ?? '';
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? /filename="([^"]+)"/.exec(cd)?.[1] ?? 'download');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
export const qs = (o: Record<string, any>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? '?' + s : ''; };
