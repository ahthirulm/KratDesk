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

// ---- line icons (24x24, stroke=currentColor). Consistent across platforms, unlike emoji.
const IC = {
  home: ['M3 11l9-8 9 8', 'M5 10v10h5v-6h4v6h5V10'], list: ['M8 6h12M8 12h12M8 18h12', 'M4 6h.01M4 12h.01M4 18h.01'],
  calendar: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M3 10h18M8 3v4M16 3v4'],
  chart: ['M5 20V10M12 20V4M19 20v-7'], bank: ['M3 10l9-6 9 6', 'M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 12h.01'],
  users: ['M16 20v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1', 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M20 20v-1a4 4 0 0 0-3-3.8', 'M16 4.2a3.5 3.5 0 0 1 0 6.6'],
  swap: ['M7 7h13l-3-3', 'M17 17H4l3 3'], sliders: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 7m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0', 'M9 17m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9 12l2 2 4-4'], menu: ['M4 7h16M4 12h16M4 17h16'], plus: ['M12 5v14M5 12h14'],
  sparkle: ['M12 3c.7 4.6 2.4 6.3 7 7-4.6.7-6.3 2.4-7 7-.7-4.6-2.4-6.3-7-7 4.6-.7 6.3-2.4 7-7z', 'M19 16c.3 1.8 1 2.5 2.8 2.8-1.8.3-2.5 1-2.8 2.8-.3-1.8-1-2.5-2.8-2.8 1.8-.3 2.5-1 2.8-2.8z'],
  wallet: ['M3 7a2 2 0 0 1 2-2h12v4', 'M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2z', 'M16 14.5h.01'],
  refresh: ['M20 11a8 8 0 0 0-14.9-3M4 4v4h4', 'M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4'], bell: ['M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z', 'M10 20a2 2 0 0 0 4 0'], plane: ['M3 13l18-9-6 17-3-7z', 'M12 14l9-10'], camera: ['M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z', 'M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'], upload: ['M12 16V4M6 10l6-6 6 6', 'M4 20h16'],
  down: ['M12 4v14M6 12l6 6 6-6'], trend: ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'], moon: ['M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z'], logout: ['M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5', 'M16 8l4 4-4 4M20 12H9'],
};
export function icon(name, size = 20) {
  const s = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'ic' });
  for (const d of IC[name] || IC.list) s.append(svg('path', { d })); return s;
}
export const skeleton = () => h('div', { class: 'skel-page', 'aria-busy': 'true' }, h('div', { class: 'skel h1' }), h('div', { class: 'grid g4 keep2' }, [1, 2, 3, 4].map(() => h('div', { class: 'skel card-s' }))), h('div', { class: 'grid g21', style: { marginTop: '16px' } }, h('div', { class: 'skel card-l' }), h('div', { class: 'skel card-l' })));
