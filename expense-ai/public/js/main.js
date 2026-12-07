import { h, $, clear, state, todayStr, avatar, toast, spinner, icon, skeleton } from './ui.js';
import { get, post, api } from './api.js';
import { loginView } from './views/auth.js';
import { modal } from './ui.js';

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
export const canInstall = () => !!installEvt;
export const doInstall = async () => { if (!installEvt) return false; installEvt.prompt(); await installEvt.userChoice; installEvt = null; return true; };
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const ROUTES = {
  dashboard: ['home', 'Home', () => import('./views/dashboard.js')], transactions: ['list', 'Transactions', () => import('./views/transactions.js')],
  bills: ['calendar', 'Bills', () => import('./views/bills.js')], reports: ['chart', 'Reports', () => import('./views/reports.js')], accounts: ['bank', 'Accounts', () => import('./views/accounts.js')],
  goals: ['target', 'Savings', () => import('./views/goals.js')], groups: ['users', 'Split', () => import('./views/groups.js')],
  loans: ['swap', 'Loans', () => import('./views/loans.js')], trips: ['plane', 'Trips', () => import('./views/trips.js')], inbox: ['bell', 'Alerts', () => import('./views/inbox.js')], settings: ['sliders', 'Settings', () => import('./views/settings.js')],
  admin: ['shield', 'Admin', () => import('./views/admin.js')],
};
const MOBILE = ['dashboard', 'transactions', 'groups', 'reports'];
const MORE = ['inbox', 'bills', 'accounts', 'goals', 'loans', 'trips', 'settings', 'admin'];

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
  window.addEventListener('hashchange', route); route(); checkReminders();
  // warm every screen in the background so tapping a tab is instant
  (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => Object.values(ROUTES).forEach((r) => r[2]().catch(() => {})));
  setInterval(() => { const t = todayStr(); if (t !== state.today) { state.today = t; route(); } }, 60000);
}
let stateAt = 0;
export async function loadState() {
  const b = await get('/bootstrap');
  Object.assign(state, { user: b.user, cats: b.categories, rates: b.rates, currencies: b.currencies, budgets: b.budgets, recurring: b.recurring, pending_loans: b.pending_loans, bills_due: b.bills_due, unread: b.unread, trip: b.trip, rates_live: b.rates_live, accounts: b.accounts || [], ai: !!b.ai });
  stateAt = Date.now();
}
/** for page renders: reuse state fetched in the last 20 s instead of asking the server again */
export const ensureState = () => (Date.now() - stateAt < 20000 ? Promise.resolve() : loadState());

