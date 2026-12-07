import { h, state, empty, icon, clear } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { refresh, loadState } from '../main.js';

const ICON = { bill: '📅', loan: '🤝', card: '💳', budget: '🎯', group_budget: '👥', digest: '✨', test: '🔔' };
const when = (t) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export async function render() {
  const { items, unread } = await get('/inbox');
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Notifications'), h('p', {}, unread ? `${unread} unread` : 'You are all caught up.')),
    items.length && h('div', { class: 'row gap' }, h('button', { class: 'btn', onclick: async () => { await attempt(() => post('/inbox/read', {})); await loadState(); refresh(); } }, 'Mark all read'),
      h('button', { class: 'btn ghost', onclick: async () => { await attempt(() => post('/inbox/clear', {})); await loadState(); refresh(); } }, 'Clear'))));
  if (!items.length) { root.append(h('div', { class: 'card' }, empty('🔔', 'Nothing yet', 'Bill reminders, budget alerts and your monthly AI summary will show up here. Turn on phone alerts in Settings.', h('a', { class: 'btn', href: '#/settings' }, 'Notification settings')))); return root; }
  root.append(h('div', { class: 'card' }, h('div', { class: 'list' }, items.map((n) => h('a', { class: 'item click', href: n.url || '#/inbox', style: { textDecoration: 'none', color: 'inherit', opacity: n.read_at ? 0.65 : 1 },
    onclick: () => { if (!n.read_at) post('/inbox/read', { id: n.id }).then(loadState).catch(() => {}); } },
    h('div', { class: 'ic' }, ICON[n.kind] || '🔔'), h('div', { class: 'grow' }, h('div', { class: 't' }, n.title), h('div', { class: 's', style: { whiteSpace: 'pre-line' } }, n.body), h('div', { class: 's' }, when(n.created_at))), !n.read_at && h('span', { class: 'badge dot' }, ''))))));
  return root;
}
