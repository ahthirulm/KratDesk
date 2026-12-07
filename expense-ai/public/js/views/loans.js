import { h, state, money, field, input, modal, toast, currencySelect, empty, confirmBox, avatar, fmtDate, relDay } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { progress } from '../charts.js';
import { refresh, loadState, ensureState } from '../main.js';

function newLoanModal() {
  let dir = 'lent'; const user = input({ placeholder: 'their username', autocapitalize: 'none', maxlength: 32 }), who = h('small', { class: 'muted' }), amount = input({ type: 'number', step: '0.01', min: '0' }), cur = currencySelect(state.user.base_currency);
  const date = input({ type: 'date', value: state.today }), due = input({ type: 'date' }), note = input({ maxlength: 300, placeholder: 'What was it for?' });
  let t; user.oninput = () => { clearTimeout(t); t = setTimeout(async () => { try { const r = await get('/people?username=' + encodeURIComponent(user.value.trim().toLowerCase())); who.textContent = r.person ? `✓ ${r.person.display_name}` : user.value ? 'Not a member — saved privately as a contact loan (no account needed)' : ''; } catch { /* ignore */ } }, 350); };
  const seg = h('div', { class: 'seg', style: { marginBottom: '12px' } }, [['lent', 'I lent money'], ['borrowed', 'I borrowed']].map(([k, l]) => h('button', { type: 'button', class: k === dir ? 'on' : '', onclick: (e) => { dir = k; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); } }, l)));
  const m = modal('New loan', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => { const b = { direction: dir, amount: amount.value, currency: cur.value, date: date.value, due_date: due.value || null, note: note.value }; return who.textContent.startsWith('✓') ? post('/loans', { username: user.value, ...b }) : post('/xloans', { person: user.value, ...b }); }, 'Saved'); if (r) { m.close(); refresh(); } } },
    seg, field('Other person', user, 'Username if they have an account here — otherwise just type their name'), who, h('div', { class: 'fgrid' }, field('Amount', amount), field('Currency', cur), field('Date', date), field('Due date (optional)', due)), field('Note', note),
    h('p', { class: 'muted', style: { fontSize: '.8rem' } }, 'The other person must accept before the loan counts.'), h('button', { class: 'btn primary' }, 'Create')));
}
function repayModal(l) {
  const amt = input({ type: 'number', step: '0.01', min: '0', value: l.outstanding / 100 }), date = input({ type: 'date', value: state.today }), note = input({ maxlength: 200 });
  const m = modal(l.direction === 'borrowed' ? `Repay ${l.counterparty}` : `Payment from ${l.counterparty}`, h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post(`${l.ext ? '/xloans' : '/loans'}/${l.id}/payments`, { amount: amt.value, date: date.value, note: note.value }), 'Payment recorded'); if (r) { m.close(); refresh(); } } },
    h('p', { class: 'muted' }, `Outstanding: ${money(l.outstanding, l.currency)}`), h('div', { class: 'fgrid' }, field(`Amount (${l.currency})`, amt), field('Date', date)), field('Note', note, 'Use the full amount to mark it settled, or a partial amount to repay in instalments.'), h('button', { class: 'btn primary' }, 'Record payment')));
}

