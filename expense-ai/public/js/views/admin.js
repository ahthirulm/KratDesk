import { h, state, field, input, modal, toast, secretBox, confirmBox, avatar, currencySelect } from '../ui.js';
import { get, post, attempt } from '../api.js';
import { refresh } from '../main.js';

const when = (t) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
export async function render() {
  const [{ users }, { log }] = await Promise.all([get('/admin/users'), get('/admin/audit')]);
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Administration'), h('p', {}, 'Create accounts for family and friends. Admins can reset passwords but never see anyone’s transactions in the app.')), h('button', { class: 'btn primary', onclick: createModal }, '＋ New user')));
  root.append(h('div', { class: 'card scroll-x' }, h('table', {}, h('thead', {}, h('tr', {}, ['User', 'Role', 'Last sign-in', 'Status', ''].map((x) => h('th', {}, x)))),
    h('tbody', {}, users.map((u) => h('tr', {}, h('td', {}, h('div', { class: 'row gap' }, avatar(u.display_name, 30), h('div', {}, h('b', {}, u.display_name), h('div', { class: 'muted', style: { fontSize: '.8rem' } }, '@' + u.username)))), h('td', {}, u.role),
      h('td', { class: 'muted' }, when(u.last_login)), h('td', {}, u.disabled ? h('span', { class: 'status behind' }, 'Disabled') : u.must_change ? h('span', { class: 'status open' }, 'Pending first sign-in') : h('span', { class: 'status done' }, 'Active')),
      h('td', {}, h('div', { class: 'row gap end' }, h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox(`Reset password for ${u.display_name}? They will be signed out everywhere.`, 'Reset')) { const r = await attempt(() => post(`/admin/users/${u.id}/reset`)); if (r) secretBox('New temporary password', [['Username', r.username], ['Password', r.temp_password]]); refresh(); } } }, 'Reset password'),
        u.id !== state.user.id && h('button', { class: 'btn sm ghost', onclick: async () => { await attempt(() => post(`/admin/users/${u.id}/disable`, { disabled: !u.disabled }), u.disabled ? 'Enabled' : 'Disabled'); refresh(); } }, u.disabled ? 'Enable' : 'Disable'),
        u.id !== state.user.id && h('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmBox(`Make ${u.display_name} ${u.role === 'admin' ? 'a regular user' : 'an administrator'}?`, 'Confirm')) { await attempt(() => post(`/admin/users/${u.id}/role`, { role: u.role === 'admin' ? 'user' : 'admin' })); refresh(); } } }, u.role === 'admin' ? 'Demote' : 'Make admin')))))))));
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Server tools'),
    h('p', { class: 'muted' }, 'Reminders normally run by themselves every morning. Receipt scanning uses Meta’s Llama 3.2 Vision model, which needs its licence accepted once.'),
    h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn', onclick: async () => { const r = await attempt(() => post('/admin/jobs/run', {})); if (r) toast(`Done: ${r.notifications} new notification(s) for ${r.users} user(s)`); } }, 'Run reminders now'),
      h('button', { class: 'btn', onclick: async () => { if (await confirmBox('Accept the Meta Llama 3.2 Community License on behalf of this installation so receipt scanning can work?', 'Accept')) await attempt(() => post('/admin/ai/vision-license', {}), 'Receipt scanning enabled'); } }, 'Enable receipt scanning'))));
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Security log'), log.length ? h('div', { class: 'list' }, log.slice(0, 30).map((l) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', {}, l.action.replace(/_/g, ' ')), h('span', { class: 'muted' }, ` · by ${l.actor || '—'}${l.detail ? ' · ' + l.detail : ''}`)), h('div', { class: 's' }, when(l.at))))) : h('p', { class: 'muted' }, 'Nothing yet.')));
  return root;
}
function createModal() {
  const user = input({ placeholder: 'username (letters, numbers, . _ -)', maxlength: 32, autocapitalize: 'none' }), name = input({ maxlength: 60, placeholder: 'Full name' }), cur = currencySelect(state.user.base_currency), role = h('select', {}, h('option', { value: 'user' }, 'Regular user'), h('option', { value: 'admin' }, 'Administrator'));
  const m = modal('Create account', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/admin/users', { username: user.value, display_name: name.value, base_currency: cur.value, role: role.value })); if (r) { m.close(); secretBox('Account created', [['Username', r.username], ['Temporary password', r.temp_password]]); refresh(); } } },
    field('Username', user), field('Name', name), h('div', { class: 'fgrid' }, field('Main currency', cur), field('Role', role)), h('button', { class: 'btn primary' }, 'Create account')));
}
