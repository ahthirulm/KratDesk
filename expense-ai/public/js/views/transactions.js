import { h, state, money, field, input, relDay, catMeta, modal, toast, categorySelect, currencySelect, accountSelect, empty, confirmBox, clear, spinner } from '../ui.js';
import { get, post, put, del, attempt } from '../api.js';
import { refresh } from '../main.js';
import { importModal } from './import.js';

export function txRow(x, onclick) {
  const m = catMeta(x.category); const ic = h('div', { class: 'ic' }, m.icon); ic.style.background = m.color + '26';
  const acc = state.accounts.find((a) => a.id === x.account_id);
  return h('div', { class: 'item click', onclick, tabindex: 0, onkeydown: (e) => e.key === 'Enter' && onclick() }, ic,
    h('div', { class: 'grow' }, h('div', { class: 't' }, x.title), h('div', { class: 's' }, `${relDay(x.date)} · ${x.category}${acc ? ' · ' + acc.name : ''}`, x.source === 'recurring' && ' · 🔁')),
    h('div', { class: 'amt ' + (x.kind === 'income' ? 'pos' : '') }, (x.kind === 'income' ? '+' : '') + money(x.amount, x.currency), x.currency !== state.user.base_currency && h('small', {}, '≈ ' + money(Math.round(x.amount / state.rates[x.currency] * state.rates[state.user.base_currency]), state.user.base_currency))));
}

export function editExpenseModal(x, done) {
  const isNew = !x?.id; x = x || { kind: 'expense', currency: state.trip?.currency || state.user.base_currency, date: state.today, category: 'Other', amount: 0, title: '' };
  let kind = x.kind;
  const title = input({ value: x.title, maxlength: 120, placeholder: 'e.g. Shoes' }), amount = input({ type: 'number', step: '0.01', min: '0', value: x.amount ? x.amount / 100 : '', inputmode: 'decimal' });
  const cur = currencySelect(x.currency), date = input({ type: 'date', value: x.date }), note = input({ value: x.note || '', maxlength: 500 });
  let cat = categorySelect(x.category, kind); const catWrap = h('div', {}, cat); const acc = accountSelect(x.account_id);
  const seg = h('div', { class: 'seg', style: { marginBottom: '12px' } }, ['expense', 'income'].map((k) => h('button', { type: 'button', class: kind === k ? 'on' : '', onclick: (e) => {
    kind = k; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.target)); cat = categorySelect(kind === 'income' ? 'Other Income' : 'Other', kind); clear(catWrap).append(cat);
  } }, k === 'expense' ? 'Expense' : 'Income')));
  const body = () => ({ title: title.value, amount: amount.value, currency: cur.value, date: date.value, category: cat.value, note: note.value, kind, account_id: acc.value || null });
  const m = modal(isNew ? 'Add transaction' : 'Edit transaction', h('form', { onsubmit: async (e) => {
    e.preventDefault(); const r = await attempt(() => (isNew ? post('/expenses', body()) : put('/expenses/' + x.id, body())), 'Saved'); if (r) { m.close(); (done || refresh)(); }
  } }, seg, h('div', { class: 'fgrid' }, h('div', { class: 'full' }, field('Title', title)), field('Amount', amount), field('Currency', cur), field('Date', date), field('Category', catWrap), field('Account', acc), field('Note', note)),
    h('div', { class: 'row between' }, !isNew ? h('button', { type: 'button', class: 'btn danger', onclick: async () => { if (await confirmBox('Delete this transaction?')) { await attempt(() => del('/expenses/' + x.id), 'Deleted'); m.close(); (done || refresh)(); } } }, 'Delete') : h('span'),
      h('button', { class: 'btn primary', type: 'submit' }, 'Save'))));
}

export async function render() {
  const root = h('div', {}); let q = '', cat = '', acc = '', from = '', to = '', offset = 0;
  const list = h('div', { class: 'card' }); const more = h('button', { class: 'btn ghost', style: { margin: '12px auto 0' } }, 'Load more');
  let lastDay = '';
  const load = async (reset) => {
    if (reset) { offset = 0; lastDay = ''; clear(list).append(spinner()); }
    const qs = new URLSearchParams({ limit: 50, offset, ...(q && { q }), ...(cat && { category: cat }), ...(acc && { account: acc }), ...(from && { from }), ...(to && { to }) });
    const r = await attempt(() => get('/expenses?' + qs)); if (!r) return; if (reset) clear(list);
    if (reset && !r.items.length) list.append(empty('🔎', 'No transactions', q || cat ? 'Nothing matches your filters.' : 'Use the AI bar on Home or add one manually.'));
    for (const x of r.items) { if (x.date !== lastDay) { lastDay = x.date; list.append(h('div', { class: 'day-h' }, relDay(x.date))); } list.append(txRow(x, () => editExpenseModal(x, () => load(true)))); }
    more.remove(); offset += r.items.length; if (r.more) list.append(more);
  };
  more.onclick = () => load(false);
  let t; const search = h('input', { type: 'search', placeholder: 'Search…', oninput: (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; load(true); }, 250); } });
  const catSel = h('select', { onchange: (e) => { cat = e.target.value; load(true); } }, h('option', { value: '' }, 'All categories'), state.cats.map((c) => h('option', { value: c.name }, `${c.icon} ${c.name}`)));
  const accSel = h('select', { onchange: (e) => { acc = e.target.value; load(true); } }, h('option', { value: '' }, 'All accounts'), state.accounts.map((a) => h('option', { value: a.id }, a.name)));
  root.append(h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Transactions'), h('p', {}, 'Everything you have recorded. Only you can see this.')),
    h('div', { class: 'row gap' }, h('button', { class: 'btn', onclick: () => importModal(() => load(true)) }, '⬆ Import CSV'), h('button', { class: 'btn primary', onclick: () => editExpenseModal(null, () => load(true)) }, '＋ Add'))),
    h('div', { class: 'toolbar' }, search, catSel, accSel, h('input', { type: 'date', 'aria-label': 'From', onchange: (e) => { from = e.target.value; load(true); } }), h('input', { type: 'date', 'aria-label': 'To', onchange: (e) => { to = e.target.value; load(true); } })), list);
  load(true); return root;
}
