import { h, state, money, field, input, modal, toast, currencySelect, empty, confirmBox, shortDate, clear } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { refresh, loadState, ensureState } from '../main.js';

const TYPES = { bank: '🏦 Bank', savings: '🐷 Savings', card: '💳 Card', cash: '💵 Cash', wallet: '📱 Wallet' };
const COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#db2777', '#7c3aed', '#475569'];

function accountModal(a) {
  const isNew = !a; a = a || { type: 'bank', currency: state.user.base_currency, opening_balance: 0, color: COLORS[0] };
  const name = input({ value: a.name || '', maxlength: 60, placeholder: 'e.g. Commercial Bank – Savings' }), type = h('select', {}, Object.entries(TYPES).map(([k, v]) => h('option', { value: k, selected: k === a.type }, v)));
  const cur = currencySelect(a.currency); if (!isNew) cur.disabled = true; const bal = input({ type: 'number', step: '0.01', value: a.opening_balance / 100 }); const l4 = input({ value: a.last4 || '', maxlength: 24, inputmode: 'numeric', placeholder: 'e.g. 2106 (add more with commas: 2106, 4321)' }); const lim = input({ type: 'number', step: '0.01', min: '0', value: a.credit_limit ? a.credit_limit / 100 : '', placeholder: 'Cards only' }); const color = input({ type: 'color', value: a.color });
  const m = modal(isNew ? 'New account' : 'Edit account', h('form', { onsubmit: async (e) => { e.preventDefault();
    const r = await attempt(() => post('/accounts', { id: a.id, name: name.value, type: type.value, currency: cur.value, opening_balance: bal.value, credit_limit: lim.value || undefined, last4: l4.value || undefined, color: color.value, archived: a.archived }), 'Saved'); if (r) { m.close(); await loadState(); refresh(); } } },
    h('div', { class: 'fgrid' }, h('div', { class: 'full' }, field('Name', name)), field('Type', type), field('Currency', cur), field('Opening balance', bal, 'Balance today, before your tracked transactions. For a credit card enter what you owe as a negative number, e.g. -50000'), field('Credit limit', lim, 'Credit cards only'), field('Last 4 digits', l4, 'Card or account numbers (last 4 each, comma-separated) — so pasted bank alerts match this account'), field('Colour', color)),
    h('div', { class: 'row between' }, !isNew ? h('button', { type: 'button', class: 'btn danger', onclick: async () => { if (await confirmBox('Delete this account? Transactions stay but become unlinked.')) { await attempt(() => del('/accounts/' + a.id), 'Deleted'); m.close(); await loadState(); refresh(); } } }, 'Delete') : h('span'), h('button', { class: 'btn primary' }, 'Save'))));
}
function transferModal() {
  const accs = state.accounts.filter((a) => !a.archived); const opt = (s) => accs.map((a) => h('option', { value: a.id, selected: a.id === s }, `${a.name} (${a.currency})`));
  const from = h('select', {}, opt(accs[0]?.id)), to = h('select', {}, opt(accs[1]?.id)), amt = input({ type: 'number', step: '0.01', min: '0' }), amtTo = input({ type: 'number', step: '0.01', min: '0', placeholder: 'auto' }), date = input({ type: 'date', value: state.today }), note = input({ maxlength: 200 });
  const m = modal('Transfer between accounts', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/transfers', { from_account: from.value, to_account: to.value, amount: amt.value, amount_to: amtTo.value || undefined, date: date.value, note: note.value }), 'Transferred'); if (r) { m.close(); await loadState(); refresh(); } } },
    h('div', { class: 'fgrid' }, field('From', from), field('To', to), field('Amount sent', amt), field('Amount received', amtTo, 'Only if currencies differ and you know the exact amount'), field('Date', date), field('Note', note)), h('button', { class: 'btn primary' }, 'Transfer')));
}

export async function render() {
  await ensureState(); const base = state.user.base_currency; const accs = state.accounts.filter((a) => !a.archived);
  const total = accs.reduce((s, a) => s + a.balance_base, 0); const { transfers } = await get('/transfers');
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Accounts'), h('p', {}, accs.length ? `Net worth across accounts: ${money(total, base)}` : 'Track bank accounts, cards, cash and wallets.')),
    h('div', { class: 'row gap' }, accs.length > 1 && h('button', { class: 'btn', onclick: transferModal }, '⇄ Transfer'), h('button', { class: 'btn primary', onclick: () => accountModal() }, '＋ Account'))));
  if (!accs.length) { root.append(h('div', { class: 'card' }, empty('🏦', 'No accounts yet', 'Add your bank accounts to see balances update automatically as you record spending and income.', h('button', { class: 'btn primary', onclick: () => accountModal() }, 'Add your first account')))); return root; }
  root.append(h('div', { class: 'grid g3' }, accs.map((a) => { const c = h('div', { class: 'acct', onclick: () => accountModal(a), role: 'button', tabindex: 0, onkeydown: (e) => e.key === 'Enter' && accountModal(a) },
    h('div', { class: 'row between' }, h('b', {}, a.name), h('small', {}, TYPES[a.type] + (a.last4 ? ' · ••' + a.last4.split(',').join(' ••') : ''))), h('div', {}, h('div', { class: 'bal' }, money(a.balance, a.currency)), a.currency !== base && h('small', {}, '≈ ' + money(a.balance_base, base)), a.type === 'card' && a.credit_limit ? h('div', { style: { marginTop: '8px', fontSize: '.8rem' } }, `Limit ${money(a.credit_limit, a.currency)} · available ${money(Math.max(a.credit_limit + Math.min(a.balance, 0), 0), a.currency)}`, h('div', { class: 'track', style: { marginTop: '4px', background: 'rgba(255,255,255,.3)' } }, (() => { const f = h('i', { class: 'fill' }); f.style.width = Math.min(Math.max(-a.balance, 0) / a.credit_limit * 100, 100) + '%'; f.style.background = '#fff'; return f; })())) : null)); c.style.background = `linear-gradient(135deg, ${a.color}, ${a.color}aa)`; c.style.cursor = 'pointer'; return c; })));
  if (transfers.length) root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Recent transfers'), h('div', { class: 'list' }, transfers.slice(0, 10).map((t) => { const n = (id) => state.accounts.find((a) => a.id === id)?.name || '—'; const a = state.accounts.find((x) => x.id === t.from_account), b = state.accounts.find((x) => x.id === t.to_account);
    return h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, `${n(t.from_account)} → ${n(t.to_account)}`), h('div', { class: 's' }, shortDate(t.date) + (t.note ? ' · ' + t.note : ''))), h('div', { class: 'amt' }, money(t.amount_from, a?.currency || base)), h('button', { class: 'icon-btn', 'aria-label': 'Delete transfer', onclick: async () => { if (await confirmBox('Delete this transfer?')) { await attempt(() => del('/transfers/' + t.id)); await loadState(); refresh(); } } }, '✕')); }))));
  root.append(h('p', { class: 'muted', style: { fontSize: '.82rem', marginTop: '12px' } }, 'Tip: pick an account when adding a transaction (or in the AI bar) and its balance updates automatically. Group-split shares are not deducted from accounts until you record the actual payment.'));
  return root;
}
