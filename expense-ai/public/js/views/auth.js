import { h, clear, field, input, toast, icon } from '../ui.js';
import { api } from '../api.js';

const brand = (t, sub) => [h('div', { class: 'auth-logo' }, h('img', { src: '/icon.svg', alt: '', width: 56, height: 56 })), h('h1', {}, t), h('p', { class: 'muted', style: { margin: '4px 0 18px' } }, sub)];
const hero = () => h('aside', { class: 'auth-hero' }, h('img', { src: '/icon.svg', alt: '', width: 72, height: 72 }), h('h2', {}, 'Spend', h('b', {}, 'Wise')), h('p', {}, 'Your family’s private money companion.'),
  h('ul', {}, [['sparkle', 'Type it like you say it — AI files it for you'], ['users', 'Split bills, rent and loans with family'], ['calendar', 'Never miss a school fee or instalment'], ['shield', 'Private by design — only you see your data']].map(([i, t]) => h('li', {}, icon(i, 18), t))));

export function loginView(app, needsSetup, done) {
  const err = h('div', { class: 'err-t', role: 'alert' });
  const f = { token: input({ type: 'password', placeholder: 'SETUP_TOKEN from your Cloudflare settings' }), name: input({ placeholder: 'Your name' }),
    cur: input({ placeholder: 'LKR', value: 'USD', maxlength: 3 }),
    user: input({ placeholder: 'username', autocapitalize: 'none', autocomplete: 'username' }), pw: input({ type: 'password', autocomplete: needsSetup ? 'new-password' : 'current-password', placeholder: needsSetup ? 'At least 10 characters' : '' }) };
  const btn = h('button', { class: 'btn primary', style: { width: '100%', justifyContent: 'center' }, type: 'submit' }, needsSetup ? 'Create admin account' : 'Sign in');
  const submit = async (e) => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true;
    try {
      if (needsSetup) await api('POST', '/setup', { token: f.token.value, username: f.user.value, display_name: f.name.value, password: f.pw.value, currency: f.cur.value.toUpperCase() });
      else await api('POST', '/login', { username: f.user.value, password: f.pw.value });
      done();
    } catch (x) { err.textContent = x.message; btn.disabled = false; }
  };
  clear(app).append(h('div', { class: 'auth' }, hero(), h('div', { class: 'login' }, h('form', { class: 'card', onsubmit: submit },
    ...brand('SpendWise', needsSetup ? 'First run: create the administrator account.' : 'Private family expenses. Sign in to continue.'),
    needsSetup && field('Setup token', f.token), needsSetup && field('Your name', f.name), needsSetup && field('Default currency (3 letters)', f.cur),
    field('Username', f.user), field('Password', f.pw), err, btn,
    !needsSetup && h('p', { class: 'muted', style: { fontSize: '.8rem', marginTop: '14px' } }, 'No sign-up here. Ask your administrator for an account.')))));
  f.user.focus();
}

export function forcePasswordView(app, user, done) {
  const err = h('div', { class: 'err-t', role: 'alert' });
  const cur = input({ type: 'password', autocomplete: 'current-password' }), pw = input({ type: 'password', autocomplete: 'new-password' }), pw2 = input({ type: 'password', autocomplete: 'new-password' });
  clear(app).append(h('div', { class: 'login' }, h('form', { class: 'card', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = '';
    if (pw.value !== pw2.value) return (err.textContent = 'Passwords do not match');
    try { await api('POST', '/password', { current: cur.value, password: pw.value }); toast('Password updated'); done(); } catch (x) { err.textContent = x.message; }
  } }, ...brand('Set a new password', `Welcome ${user.display_name}. Replace the temporary password you were given.`),
    field('Temporary password', cur), field('New password', pw, '10+ characters with letters and numbers, or a 16+ character passphrase'), field('Repeat new password', pw2), err,
    h('button', { class: 'btn primary', type: 'submit' }, 'Save and continue'))));
}
