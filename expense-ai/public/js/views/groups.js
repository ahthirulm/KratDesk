import { h, state, money, field, input, modal, toast, currencySelect, categorySelect, empty, confirmBox, avatar, relDay, catMeta, clear } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { refresh } from '../main.js';
import { progress } from '../charts.js';

const ICONS = ['👥', '🏠', '👨‍👩‍👧', '✈️', '🍽️', '🎉', '💼', '🏖️'];

function newGroupModal() {
  let icon = '👥'; const name = input({ maxlength: 60, placeholder: 'e.g. Family, House rent, Trip to Ella' }), cur = currencySelect(state.user.base_currency);
  const icons = h('div', { class: 'row wrap gap', style: { marginBottom: '12px' } }, ICONS.map((i) => h('button', { type: 'button', class: 'btn sm' + (i === icon ? ' primary' : ''), onclick: (e) => { icon = i; icons.querySelectorAll('button').forEach((b) => b.classList.toggle('primary', b === e.currentTarget)); } }, i)));
  const m = modal('New group', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/groups', { name: name.value, icon, currency: cur.value })); if (r) { m.close(); location.hash = '#/groups/' + r.id; } } },
    icons, field('Name', name), field('Group currency', cur, 'Balances are tracked in this currency; other currencies are converted when you add them.'), h('button', { class: 'btn primary' }, 'Create group')));
}

export async function render(args) { return args[0] ? detail(args[0]) : list(); }

async function list() {
  const { groups } = await get('/groups');
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Split & share'), h('p', {}, 'Family expenses, house rent, trips — split any way you like.')), h('button', { class: 'btn primary', onclick: newGroupModal }, '＋ New group')));
  if (!groups.length) { root.append(h('div', { class: 'card' }, empty('👥', 'No groups yet', 'Create a group, add people by their username, then split bills equally, by percentage, shares or exact amounts.', h('button', { class: 'btn primary', onclick: newGroupModal }, 'Create a group')))); return root; }
  root.append(h('div', { class: 'grid g3' }, groups.map((g) => h('a', { class: 'card', href: '#/groups/' + g.id, style: { textDecoration: 'none', color: 'inherit' } },
    h('div', { class: 'goal-h' }, h('span', { class: 'goal-ic' }, g.icon), h('div', { class: 'grow' }, h('h3', {}, g.name), h('small', { class: 'muted' }, `${g.member_count} members · ${g.currency}`))),
    h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, g.my_balance === 0 ? 'Settled up' : g.my_balance > 0 ? 'You are owed' : 'You owe'), h('div', { class: 'val ' + (g.my_balance > 0 ? 'pos' : g.my_balance < 0 ? 'neg' : '') }, money(Math.abs(g.my_balance), g.currency)))))));
  return root;
}

function splitEditor(members, total, mode, cur) {
  // returns {el, parts()}; each row: checkbox include + value input (depends on mode)
  const rows = members.map((m) => { const chk = input({ type: 'checkbox', checked: true }), val = input({ type: 'number', step: '0.01', min: '0', value: mode === 'equal' ? '' : '' });
    return { m, chk, val, el: h('div', { class: 'split-row' }, chk, avatar(m.display_name, 26), h('span', { class: 'grow' }, m.display_name), val) }; });
  const el = h('div', {}, rows.map((r) => r.el)); const hint = h('small', { class: 'muted' });
  const set = (md) => { rows.forEach((r) => { r.val.style.display = md === 'equal' ? 'none' : ''; r.val.placeholder = md === 'percent' ? '%' : md === 'shares' ? 'shares' : cur; if (md === 'shares' && !r.val.value) r.val.value = 1; if (md === 'equal') r.val.value = ''; }); };
  return { el, hint, set, parts: () => rows.filter((r) => r.chk.checked).map((r) => ({ user_id: r.m.id, value: Number(r.val.value) || 0 })) };
}

