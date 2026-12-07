import { h, state, money, field, input, modal, toast, currencySelect, accountSelect, empty, confirmBox, fmtDate, shortDate } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { progress } from '../charts.js';
import { refresh } from '../main.js';

const ICONS = ['🎯', '🏠', '🚗', '✈️', '💍', '🎓', '💻', '📱', '🏥', '👶', '🛟', '🎁', '🏖️', '💼'];
const STATUS = { done: '✓ Reached', on_track: 'On track', behind: 'Behind pace', overdue: 'Overdue', open: 'In progress' };

function goalModal(g) {
  const isNew = !g; g = g || { icon: '🎯', currency: state.user.base_currency };
  let icon = g.icon; const name = input({ value: g.name || '', maxlength: 60, placeholder: 'e.g. New laptop, Emergency fund' }), target = input({ type: 'number', step: '0.01', min: '0', value: g.target ? g.target / 100 : '' });
  const cur = currencySelect(g.currency); const deadline = input({ type: 'date', value: g.deadline || '' }); const acc = accountSelect(g.account_id);
  const icons = h('div', { class: 'row wrap gap', style: { marginBottom: '12px' } }, ICONS.map((i) => h('button', { type: 'button', class: 'btn sm' + (i === icon ? ' primary' : ''), onclick: (e) => { icon = i; icons.querySelectorAll('button').forEach((b) => b.classList.toggle('primary', b === e.currentTarget)); } }, i)));
  const m = modal(isNew ? 'New savings plan' : 'Edit plan', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/goals', { id: g.id, name: name.value, icon, target: target.value, currency: cur.value, deadline: deadline.value || null, account_id: acc.value || null }), 'Saved'); if (r) { m.close(); refresh(); } } },
    icons, h('div', { class: 'fgrid' }, h('div', { class: 'full' }, field('Goal', name)), field('Target amount', target), field('Currency', cur), field('Deadline (optional)', deadline), field('Saved in account', acc)),
    h('div', { class: 'row between' }, !isNew ? h('button', { type: 'button', class: 'btn danger', onclick: async () => { if (await confirmBox('Delete this plan and its history?')) { await attempt(() => del('/goals/' + g.id)); m.close(); refresh(); } } }, 'Delete') : h('span'), h('button', { class: 'btn primary' }, 'Save'))));
}
function contributeModal(g, withdraw) {
  const amt = input({ type: 'number', step: '0.01', min: '0' }), date = input({ type: 'date', value: state.today }), note = input({ maxlength: 200 });
  const m = modal(withdraw ? `Withdraw from ${g.name}` : `Add to ${g.name}`, h('form', { onsubmit: async (e) => { e.preventDefault(); const v = Number(amt.value) * (withdraw ? -1 : 1);
    const r = await attempt(() => post(`/goals/${g.id}/contribute`, { amount: v, date: date.value, note: note.value }), withdraw ? 'Withdrawn' : 'Saved 🎉'); if (r) { m.close(); refresh(); } } },
    h('div', { class: 'fgrid' }, field(`Amount (${g.currency})`, amt, !withdraw && g.required_monthly ? `Suggested monthly: ${money(g.required_monthly, g.currency)}` : ''), field('Date', date), h('div', { class: 'full' }, field('Note', note))), h('button', { class: 'btn primary' }, 'Confirm')));
}

export async function render() {
  const { goals } = await get('/goals');
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Savings plans'), h('p', {}, 'Set a target, see what you need to save each month, and track your pace.')), h('button', { class: 'btn primary', onclick: () => goalModal() }, '＋ New plan')));
  if (!goals.length) { root.append(h('div', { class: 'card' }, empty('🎯', 'No savings plans yet', 'Create a plan for an emergency fund, a trip, a car… and SpendWise will tell you if you are on track.', h('button', { class: 'btn primary', onclick: () => goalModal() }, 'Create a plan')))); return root; }
  root.append(h('div', { class: 'grid g2' }, goals.map((g) => h('div', { class: 'card' },
    h('div', { class: 'goal-h' }, h('span', { class: 'goal-ic' }, g.icon), h('div', { class: 'grow' }, h('h3', {}, g.name), h('small', { class: 'muted' }, g.deadline ? `Target date ${fmtDate(g.deadline)}` : 'No deadline')), h('span', { class: 'status ' + g.status }, STATUS[g.status])),
    h('div', { class: 'row between', style: { marginBottom: '6px' } }, h('b', { class: 'num' }, money(g.saved, g.currency)), h('span', { class: 'muted num' }, `of ${money(g.target, g.currency)} · ${g.pct}%`)), progress(g.pct, { color: g.status === 'done' ? 'var(--ok)' : 'var(--accent)' }),
    h('ul', { class: 'insights', style: { margin: '12px 0', fontSize: '.88rem' } },
      g.remaining > 0 && g.required_monthly != null && h('li', {}, `Save ${money(g.required_monthly, g.currency)} / month to finish by the deadline (${Math.max(Math.round(g.months_left), 0)} months left).`),
      g.remaining > 0 && g.pace > 0 && h('li', {}, `Your pace: ${money(g.pace, g.currency)} / month → expected ${fmtDate(g.eta)}.`),
      g.remaining > 0 && !g.pace && h('li', {}, 'No contributions in the last 90 days — add one to start your pace.'),
      g.remaining === 0 && h('li', {}, 'Goal reached — congratulations! 🎉')),
    h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary sm', onclick: () => contributeModal(g) }, '＋ Add savings'), g.saved > 0 && h('button', { class: 'btn sm', onclick: () => contributeModal(g, true) }, 'Withdraw'), h('button', { class: 'btn sm ghost', onclick: () => goalModal(g) }, 'Edit')),
    g.contributions.length > 0 && h('details', { style: { marginTop: '12px' } }, h('summary', { class: 'muted', style: { cursor: 'pointer' } }, 'History'), h('div', { class: 'list' }, g.contributions.slice(0, 8).map((c) => h('div', { class: 'item' }, h('div', { class: 'grow s' }, shortDate(c.date) + (c.note ? ' · ' + c.note : '')), h('div', { class: 'amt ' + (c.amount > 0 ? 'pos' : 'neg') }, money(c.amount, g.currency, { sign: true })), h('button', { class: 'icon-btn', 'aria-label': 'Remove', onclick: async () => { await attempt(() => del(`/goals/${g.id}/contributions/${c.id}`)); refresh(); } }, '✕')))))))));
  return root;
}
