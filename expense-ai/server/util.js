export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (m) => new HttpError(400, m);
export const forbidden = (m = 'Not allowed') => new HttpError(403, m);
export const notFound = (m = 'Not found') => new HttpError(404, m);

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow, noarchive', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', ...headers } });

export const uid = () => crypto.randomUUID();
export const now = () => Date.now();

export function str(v, name, { min = 0, max = 200, optional = false } = {}) {
  if (v == null || v === '') { if (optional) return null; if (min === 0) return ''; throw bad(`${name} is required`); }
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const s = v.trim().replace(/[\u0000-\u001f\u007f]/g, ' ');
  if (s.length < min) throw bad(`${name} is required`);
  if (s.length > max) throw bad(`${name} is too long`);
  return s;
}
export function amountMinor(v, name = 'amount') {
  const n = Math.round(Number(v) * 100);
  if (!Number.isFinite(n) || n <= 0 || n > 1e13) throw bad(`Enter a valid ${name}`);
  return n;
}
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
