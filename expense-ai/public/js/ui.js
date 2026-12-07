// Tiny DOM toolkit. Everything is built with createElement/textContent => no innerHTML, no XSS,
// and no inline styles (strict CSP). Dynamic sizes are applied through the CSSOM.
export const state = { user: null, cats: [], rates: { USD: 1 }, currencies: {}, budgets: [], recurring: [], accounts: [], today: '', pending_loans: 0, ai: true };

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'indeterminate') el[k] = v;
    else if (k === 'data') for (const [dk, dv] of Object.entries(v)) el.dataset[dk] = dv;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids); return el;
}
function add(el, kids) {
  for (const c of kids) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) add(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  add(el, kids); return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

// ---- money / dates
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nf = new Map();
export function money(minor, cur, { compact = false, sign = false } = {}) {
  const key = cur + compact;
  if (!nf.has(key)) { try { nf.set(key, new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, notation: compact ? 'compact' : 'standard', maximumFractionDigits: compact ? 1 : undefined })); } catch { nf.set(key, { format: (n) => `${cur} ${n.toFixed(2)}` }); } }
  const v = minor / 100; const s = nf.get(key).format(Math.abs(v));
  return (v < 0 ? '−' : sign && v > 0 ? '+' : '') + s;
}
export const fmtDate = (s) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const shortDate = (s) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const monthLabel = (m) => new Date(m + '-01T00:00:00').toLocaleDateString(undefined, { month: 'short' });
export const relDay = (s) => { const d = Math.round((Date.parse(s) - Date.parse(state.today)) / 864e5); return d === 0 ? 'Today' : d === -1 ? 'Yesterday' : d === 1 ? 'Tomorrow' : fmtDate(s); };
export const catMeta = (name) => state.cats.find((c) => c.name === name) || { icon: '🏷️', color: '#94a3b8', name };
export const monthStart = (d = state.today) => d.slice(0, 8) + '01';
export const monthEnd = (d = state.today) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

// ---- toast / modal
let toastBox;
export function toast(msg, { kind = 'ok', action, ms = 5000 } = {}) {
  if (!toastBox) { toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = h('div', { class: 'toast ' + kind }, h('span', {}, msg), action && h('button', { class: 'link', onclick: () => { action.fn(); t.remove(); } }, action.label));
  toastBox.append(t); setTimeout(() => t.remove(), ms); return t;
}
export function modal(title, body, { wide = false } = {}) {
  const close = () => { back.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => e.key === 'Escape' && close();
  const back = h('div', { class: 'backdrop', onmousedown: (e) => e.target === back && close() },
    h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h3', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')), body));
  document.addEventListener('keydown', esc); document.body.append(back);
  const f = back.querySelector('input,select,textarea'); f && setTimeout(() => f.focus(), 30);
  return { close, el: back };
}
export const confirmBox = (msg, label = 'Delete') => new Promise((res) => {
  const m = modal('Are you sure?', h('div', {}, h('p', { class: 'muted' }, msg), h('div', { class: 'row end gap' },
    h('button', { class: 'btn ghost', onclick: () => { m.close(); res(false); } }, 'Cancel'), h('button', { class: 'btn danger', onclick: () => { m.close(); res(true); } }, label))));
});
export function secretBox(title, lines) {
  const m = modal(title, h('div', {}, h('p', { class: 'muted' }, 'Shown once. Share it privately — the person must change it at first sign-in.'),
    ...lines.map(([k, v]) => h('div', { class: 'secret' }, h('span', { class: 'muted' }, k), h('code', {}, v))),
    h('div', { class: 'row end gap' }, h('button', { class: 'btn', onclick: () => navigator.clipboard?.writeText(lines.map(([k, v]) => `${k}: ${v}`).join('\n')).then(() => toast('Copied')) }, 'Copy'),
      h('button', { class: 'btn primary', onclick: () => m.close() }, 'Done'))));
}

// ---- form helpers
export const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { class: 'lbl' }, label), input, hint && h('small', { class: 'muted' }, hint));
export const input = (props) => h('input', { autocomplete: 'off', ...props });
export function currencySelect(value, onchange) {
  return h('select', { onchange }, Object.entries(state.currencies).map(([c, v]) => h('option', { value: c, selected: c === value }, `${c} — ${v[1]}`)));
}
export function categorySelect(value, kind) {
  const inc = new Set(['Salary', 'Other Income']);
  const list = state.cats.filter((c) => (kind === 'income') === inc.has(c.name) || !kind);
  const names = list.map((c) => c.name); if (value && !names.includes(value)) names.unshift(value);
  return h('select', {}, names.map((n) => h('option', { value: n, selected: n === value }, `${catMeta(n).icon} ${n}`)));
}
export const accountSelect = (value, withNone = true) => h('select', {}, withNone && h('option', { value: '' }, 'No account'), state.accounts.filter((a) => !a.archived).map((a) => h('option', { value: a.id, selected: a.id === value }, `${a.name} (${a.currency})`)));
export const empty = (icon, title, sub, action) => h('div', { class: 'empty' }, h('div', { class: 'empty-i' }, icon), h('b', {}, title), h('p', { class: 'muted' }, sub), action);
export const spinner = () => h('div', { class: 'spin', role: 'progressbar' });
export function avatar(name, size = 32) {
  const a = h('span', { class: 'avatar' }, (name || '?').trim().charAt(0).toUpperCase());
  const hue = [...name].reduce((x, c) => (x * 31 + c.charCodeAt(0)) % 360, 11); a.style.background = `hsl(${hue} 65% 48%)`; a.style.width = a.style.height = size + 'px'; a.style.fontSize = size * 0.45 + 'px'; return a;
}
