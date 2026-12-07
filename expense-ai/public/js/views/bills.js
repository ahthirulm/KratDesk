import { h, state, money, field, input, modal, toast, currencySelect, categorySelect, accountSelect, empty, confirmBox, fmtDate, relDay, catMeta } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { refresh, loadState, enableReminders } from '../main.js';

const FREQ = { once: 'One time', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Every 3 months', yearly: 'Yearly' };
const TEMPLATES = [
  ['🎓 School fee', { title: 'School fee', category: 'Education', frequency: 'quarterly', remind_days: 7 }],
  ['🏦 Loan instalment', { title: 'Loan instalment', category: 'Bills & Utilities', frequency: 'monthly', total_installments: 12, remind_days: 5 }],
  ['🏠 Rent', { title: 'Rent', category: 'Rent & Housing', frequency: 'monthly', remind_days: 3 }],
  ['🛡️ Insurance', { title: 'Insurance premium', category: 'Bills & Utilities', frequency: 'yearly', remind_days: 14 }],
  ['💡 Electricity', { title: 'Electricity bill', category: 'Bills & Utilities', frequency: 'monthly', remind_days: 3 }],
  ['🔁 Subscription', { title: 'Subscription', category: 'Subscriptions', frequency: 'monthly', remind_days: 2 }],
];

export function billModal(b, done) {
  const isNew = !b?.id; b = b || { frequency: 'monthly', currency: state.user.base_currency, next_due: state.today, remind_days: 3, category: 'Bills & Utilities' };
  const title = input({ value: b.title || '', maxlength: 120, placeholder: 'e.g. School fee – Term 2' }), amount = input({ type: 'number', step: '0.01', min: '0', value: b.amount ? b.amount / 100 : '', inputmode: 'decimal' });
  const cur = currencySelect(b.currency), acc = accountSelect(b.account_id); let cat = categorySelect(b.category); const catWrap = h('div', {}, cat);
  const freq = h('select', {}, Object.entries(FREQ).map(([k, v]) => h('option', { value: k, selected: k === b.frequency }, v)));
  const due = input({ type: 'date', value: b.next_due }), inst = input({ type: 'number', min: '1', max: '600', placeholder: 'blank = no end', value: b.total_installments || '' });
  const remind = input({ type: 'number', min: '0', max: '60', value: b.remind_days ?? 3 }), auto = input({ type: 'checkbox', checked: !!b.autopay }), note = input({ maxlength: 300, value: b.note || '' });
  const chips = isNew && h('div', { class: 'row wrap gap', style: { marginBottom: '12px' } }, TEMPLATES.map(([l, t]) => h('button', { type: 'button', class: 'btn sm', onclick: () => {
    title.value = t.title; freq.value = t.frequency; remind.value = t.remind_days; inst.value = t.total_installments || ''; cat = categorySelect(t.category); catWrap.replaceChildren(cat); } }, l)));
  const m = modal(isNew ? 'Schedule a payment' : 'Edit payment', h('form', { onsubmit: async (e) => { e.preventDefault();
    const r = await attempt(() => post('/bills', { id: b.id, title: title.value, amount: amount.value, currency: cur.value, category: cat.value, account_id: acc.value || null, frequency: freq.value, next_due: due.value, total_installments: inst.value || null, remind_days: remind.value, autopay: auto.checked, note: note.value }), 'Saved');
    if (r) { m.close(); (done || refresh)(); } } },
    chips, h('div', { class: 'fgrid' }, h('div', { class: 'full' }, field('What is it for?', title)), field('Amount per payment', amount), field('Currency', cur), field('Repeats', freq), field('Next due date', due),
      field('Number of payments', inst, 'For loans/instalments, e.g. 24. Leave empty for ongoing bills.'), field('Remind me (days before)', remind), field('Category', catWrap), field('Pay from account', acc),
      h('div', { class: 'full' }, field('Note', note))),
    h('label', { class: 'row gap', style: { margin: '4px 0 14px' } }, auto, h('span', {}, 'Record automatically on the due date (e.g. standing order)')),
    h('div', { class: 'row between' }, !isNew ? h('button', { type: 'button', class: 'btn danger', onclick: async () => { if (await confirmBox('Delete this scheduled payment?')) { await attempt(() => del('/bills/' + b.id), 'Deleted'); m.close(); (done || refresh)(); } } }, 'Delete') : h('span'), h('button', { class: 'btn primary' }, 'Save'))), { wide: true });
}
function payModal(b, done) {
  const amt = input({ type: 'number', step: '0.01', min: '0', value: b.amount / 100 }), date = input({ type: 'date', value: state.today }), acc = accountSelect(b.account_id);
  const m = modal(`Mark “${b.title}” as paid`, h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post(`/bills/${b.id}/pay`, { amount: amt.value, date: date.value, account_id: acc.value || null }), 'Recorded ✓'); if (r) { m.close(); await loadState(); done(); } } },
    h('p', { class: 'muted' }, 'This adds the payment to your transactions and moves the next due date forward.'), h('div', { class: 'fgrid' }, field(`Amount (${b.currency})`, amt, 'Change if you paid a different amount'), field('Paid on', date), h('div', { class: 'full' }, field('From account', acc))), h('button', { class: 'btn primary' }, 'Confirm payment')));
}
const chip = (b) => ({ overdue: ['status behind', `Overdue ${-b.days_until}d`], due_today: ['status behind', 'Due today'], soon: ['status behind', `In ${b.days_until}d`], upcoming: ['status open', `In ${b.days_until}d`] })[b.status];