/** Manual refresh: picks up a new deployment if there is one, otherwise reloads fresh data. */
export async function refreshApp(btn) {
  btn?.classList.add('spin'); const r = await checkBuild(true);
  if (r !== 'updating') { try { await loadState(); await route(); toast(r === 'offline' ? 'Offline — showing saved data' : 'Up to date', { ms: 1800 }); } catch (e) { toast(e.message || 'Could not refresh', { kind: 'err' }); } }
  btn?.classList.remove('spin');
}
function shell() {
  const items = Object.entries(ROUTES).filter(([k]) => k !== 'admin' || state.user.role === 'admin');
  const link = (k, v, extra) => h('a', { href: '#/' + k, data: { r: k } }, h('span', { class: 'ico' }, icon(v[0], 20)), h('span', {}, v[1]), extra);
  const loanBadge = () => state.pending_loans ? h('span', { class: 'badge' }, state.pending_loans) : null;
  stage = h('main', { class: 'main', id: 'stage' });
  clear(app).append(h('div', { class: 'shell' },
    h('aside', { class: 'side' }, h('div', { class: 'brand' }, h('img', { src: '/icon.svg', alt: '', width: 36, height: 36 }), h('span', {}, 'Spend', h('b', {}, 'Wise'))),
      h('nav', { class: 'nav' }, items.map(([k, v]) => link(k, v, k === 'loans' ? loanBadge() : k === 'bills' && state.bills_due ? h('span', { class: 'badge' }, state.bills_due) : k === 'inbox' && state.unread ? h('span', { class: 'badge' }, state.unread) : null))),
      h('div', { class: 'foot' },
        h('div', { class: 'userbox' }, avatar(state.user.display_name), h('div', { class: 'grow' }, h('b', {}, state.user.display_name), h('small', {}, '@' + state.user.username))),
        h('div', { class: 'row gap' },
          h('button', { class: 'btn sm grow', 'aria-label': 'Refresh', onclick: (e) => refreshApp(e.currentTarget) }, h('span', { class: 'row gap', style: { justifyContent: 'center' } }, icon('refresh', 16), 'Refresh')),
          h('button', { class: 'btn sm grow', onclick: () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') }, h('span', { class: 'row gap', style: { justifyContent: 'center' } }, icon('moon', 16), 'Theme')),
          h('button', { class: 'btn sm grow', onclick: async () => { await post('/logout'); location.hash = ''; location.reload(); } }, 'Sign out')))),
    stage,
    h('button', { class: 'rfr', 'aria-label': 'Refresh', title: 'Refresh', onclick: (e) => refreshApp(e.currentTarget) }, icon('refresh', 18)),
    h('a', { class: 'fab', href: '#/dashboard', 'aria-label': 'Quick add', onclick: () => setTimeout(() => document.querySelector('.ai input')?.focus(), 350) }, icon('plus', 26)),
    h('nav', { class: 'bottom' }, MOBILE.map((k) => link(k, ROUTES[k], null)),
      h('a', { href: '#', class: 'more-btn', onclick: (e) => { e.preventDefault(); openMore(); } }, h('span', { class: 'ico' }, icon('menu', 22)), h('span', {}, 'More'), (state.pending_loans + state.bills_due + state.unread) ? h('span', { class: 'badge dot' }, state.pending_loans + state.bills_due + state.unread) : null))));
}

function openMore() {
  const m = modal('More', h('div', { class: 'more-grid' },
    MORE.filter((k) => k !== 'admin' || state.user.role === 'admin').map((k) => h('a', { class: 'more-item', href: '#/' + k, onclick: () => m.close() }, h('span', { class: 'ico' }, icon(ROUTES[k][0], 24)), ROUTES[k][1], k === 'loans' && state.pending_loans ? h('span', { class: 'badge' }, state.pending_loans) : k === 'bills' && state.bills_due ? h('span', { class: 'badge' }, state.bills_due) : k === 'inbox' && state.unread ? h('span', { class: 'badge' }, state.unread) : null)),
    h('button', { class: 'more-item', onclick: () => theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark') }, h('span', { class: 'ico' }, icon('moon', 24)), 'Theme'),
    h('button', { class: 'more-item', onclick: async () => { await post('/logout'); location.hash = ''; location.reload(); } }, h('span', { class: 'ico' }, icon('logout', 24)), 'Sign out')));
}

async function route() {
  const key = (location.hash.replace(/^#\//, '').split('?')[0].split('/')[0]) || 'dashboard';
  const def = ROUTES[key] && (key !== 'admin' || state.user.role === 'admin') ? key : 'dashboard';
  document.querySelectorAll('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === def));
  const my = ++renderToken; clear(stage).append(skeleton());
  try {
    const mod = await ROUTES[def][2]();
    const node = await mod.render(location.hash.split('/').slice(2));
    if (my !== renderToken) return; clear(stage).append(node); node.classList?.add('enter'); window.scrollTo(0, 0);
  } catch (e) { if (my === renderToken) clear(stage).append(h('div', { class: 'card' }, h('b', {}, 'Could not load this page'), h('p', { class: 'muted' }, e.message), h('button', { class: 'btn', onclick: route }, 'Retry'))); }
}
export const refresh = route;
boot();

// ---- reminders: app-icon badge + (opt-in) notification when the app is opened. Background push needs a server cron, see README.
async function dueBills() { try { const { bills } = await get('/bills'); return bills.filter((b) => b.active && ['overdue', 'due_today', 'soon'].includes(b.status)); } catch { return []; } }
async function checkReminders() {
  const due = await dueBills();
  try { due.length ? navigator.setAppBadge?.(due.length) : navigator.clearAppBadge?.(); } catch { /* unsupported */ }
  if (!due.length || !('Notification' in window) || Notification.permission !== 'granted' || localStorage.getItem('sw-notified') === state.today) return;
  localStorage.setItem('sw-notified', state.today);
  const first = due.slice(0, 3).map((b) => `${b.title} (${b.status === 'overdue' ? 'overdue' : b.days_until === 0 ? 'today' : 'in ' + b.days_until + 'd'})`).join(', ');
  const reg = await navigator.serviceWorker?.getRegistration();
  const opts = { body: first + (due.length > 3 ? ` +${due.length - 3} more` : ''), icon: '/icon-192.png', badge: '/icon-192.png', tag: 'bills', data: { url: '/#/bills' } };
  reg ? reg.showNotification('SpendWise · payments due', opts) : new Notification('SpendWise · payments due', opts);
}
export async function enableReminders() {
  if (!('Notification' in window)) return 'Notifications are not supported on this device/browser.';
  const r = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (r !== 'granted') return 'Notifications are blocked. Allow them in your browser/site settings.';
  localStorage.removeItem('sw-notified'); await checkReminders(); return 'On — you will be notified when payments are due each time you open the app.';
}

// ---- auto-update: an app left open for days keeps old JS modules in memory. Notice a new deployment and reload (never while you are typing or a dialog is open).
let buildId = null, nagged = false;
export async function checkBuild(manual) {
  try {
    const r = await fetch('/version.json', { cache: 'no-store' }); if (!r.ok) return manual ? 'unknown' : undefined; const info = await r.json(); const { v } = info;
    if (buildId == null) { buildId = v; state.build = info; return manual ? 'current' : undefined; }
    state.latest = info;
    if (v === buildId) return manual ? 'current' : undefined;
    if (manual) { location.reload(); return 'updating'; }
    const busy = document.querySelector('.backdrop, input:focus, textarea:focus, select:focus');
    if (!busy) { location.reload(); return; }
    if (!nagged) { nagged = true; toast('A new version is ready — it will load when you close this dialog or reopen the app.', { ms: 8000 }); }
    return 'pending';
  } catch { return manual ? 'offline' : undefined; /* offline */ }
}
checkBuild(); setInterval(checkBuild, 2 * 60 * 1000);
const recheck = () => { checkBuild(); navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {}); };
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && recheck());
addEventListener('pageshow', (e) => e.persisted && recheck()); addEventListener('online', recheck); addEventListener('focus', recheck);

// ---- pull down to refresh (installed phone apps have no browser refresh button)
(() => {
  let y0 = null, ptr = null;
  addEventListener('touchstart', (e) => { y0 = window.scrollY <= 0 && !document.querySelector('.backdrop') ? e.touches[0].clientY : null; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (y0 == null) return; const d = e.touches[0].clientY - y0;
    if (d > 70) { if (!ptr) { ptr = h('div', { id: 'ptr' }, '↻ Release to refresh'); document.body.append(ptr); requestAnimationFrame(() => ptr.classList.add('show')); } } else if (ptr) { ptr.remove(); ptr = null; }
  }, { passive: true });
  addEventListener('touchend', async () => {
    if (!ptr) { y0 = null; return; } const el = ptr; ptr = null; y0 = null; el.textContent = 'Refreshing…';
    const r = await checkBuild(true); if (r !== 'updating') { try { await loadState(); await route(); } catch { /* offline */ } }
    el.classList.remove('show'); setTimeout(() => el.remove(), 250);
  });
})();
