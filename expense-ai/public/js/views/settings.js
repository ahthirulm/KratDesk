import { h, state, money, field, input, modal, toast, currencySelect, categorySelect, confirmBox, catMeta, relDay, clear } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { refresh, ensureState, loadState, canInstall, doInstall, isStandalone, checkBuild } from '../main.js';
import { pushState, enablePush, disablePush } from '../push.js';

export async function render() {
  await ensureState(); const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Settings'), h('p', {}, 'Profile, security, categories, budgets and recurring items.'))));
  if (!isStandalone()) {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    root.append(h('div', { class: 'card', style: { marginBottom: '16px' } }, h('h2', {}, '📱 Install on your phone'),
      h('p', { class: 'muted' }, ios ? 'In Safari tap the Share button, then “Add to Home Screen”. It opens full-screen like a normal app.' : 'Install SpendWise to your home screen. It opens full-screen like a normal app and loads instantly.'),
      !ios && h('button', { class: 'btn primary', onclick: async () => { if (!(await doInstall())) toast('Open your browser menu and choose “Install app” / “Add to Home screen”.'); } }, canInstall() ? 'Install app' : 'How to install')));
  }
  // profile
  const name = input({ value: state.user.display_name, maxlength: 60 }), cur = currencySelect(state.user.base_currency);
  root.append(h('div', { class: 'grid g2' },
    h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/me', { display_name: name.value, base_currency: cur.value }), 'Profile saved'); if (r) { await loadState(); refresh(); } } },
      h('h2', {}, 'Profile'), field('Name', name), field('Main currency', cur, 'Reports and totals are shown in this currency. Each transaction keeps its own currency.'), h('button', { class: 'btn primary' }, 'Save')),
    passwordCard()));
  // notifications
  const ps = await pushState().catch(() => ({ supported: false })); const email = input({ type: 'email', value: state.user.email || '', placeholder: 'you@example.com (optional)', maxlength: 200, autocomplete: 'email' });
  const dig = input({ type: 'checkbox', checked: state.user.digest_monthly });
  const save = () => attempt(() => post('/me/notify', { email: email.value, digest_monthly: dig.checked, notify_push: true }), 'Saved');
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, '🔔 Reminders & alerts'),
    h('p', { class: 'muted' }, 'Every morning the server checks your bills, budgets and shared budgets, and sends alerts even when the app is closed. On iPhone, add the app to your Home Screen first.'),
    h('div', { class: 'row gap wrap' },
      !ps.supported ? h('span', { class: 'muted' }, 'Push is not supported in this browser.') : !ps.server ? h('span', { class: 'muted' }, 'Push is not configured on the server.')
        : ps.subscribed ? [h('span', { class: 'status done' }, 'On for this device'), h('button', { class: 'btn sm', onclick: async () => { const r = await attempt(() => post('/push/test', {}), 'Test sent — check your notifications'); r; } }, 'Send test'), h('button', { class: 'btn sm ghost', onclick: async () => { await attempt(() => disablePush(), 'Turned off for this device'); refresh(); } }, 'Turn off')]
        : h('button', { class: 'btn primary', onclick: async () => { if (await attempt(() => enablePush(), 'Alerts turned on')) refresh(); } }, 'Turn on for this device')),
    h('form', { style: { marginTop: '14px' }, onsubmit: async (e) => { e.preventDefault(); if (await save()) { await loadState(); } } },
      field('Email (optional)', email, 'Bill reminders and your monthly summary are also emailed here when email delivery is set up on the server.'),
      h('label', { class: 'row gap', style: { margin: '8px 0 12px' } }, dig, 'Send me a monthly AI summary'), h('button', { class: 'btn' }, 'Save'))));
  // budgets
  const bcat = h('select', {}, h('option', { value: '*' }, '📦 Overall monthly budget'), state.cats.filter((c) => !['Salary', 'Other Income'].includes(c.name)).map((c) => h('option', { value: c.name }, `${c.icon} ${c.name}`))), bamt = input({ type: 'number', step: '0.01', min: '0', placeholder: `Amount in ${state.user.base_currency}` });
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Monthly budgets'),
    h('div', { class: 'list' }, state.budgets.map((b) => h('div', { class: 'item' }, h('div', { class: 'grow t' }, b.category === '*' ? '📦 Overall' : `${catMeta(b.category).icon} ${b.category}`), h('div', { class: 'amt' }, money(b.amount, state.user.base_currency)), h('button', { class: 'icon-btn', 'aria-label': 'Remove budget', onclick: async () => { await attempt(() => post('/budgets', { category: b.category, amount: 0 })); await loadState(); refresh(); } }, '✕')))),
    h('form', { class: 'row gap wrap', style: { marginTop: '10px' }, onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/budgets', { category: bcat.value, amount: bamt.value }), 'Budget saved'); if (r) { await loadState(); refresh(); } } }, bcat, bamt, h('button', { class: 'btn' }, 'Set budget'))));
  // recurring
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'card-h' }, h('h2', {}, 'Recurring'), h('button', { class: 'btn sm', onclick: recurringModal }, '＋ Add')),
    state.recurring.length ? h('div', { class: 'list' }, state.recurring.map((r) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, `🔁 ${r.title}${r.group_name ? ' · ' + r.group_name : ''}`), h('div', { class: 's' }, `${r.frequency} · next ${relDay(r.next_date)}`)), h('div', { class: 'amt' }, money(r.amount, r.currency)), h('button', { class: 'icon-btn', 'aria-label': 'Stop', onclick: async () => { if (await confirmBox('Stop this recurring item?', 'Stop')) { await attempt(() => del('/recurring/' + r.id)); await loadState(); refresh(); } } }, '✕')))) : h('p', { class: 'muted' }, 'Subscriptions, rent, salary — added automatically on their date.')));
  // categories
  const cn = input({ placeholder: 'New category', maxlength: 40 }), ci = input({ placeholder: '🏷️', maxlength: 4, style: { width: '70px' } }), cc = input({ type: 'color', value: '#6366f1', style: { width: '56px' } });
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Categories'), h('div', { class: 'row wrap gap' }, state.cats.map((c) => { const t = h('span', { class: 'tag', style: { fontSize: '.85rem', padding: '4px 10px' } }, `${c.icon} ${c.name} `, h('button', { class: 'link', 'aria-label': 'Delete ' + c.name, onclick: async () => { if (await confirmBox(`Delete “${c.name}”? Existing transactions keep their text.`)) { await attempt(() => del('/categories/' + encodeURIComponent(c.name))); await loadState(); refresh(); } } }, '×')); t.style.borderLeft = `4px solid ${c.color}`; return t; })),
    h('form', { class: 'row gap wrap', style: { marginTop: '12px' }, onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/categories', { name: cn.value, icon: ci.value || '🏷️', color: cc.value }), 'Saved'); if (r) { await loadState(); refresh(); } } }, ci, cn, cc, h('button', { class: 'btn' }, 'Add / update')),
    h('p', { class: 'muted', style: { fontSize: '.8rem' } }, 'The AI only ever picks from your categories and learns from how you categorised the same item before.')));
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'Your data'), h('p', { class: 'muted' }, 'Export everything you have recorded. Only you can see your data.'), h('div', { class: 'row gap' }, h('a', { class: 'btn', href: '/api/export?format=csv', download: '' }, '⬇ CSV'), h('a', { class: 'btn', href: '/api/export', download: '' }, '⬇ JSON'))));
  const b = state.build, built = b?.built ? new Date(b.built).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const status = h('span', { class: 'muted' });
  root.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('h2', {}, 'ℹ️ About'),
    h('div', { class: 'list' }, h('div', { class: 'item' }, h('div', { class: 'grow muted' }, 'Version'), h('div', { class: 'amt' }, b ? 'v' + b.version : 'dev')), h('div', { class: 'item' }, h('div', { class: 'grow muted' }, 'Deployed'), h('div', { class: 'amt' }, built || '—'))),
    h('div', { class: 'row gap wrap', style: { marginTop: '10px' } }, h('button', { class: 'btn', onclick: async () => { status.textContent = 'Checking…'; const r = await checkBuild(true); status.textContent = r === 'current' ? '✓ You are on the latest version.' : r === 'offline' ? 'Offline — try again later.' : r === 'updating' ? 'Updating…' : 'Could not check.'; } }, 'Check for updates'), status),
    h('p', { class: 'muted', style: { fontSize: '.8rem', marginTop: '8px' } }, 'The app also checks by itself and reloads when a new version is deployed. If a screen ever looks old, compare this version with the one I tell you after each update.')));
  return root;
}
function passwordCard() {
  const cur = input({ type: 'password', autocomplete: 'current-password' }), pw = input({ type: 'password', autocomplete: 'new-password' });
  return h('form', { class: 'card', onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/password', { current: cur.value, password: pw.value }), 'Password changed — other devices were signed out'); if (r) { cur.value = pw.value = ''; } } },
    h('h2', {}, 'Change password'), field('Current password', cur), field('New password', pw, '10+ characters with letters and numbers'), h('button', { class: 'btn primary' }, 'Update password'));
}
function recurringModal() {
  let kind = 'expense'; const title = input({ maxlength: 120, placeholder: 'e.g. Netflix, Salary' }), amount = input({ type: 'number', step: '0.01', min: '0' }), cur = currencySelect(state.user.base_currency), cat = categorySelect('Subscriptions'), freq = h('select', {}, ['monthly', 'weekly', 'yearly', 'daily'].map((f) => h('option', {}, f))), next = input({ type: 'date', value: state.today });
  const k = h('select', {}, h('option', { value: 'expense' }, 'Expense'), h('option', { value: 'income' }, 'Income'));
  const m = modal('Recurring item', h('form', { onsubmit: async (e) => { e.preventDefault(); const r = await attempt(() => post('/recurring', { title: title.value, amount: amount.value, currency: cur.value, category: cat.value, frequency: freq.value, next_date: next.value, kind: k.value }), 'Saved'); if (r) { m.close(); await loadState(); refresh(); } } },
    h('div', { class: 'fgrid' }, h('div', { class: 'full' }, field('Title', title)), field('Type', k), field('Amount', amount), field('Currency', cur), field('Category', cat), field('Repeats', freq), field('Next date', next)), h('button', { class: 'btn primary' }, 'Save')));
}