export function billRow(b, done) {
  const m = catMeta(b.category); const ic = h('div', { class: 'ic' }, m.icon); ic.style.background = m.color + '26'; const [cls, txt] = chip(b);
  return h('div', { class: 'item' }, ic, h('div', { class: 'grow' }, h('div', { class: 't' }, b.title), h('div', { class: 's' }, `${relDay(b.next_due)} · ${FREQ[b.frequency]}${b.total_installments ? ` · ${b.paid_count}/${b.total_installments} paid` : ''}${b.autopay ? ' · auto' : ''}`)),
    b.active && h('span', { class: cls }, txt), h('div', { class: 'amt' }, money(b.amount, b.currency), b.remaining_amount != null && b.active && h('small', {}, `${money(b.remaining_amount, b.currency, { compact: true })} left`)),
    b.active ? h('div', { class: 'row gap' }, h('button', { class: 'btn sm primary', onclick: () => payModal(b, done) }, 'Pay'), h('button', { class: 'icon-btn', 'aria-label': 'Edit', onclick: () => billModal(b, done) }, '✎')) : h('span', { class: 'status done' }, '✓ Done'));
}

export async function render() {
  const { bills, summary } = await get('/bills');
  const act = bills.filter((b) => b.active), inactive = bills.filter((b) => !b.active);
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Bills & instalments'), h('p', {}, 'School fees, loan instalments, rent, insurance — with reminders.')),
    h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary', onclick: () => billModal() }, '＋ Schedule payment'))));
  root.append(h('div', { class: 'grid g3 keep2', style: { marginBottom: '16px' } },
    h('div', { class: 'card kpi' }, h('div', { class: 'lbl' }, 'Overdue'), h('div', { class: 'val ' + (summary.overdue ? 'neg' : '') }, summary.overdue)),
    h('div', { class: 'card kpi' }, h('div', { class: 'lbl' }, 'Due soon'), h('div', { class: 'val' }, summary.due_soon)),
    h('div', { class: 'card kpi' }, h('div', { class: 'lbl' }, 'Next 30 days'), h('div', { class: 'val' }, money(summary.next30, state.user.base_currency)))));
  root.append(h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h2', {}, '🔔 Get reminded'), h('p', { class: 'muted' }, 'Reminders show here and as a badge on the app icon. For alarms even when the app is closed, add your bills to your phone’s calendar once — they repeat automatically.'),
    h('div', { class: 'row gap wrap' }, h('a', { class: 'btn', href: '/api/bills/calendar', download: '' }, '📅 Add to phone calendar (.ics)'), 'Notification' in window && h('button', { class: 'btn', onclick: async () => toast(await enableReminders()) }, '🔔 Notify me when I open the app'))));
  if (!bills.length) { root.append(h('div', { class: 'card' }, empty('📅', 'Nothing scheduled', 'Add a school fee, loan instalment plan or any recurring bill — or just type it in the AI bar on Home: “school fee 45000 every term”.', h('button', { class: 'btn primary', onclick: () => billModal() }, 'Schedule a payment')))); return root; }
  const sect = (t, list) => list.length && h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h2', {}, t), h('div', { class: 'list' }, list.map((b) => billRow(b, refresh))));
  root.append(sect('Needs attention', act.filter((b) => ['overdue', 'due_today', 'soon'].includes(b.status))), sect('Upcoming', act.filter((b) => b.status === 'upcoming')), sect('Completed', inactive));
  return root;
}