export async function render() {
  const [{ loans, totals }] = await Promise.all([get('/loans'), ensureState()]);
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Loans & repayments'), h('p', {}, 'Lend to or borrow from anyone — members or people without an account — and track repayments.')), h('button', { class: 'btn primary', onclick: newLoanModal }, '＋ New loan')));
  const cs = Object.entries(totals);
  if (cs.length) root.append(h('div', { class: 'grid g2', style: { marginBottom: '16px' } }, h('div', { class: 'card kpi' }, h('div', { class: 'lbl' }, 'Others owe you'), h('div', { class: 'val pos' }, cs.map(([c, t]) => money(t.lent, c)).join(' · ') || '—')), h('div', { class: 'card kpi' }, h('div', { class: 'lbl' }, 'You owe'), h('div', { class: 'val neg' }, cs.map(([c, t]) => money(t.borrowed, c)).join(' · ') || '—'))));
  const pending = loans.filter((l) => l.status === 'pending'), active = loans.filter((l) => l.status === 'active' && !l.settled), done = loans.filter((l) => l.status === 'active' && l.settled);
  const card = (l) => h('div', { class: 'card', style: { marginBottom: '12px' } },
    h('div', { class: 'row gap' }, avatar(l.counterparty), h('div', { class: 'grow' }, h('b', {}, l.direction === 'lent' ? `You lent to ${l.counterparty}` : `You borrowed from ${l.counterparty}`), h('div', { class: 's muted' }, `${relDay(l.date)}${l.due_date ? ' · due ' + fmtDate(l.due_date) : ''}${l.note ? ' · ' + l.note : ''}`)),
      h('div', { class: 'amt num', style: { textAlign: 'right', fontWeight: 800 } }, money(l.outstanding, l.currency), h('small', { class: 'muted', style: { display: 'block', fontWeight: 500 } }, `of ${money(l.amount, l.currency)}`))),
    l.status === 'active' && h('div', { style: { margin: '10px 0' } }, progress((l.paid / l.amount) * 100, { color: 'var(--ok)' })),
    h('div', { class: 'row gap wrap', style: { marginTop: '8px' } },
      l.needs_my_approval && h('button', { class: 'btn primary sm', onclick: async () => { await attempt(() => post(`/loans/${l.id}/accept`), 'Accepted'); await loadState(); refresh(); } }, '✓ Accept'),
      l.status === 'pending' && h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox(l.needs_my_approval ? 'Decline this loan?' : 'Cancel this request?', 'Yes')) { await attempt(() => del('/loans/' + l.id)); await loadState(); refresh(); } } }, l.needs_my_approval ? 'Decline' : 'Cancel request'),
      l.status === 'pending' && !l.needs_my_approval && h('span', { class: 'tag' }, `Waiting for ${l.counterparty}`),
      l.status === 'active' && !l.settled && h('button', { class: 'btn sm primary', onclick: () => repayModal(l) }, l.direction === 'borrowed' ? 'Repay' : 'Record payment received'), l.settled && h('span', { class: 'status done' }, '✓ Settled'), l.ext && h('span', { class: 'tag' }, 'private contact'), l.ext && h('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmBox('Delete this loan record and its payments?')) { await attempt(() => del('/xloans/' + l.id)); refresh(); } } }, 'Delete')),
    l.payments.length > 0 && h('details', { style: { marginTop: '8px' } }, h('summary', { class: 'muted', style: { cursor: 'pointer' } }, `${l.payments.length} payment(s)`), h('div', { class: 'list' }, l.payments.map((p) => h('div', { class: 'item' }, h('div', { class: 'grow s' }, relDay(p.date) + (p.note ? ' · ' + p.note : '')), h('div', { class: 'amt' }, money(p.amount, l.currency)), p.created_by === state.user.id && h('button', { class: 'icon-btn', 'aria-label': 'Remove payment', onclick: async () => { await attempt(() => del(`${l.ext ? "/xloans" : "/loans"}/${l.id}/payments/${p.id}`)); refresh(); } }, '✕'))))));
  if (!loans.length) root.append(h('div', { class: 'card' }, empty('🤝', 'No loans yet', 'Record money you lend or borrow. The other person confirms it, then every repayment is tracked.', h('button', { class: 'btn primary', onclick: newLoanModal }, 'Add a loan'))));
  if (pending.length) root.append(h('h2', { style: { margin: '8px 0 10px' } }, 'Awaiting confirmation'), ...pending.map(card));
  if (active.length) root.append(h('h2', { style: { margin: '16px 0 10px' } }, 'Active'), ...active.map(card));
  if (done.length) root.append(h('h2', { style: { margin: '16px 0 10px' } }, 'Settled'), ...done.map(card));
  return root;
}