function addExpenseModal(g, members, done) {
  let mode = 'equal'; const title = input({ placeholder: 'e.g. May rent, Groceries, Dinner', maxlength: 120 }), amount = input({ type: 'number', step: '0.01', min: '0', inputmode: 'decimal' }), cur = currencySelect(g.currency), date = input({ type: 'date', value: state.today });
  const paid = h('select', {}, members.map((m) => h('option', { value: m.id, selected: m.id === state.user.id }, m.id === state.user.id ? 'You paid' : m.display_name + ' paid'))), cat = categorySelect('Other'), note = input({ maxlength: 300 });
  const ed = splitEditor(members, 0, mode, g.currency); ed.set('equal'); const repeat = input({ type: 'checkbox' }); const freq = h('select', {}, ['monthly', 'weekly', 'yearly'].map((f) => h('option', {}, f)));
  const seg = h('div', { class: 'seg', style: { margin: '4px 0 10px' } }, [['equal', 'Equally'], ['percent', '%'], ['shares', 'Shares'], ['exact', 'Exact']].map(([k, l]) => h('button', { type: 'button', class: k === mode ? 'on' : '', onclick: (e) => { mode = k; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); ed.set(k); } }, l)));
  const m = modal('Add shared expense', h('form', { onsubmit: async (e) => { e.preventDefault();
    const parts = ed.parts(); const payload = { title: title.value, amount: amount.value, currency: cur.value, date: date.value, category: cat.value, paid_by: paid.value, split_mode: mode, parts, note: note.value };
    const r = await attempt(() => post(`/groups/${g.id}/expenses`, payload), 'Expense added'); if (!r) return;
    if (repeat.checked) await attempt(() => post('/recurring', { ...payload, group_id: g.id, frequency: freq.value, next_date: nextDate(date.value, freq.value) }), 'Repeat scheduled');
    m.close(); done(); } },
    h('div', { class: 'fgrid' }, h('div', { class: 'full' }, field('What for?', title)), field('Amount', amount), field('Currency', cur), field('Paid by', paid), field('Date', date), field('Category', cat), field('Note', note)),
    h('div', { class: 'lbl muted', style: { fontWeight: 700, fontSize: '.8rem' } }, 'SPLIT BETWEEN'), seg, ed.el,
    h('label', { class: 'row gap', style: { margin: '12px 0' } }, repeat, h('span', {}, 'Repeat automatically (e.g. monthly rent)'), freq),
    h('button', { class: 'btn primary' }, 'Add expense')), { wide: true });
}
const nextDate = (d, f) => { const t = new Date(d + 'T00:00:00Z'); if (f === 'weekly') t.setUTCDate(t.getUTCDate() + 7); else if (f === 'yearly') t.setUTCFullYear(t.getUTCFullYear() + 1); else { const day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + 1); t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate())); } return t.toISOString().slice(0, 10); };

function settleModal(g, from, to, amount, names, done) {
  const amt = input({ type: 'number', step: '0.01', min: '0', value: amount / 100 }), date = input({ type: 'date', value: state.today }), note = input({ maxlength: 200, placeholder: 'e.g. bank transfer' });
  const m = modal('Record a payment', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post(`/groups/${g.id}/settle`, { from_user: from, to_user: to, amount: amt.value, date: date.value, note: note.value }), 'Payment recorded'); if (r) { m.close(); done(); } } },
    h('p', {}, h('b', {}, names[from]), ' paid ', h('b', {}, names[to])), h('div', { class: 'fgrid' }, field(`Amount (${g.currency})`, amt), field('Date', date)), field('Note', note), h('button', { class: 'btn primary' }, 'Save')));
}

