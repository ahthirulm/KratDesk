import { h, $, clear, state, todayStr, avatar, toast, spinner } from './ui.js';
import { get, post, api } from './api.js';
import { loginView } from './views/auth.js';

const ROUTES = {
  dashboard: ['🏠', 'Home', () => import('./views/dashboard.js')], transactions: ['🧾', 'Transactions', () => import('./views/transactions.js')],
  reports: ['📊', 'Reports', () => import('./views/reports.js')], accounts: ['🏦', 'Accounts', () => import('./views/accounts.js')],
  goals: ['🎯', 'Savings', () => import('./views/goals.js')], groups: ['👥', 'Split', () => import('./views/groups.js')],
  loans: ['🤝', 'Loans', () => import('./views/loans.js')], settings: ['⚙️', 'Settings', () => import('./views/settings.js')],
  admin: ['🛡️', 'Admin', () => import('./views/admin.js')],
};
const MOBILE = ['dashboard', 'transactions', 'groups', 'reports', 'settings'];

function theme(t) { document.documentElement.dataset.theme = t; localStorage.setItem('sw-theme', t); }
theme(localStorage.getItem('sw-theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));

const app = $('#app');
let stage; let renderToken = 0;

async function boot() {
  state.today = todayStr();
  let s; try { s = await api('GET', '/session'); } catch (e) { clear(app).append(h('div', { class: 'boot' }, e.message)); return; }
  if (!s.user) return loginView(app, s.needs_setup, boot);
  if (s.user.must_change) return (await import('./views/auth.js')).forcePasswordView(app, s.user, boot);
  await loadState(); shell();
  window.addEventListener('hashchange', route); route();
  setInterval(() => { const t = todayStr(); if (t !== state.today) { state.today = t; route(); } }, 60000);
}
export async function loadState() {
  const b = await get('/bootstrap');
  Object.assign(state, { user: b.user, cats: b.categories, rates: b.rates, currencies: b.currencies, budgets: b.budgets, recurring: b.recurring, pending_loans: b.pending_loans, rates_live: b.rates_live });
  try { state.accounts = (await get('/accounts')).accounts; } catch { state.accounts = []; }
  try { state.ai = (await get('/ai/status')).ai; } catch { state.ai = false; }
}

function shell() {
  const items = Object.entries(ROUTES).filter(([k]) => k !== 'admin' || state.user.role === 'admin');
  const link = (k, v, extra) => h('a', { href: '#/' + k, data: { r: k } }, h('span', { class: 'ico' }, v[0]), h('span', {}, v[1]), extra);
  const loanBadge = () => state.pending_loans ? h('span', { class: 'badge' }, state.pending_loans) : null;
  stage = h('main', { class: 'main', id: 'stage' });
  clear(app).append(h('div', { class: 'shell' },
    h('aside', { class: 'side' }, h('div', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '' }), 'SpendWise'),
      h('nav', { class: 'nav' }, items.map(([k, v]) => link(k, v, k === 'loans' ? loanBadge() : null))),
      h('div', { class: 'foot' },
        h('div', { class: 'userbox' }, avatar(state.user.display_name), h('div', { class: 'grow' }, h('b', {}, state.user.display_name), h('small', {}, '@' + state.user.username))),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn sm grow', onclick: () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') }, '🌓 Theme'),
          h('button', { class: 'btn sm grow', onclick: async () => { await post('/logout'); location.hash = ''; location.reload(); } }, 'Sign out')))),
    stage,
    h('nav', { class: 'bottom' }, MOBILE.map((k) => link(k, ROUTES[k], k === 'groups' ? loanBadge() : null)))));
}

async function route() {
  const key = (location.hash.replace(/^#\//, '').split('?')[0].split('/')[0]) || 'dashboard';
  const def = ROUTES[key] && (key !== 'admin' || state.user.role === 'admin') ? key : 'dashboard';
  document.querySelectorAll('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === def));
  const my = ++renderToken; clear(stage).append(spinner());
  try {
    const mod = await ROUTES[def][2]();
    const node = await mod.render(location.hash.split('/').slice(2));
    if (my !== renderToken) return; clear(stage).append(node); window.scrollTo(0, 0);
  } catch (e) { if (my === renderToken) clear(stage).append(h('div', { class: 'card' }, h('b', {}, 'Could not load this page'), h('p', { class: 'muted' }, e.message), h('button', { class: 'btn', onclick: route }, 'Retry'))); }
}
export const refresh = route;
boot();
