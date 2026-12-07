import { toast, state } from './ui.js';
export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'spendwise' }, body: body === undefined ? undefined : JSON.stringify({ today: state.today, ...body }) });
  } catch { throw new ApiError('Network error — check your connection', 0); }
  let data = {}; try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    if (res.status === 401 && path !== '/login' && path !== '/session') { location.reload(); }
    throw new ApiError(data.error || 'Request failed', res.status);
  }
  return data;
}
export const get = (p) => api('GET', p + (p.includes('?') ? '&' : '?') + 'today=' + state.today);
export const post = (p, b = {}) => api('POST', p, b);
export const del = (p) => api('DELETE', p);
export const put = (p, b) => api('PUT', p, b);
/** run an action, show errors as a toast, resolve to undefined on failure */
export async function attempt(fn, okMsg) {
  try { const r = await fn(); okMsg && toast(okMsg); return r ?? true; } catch (e) { toast(e.message, { kind: 'err' }); return undefined; }
}