async function detail(id) {
  const d = await get('/groups/' + id); const g = d.group, cur = g.currency; const names = Object.fromEntries(d.members.map((m) => [m.id, m.id === state.user.id ? 'You' : m.display_name]));
  const isOwner = g.owner_id === state.user.id; const bal = Object.fromEntries(d.balances.map((b) => [b.user_id, b.balance]));
  const root = h('div', {}); const reload = () => refresh();
  root.append(h('div', { class: 'page-h' }, h('div', {}, h('a', { class: 'link', href: '#/groups' }, '← All groups'), h('h1', {}, `${g.icon} ${g.name}`), h('p', {}, `${d.members.length} members · ${cur}`)),
    h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary', onclick: () => addExpenseModal(g, d.members, reload) }, '＋ Add expense'), isOwner && h('button', { class: 'btn ghost', onclick: async () => { if (await confirmBox('Delete this whole group and all its expenses for everyone?')) { await attempt(() => del('/groups/' + g.id), 'Group deleted'); location.hash = '#/groups'; } } }, 'Delete group'))));
  // balances
  root.append(h('div', { class: 'grid g2' },
    h('div', { class: 'card' }, h('h2', {}, 'Balances'), h('div', { class: 'list' }, d.members.map((m) => { const b = bal[m.id] || 0; return h('div', { class: 'item' }, avatar(m.display_name), h('div', { class: 'grow' }, h('div', { class: 't' }, names[m.id] === 'You' ? 'You' : m.display_name), h('div', { class: 's' }, '@' + m.username)),
      h('div', { class: 'amt ' + (b > 0 ? 'pos' : b < 0 ? 'neg' : '') }, b === 0 ? 'settled' : (b > 0 ? 'is owed ' : 'owes ') + money(Math.abs(b), cur)),
      (isOwner || m.id === state.user.id) && m.id !== g.owner_id && h('button', { class: 'icon-btn', title: 'Remove from group', 'aria-label': 'Remove member', onclick: async () => { if (await confirmBox(`Remove ${m.display_name}?`, 'Remove')) { await attempt(() => del(`/groups/${g.id}/members/${m.id}`), 'Removed'); reload(); } } }, '✕')); })),
      isOwner && addMemberForm(g, reload)),
    h('div', { class: 'card' }, h('h2', {}, 'Settle up'), d.suggestions.length ? h('div', { class: 'list' }, d.suggestions.map((s) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', {}, names[s.from]), ' → ', h('b', {}, names[s.to])), h('div', { class: 'amt' }, money(s.amount, cur)),
      h('button', { class: 'btn sm', onclick: () => settleModal(g, s.from, s.to, s.amount, names, reload) }, 'Record payment')))) : h('p', { class: 'muted' }, 'Everyone is settled up 🎉'),
      h('p', { class: 'muted', style: { fontSize: '.8rem', marginTop: '10px' } }, 'These are the fewest payments that clear every balance. Money moves outside the app — record it here when it happens.'))));
  // shared budgets
  const gb = await get(`/groups/${g.id}/budgets`);
  const bcat = h('select', {}, h('option', { value: '*' }, '📦 Whole group'), state.cats.filter((c) => !['Salary', 'Other Income'].includes(c.name)).map((c) => h('option', { value: c.name }, `${c.icon} ${c.name}`))), bamt = input({ type: 'number', step: '0.01', min: '0', placeholder: `Monthly limit in ${cur}`, style: { flex: '1 1 150px' } }); bcat.style.flex = '1 1 180px';
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Shared monthly budget'),
    gb.budgets.length ? h('div', { class: 'list' }, gb.budgets.map((b) => { const pct = Math.round((b.spent / b.amount) * 100); return h('div', { class: 'item', style: { display: 'block' } }, h('div', { class: 'row between' }, h('b', {}, b.category === '*' ? '📦 Whole group' : `${catMeta(b.category).icon} ${b.category}`), h('span', { class: pct >= 100 ? 'neg' : '' }, `${money(b.spent, cur)} / ${money(b.amount, cur)}`)), progress(pct, { warn: pct >= 100 }),
      gb.owner && h('button', { class: 'link', onclick: async () => { await attempt(() => post(`/groups/${g.id}/budgets`, { category: b.category, amount: 0 })); reload(); } }, 'Remove')); })) : h('p', { class: 'muted' }, 'Set a monthly limit for the whole group or a category (e.g. Groceries). Everyone is notified at 80% and 100%.'),
    gb.owner && h('form', { class: 'row gap wrap', style: { marginTop: '10px', alignItems: 'stretch' }, onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post(`/groups/${g.id}/budgets`, { category: bcat.value, amount: bamt.value }), 'Budget saved'); if (r) reload(); } }, bcat, bamt, h('button', { class: 'btn' }, 'Set'))));
  // expenses
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Expenses'), d.expenses.length ? h('div', { class: 'list' }, d.expenses.map((e) => { const m = catMeta(e.category); const ic = h('div', { class: 'ic' }, m.icon); ic.style.background = m.color + '26'; const mine = e.splits.find((s) => s.user_id === state.user.id);
    return h('div', { class: 'item' }, ic, h('div', { class: 'grow' }, h('div', { class: 't' }, e.title), h('div', { class: 's' }, `${relDay(e.date)} · ${names[e.paid_by]} paid · split ${e.split_mode} (${e.splits.length})${e.orig_currency !== cur ? ` · orig ${money(e.orig_amount, e.orig_currency)}` : ''}`)),
      h('div', { class: 'amt' }, money(e.amount, cur), h('small', {}, mine ? `your share ${money(mine.amount, cur)}` : 'not in split')),
      (e.created_by === state.user.id || e.paid_by === state.user.id || isOwner) && h('button', { class: 'icon-btn', 'aria-label': 'Delete expense', onclick: async () => { if (await confirmBox('Delete this expense?')) { await attempt(() => del(`/groups/${g.id}/expenses/${e.id}`), 'Deleted'); reload(); } } }, '🗑')); })) : h('p', { class: 'muted' }, 'No expenses yet.')));
  if (d.settlements.length) root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Payments'), h('div', { class: 'list' }, d.settlements.map((s) => h('div', { class: 'item' }, h('div', { class: 'grow' }, `${names[s.from_user]} paid ${names[s.to_user]}`, h('div', { class: 's' }, relDay(s.date) + (s.note ? ' · ' + s.note : ''))), h('div', { class: 'amt' }, money(s.amount, cur)),
    (s.created_by === state.user.id || isOwner) && h('button', { class: 'icon-btn', 'aria-label': 'Undo payment', onclick: async () => { await attempt(() => del(`/groups/${g.id}/settlements/${s.id}`)); reload(); } }, '↩'))))));
  return root;
}
function addMemberForm(g, done) {
  const u = input({ placeholder: 'Add by username', maxlength: 32, autocapitalize: 'none' });
  return h('form', { class: 'row gap', style: { marginTop: '12px' }, onsubmit: async (e) => { e.preventDefault(); if (!u.value.trim()) return; const r = await attempt(() => post(`/groups/${g.id}/members`, { username: u.value }), 'Member added'); if (r) done(); } }, u, h('button', { class: 'btn' }, 'Add'));
}
