import { bad, forbidden, notFound, json, str, uid, now, amountMinor, USERNAME_RE } from '../util.js';
import { hashPassword, randomPassword, passwordProblem } from '../crypto.js';
import { login, createSession, destroySession, killAllSessions, setPassword, audit, sessionCookie } from '../auth.js';
import { getRates } from '../fx.js';
import { aiAvailable } from '../ai.js';
import { tripFor, getCategories, ensureCategory, accountList, goalList, buildReport, spendRows } from '../data.js';
import { isCurrency, toUsdMinor, CURRENCIES } from '../../shared/currencies.js';
import { isDate, addDays, nextOccurrence } from '../../shared/money.js';
import { computeSplits } from '../../shared/money.js';

const digits4 = (v) => { const g = [...new Set(String(v || '').match(/\b\d{4}\b/g) || [])].slice(0, 4); return g.length ? g.join(',') : null; };   // several cards/numbers may point at one account
const publicUser = (u) => ({ id: u.id, username: u.username, display_name: u.display_name, role: u.role, must_change: !!u.must_change, base_currency: u.base_currency, email: u.email || '', digest_monthly: !!u.digest_monthly, notify_push: u.notify_push !== 0 });
const today = (ctx) => (isDate(ctx.body?.today) ? ctx.body.today : isDate(ctx.url.searchParams.get('today')) ? ctx.url.searchParams.get('today') : new Date().toISOString().slice(0, 10));
export { today };

// ------------------------------------------------------------------ auth
export const authRoutes = {
  'GET /session': async ({ env, user }) => {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM users').first();
    return json({ user: user ? publicUser(user) : null, needs_setup: n.n === 0 });
  },
  'POST /setup': async ({ env, body, url, req }) => {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM users').first();
    if (n.n > 0) throw forbidden('Already set up');
    if (!env.SETUP_TOKEN || body.token !== env.SETUP_TOKEN) throw forbidden('Invalid setup token');
    const username = str(body.username, 'Username', { min: 3, max: 32 }).toLowerCase();
    if (!USERNAME_RE.test(username)) throw bad('Username: 3-32 letters, numbers, . _ -');
    const pw = String(body.password || ''); const prob = passwordProblem(pw, username); if (prob) throw bad(prob);
    const id = uid(); const h = await hashPassword(pw, env.APP_SECRET);
    await env.DB.prepare('INSERT INTO users(id,username,display_name,role,pass_hash,pass_salt,pass_iter,base_currency,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(id, username, str(body.display_name, 'Name', { min: 1, max: 60 }), 'admin', h.pass_hash, h.pass_salt, h.pass_iter, isCurrency(body.currency) ? body.currency : 'USD', now()).run();
    await audit(env, id, 'setup', id);
    return json({ ok: true }, 200, { 'set-cookie': await createSession(env, url, id, req.headers.get('user-agent')) });
  },
  'POST /login': async ({ env, body, url, req, ip }) => {
    const u = await login(env, str(body.username, 'Username', { min: 1, max: 64 }), String(body.password || '').slice(0, 200), ip);
    return json({ user: publicUser(u) }, 200, { 'set-cookie': await createSession(env, url, u.id, req.headers.get('user-agent')) });
  },
  'POST /logout': async ({ env, req, url }) => { await destroySession(env, req, url); return json({ ok: true }, 200, { 'set-cookie': sessionCookie(url, '', 0) }); },
  'POST /password': async ({ env, user, body, ip, url, req }) => {
    const { verifyPassword } = await import('../crypto.js');
    const full = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
    if (!(await verifyPassword(String(body.current || ''), full, env.APP_SECRET))) throw new (await import('../util.js')).HttpError(401, 'Current password is wrong');
    const pw = String(body.password || ''); const prob = passwordProblem(pw, user.username); if (prob) throw bad(prob);
    if (pw === body.current) throw bad('Choose a different password');
    await setPassword(env, user.id, pw, false);
    await killAllSessions(env, user.id);               // sign out everywhere, then keep this device signed in
    await audit(env, user.id, 'password_change', user.id);
    return json({ ok: true }, 200, { 'set-cookie': await createSession(env, url, user.id, req.headers.get('user-agent')) });
  },
  'POST /me': async ({ env, user, body }) => {
    const name = str(body.display_name, 'Name', { min: 1, max: 60 });
    const cur = isCurrency(body.base_currency) ? body.base_currency : user.base_currency;
    await env.DB.prepare('UPDATE users SET display_name=?,base_currency=? WHERE id=?').bind(name, cur, user.id).run();
    return json({ ok: true });
  },
};

// ------------------------------------------------------------------ admin (never exposes anyone's financial data)
export const adminRoutes = {
  'GET /admin/users': async ({ env }) => json({ users: (await env.DB.prepare('SELECT id,username,display_name,role,disabled,must_change,created_at,last_login FROM users ORDER BY created_at').all()).results }),
  'POST /admin/users': async ({ env, user, body }) => {
    const username = str(body.username, 'Username', { min: 3, max: 32 }).toLowerCase();
    if (!USERNAME_RE.test(username)) throw bad('Username: 3-32 letters, numbers, . _ -');
    if (await env.DB.prepare('SELECT 1 FROM users WHERE username=?').bind(username).first()) throw bad('Username already taken');
    const temp = randomPassword(); const h = await hashPassword(temp, env.APP_SECRET); const id = uid();
    await env.DB.prepare('INSERT INTO users(id,username,display_name,role,pass_hash,pass_salt,pass_iter,must_change,base_currency,created_at) VALUES(?,?,?,?,?,?,?,1,?,?)')
      .bind(id, username, str(body.display_name, 'Name', { min: 1, max: 60 }), body.role === 'admin' ? 'admin' : 'user', h.pass_hash, h.pass_salt, h.pass_iter, isCurrency(body.base_currency) ? body.base_currency : 'USD', now()).run();
    await audit(env, user.id, 'user_create', id, username);
    return json({ id, username, temp_password: temp });
  },
  'POST /admin/users/:id/reset': async ({ env, user, params }) => {
    const t = await env.DB.prepare('SELECT id,username FROM users WHERE id=?').bind(params.id).first(); if (!t) throw notFound();
    const temp = randomPassword();
    await setPassword(env, t.id, temp, true); await killAllSessions(env, t.id);
    await env.DB.prepare('DELETE FROM login_attempts WHERE key=?').bind('u:' + t.username).run();
    await audit(env, user.id, 'password_reset', t.id, t.username);
    return json({ username: t.username, temp_password: temp });
  },
  'POST /admin/users/:id/disable': async ({ env, user, params, body }) => {
    if (params.id === user.id) throw bad('You cannot disable yourself');
    const t = await env.DB.prepare('SELECT id,role,disabled FROM users WHERE id=?').bind(params.id).first(); if (!t) throw notFound();
    await env.DB.prepare('UPDATE users SET disabled=? WHERE id=?').bind(body.disabled ? 1 : 0, t.id).run();
    if (body.disabled) await killAllSessions(env, t.id);
    await audit(env, user.id, body.disabled ? 'user_disable' : 'user_enable', t.id);
    return json({ ok: true });
  },
  'POST /admin/users/:id/role': async ({ env, user, params, body }) => {
    if (params.id === user.id) throw bad('You cannot change your own role');
    await env.DB.prepare('UPDATE users SET role=? WHERE id=?').bind(body.role === 'admin' ? 'admin' : 'user', params.id).run();
    await audit(env, user.id, 'role_change', params.id, body.role);
    return json({ ok: true });
  },
  'GET /admin/audit': async ({ env }) => json({ log: (await env.DB.prepare(
    `SELECT a.at,a.action,a.detail,u.username actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 100`).all()).results }),
};

// ------------------------------------------------------------------ people lookup (exact username only: nobody can browse the user list)
export const peopleRoutes = {
  'GET /people': async ({ env, user, url }) => {
    const q = (url.searchParams.get('username') || '').trim().toLowerCase();
    if (!USERNAME_RE.test(q)) return json({ person: null });
    const p = await env.DB.prepare('SELECT id,username,display_name FROM users WHERE username=? AND disabled=0 AND id<>?').bind(q, user.id).first();
    return json({ person: p || null });
  },
};

// ------------------------------------------------------------------ bootstrap, rates, categories, budgets
async function materializeRecurring(env, user, t, rates) {
  const { results } = await env.DB.prepare('SELECT * FROM recurring WHERE user_id=? AND active=1 AND next_date<=?').bind(user.id, t).all();
  for (const r of results) {
    let d = r.next_date, guard = 0; const stmts = [];
    while (d <= t && guard++ < 60) {
      if (r.group_id) {
        const { createGroupExpense } = await import('./groups.js');
        await createGroupExpense(env, user, r.group_id, { title: r.title, amount: r.amount / 100, currency: r.currency, date: d, category: r.category,
          paid_by: user.id, split_mode: r.split_mode, parts: JSON.parse(r.split_json || '[]'), note: 'Recurring', recurring_run: true }, rates);
      } else stmts.push(env.DB.prepare('INSERT INTO expenses(id,user_id,kind,title,amount,currency,amount_usd,category,date,source,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid(), user.id, r.kind, r.title, r.amount, r.currency, toUsdMinor(r.amount, r.currency, rates), r.category, d, 'recurring', now()));
      d = nextOccurrence(d, r.frequency);
    }
    stmts.push(env.DB.prepare('UPDATE recurring SET next_date=? WHERE id=?').bind(d, r.id));
    await env.DB.batch(stmts);
  }
}

export const miscRoutes = {
  'GET /bootstrap': async ({ env, user, url }) => {
    const t = today({ url }); const { rates, live } = await getRates(env);
    await materializeRecurring(env, user, t, rates);
    await (await import('./bills.js')).runAutopay(env, user, t, rates);
    // everything the app needs on start in ONE round trip, queries run in parallel
    const [categories, budgets, recurring, pending, due, unread, trip, accounts] = await Promise.all([
      getCategories(env, user.id),
      env.DB.prepare('SELECT category,amount FROM budgets WHERE user_id=?').bind(user.id).all(),
      env.DB.prepare('SELECT r.*,g.name group_name FROM recurring r LEFT JOIN groups g ON g.id=r.group_id WHERE r.user_id=? ORDER BY next_date').bind(user.id).all(),
      env.DB.prepare("SELECT COUNT(*) n FROM loans WHERE status='pending' AND created_by<>? AND (lender_id=? OR borrower_id=?)").bind(user.id, user.id, user.id).first(),
      env.DB.prepare("SELECT COUNT(*) n FROM bills WHERE user_id=? AND active=1 AND next_due <= date(?, '+' || remind_days || ' days')").bind(user.id, t).first(),
      env.DB.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL').bind(user.id).first(),
      tripFor(env, user.id, t),
      accountList(env, user, rates)]);
    return json({ unread: unread.n, trip, bills_due: due.n, user: publicUser(user), categories, budgets: budgets.results, recurring: recurring.results, rates, rates_live: live, currencies: CURRENCIES, pending_loans: pending.n, accounts, ai: aiAvailable(env) });
  },
  'GET /rates': async ({ env }) => json(await getRates(env)),

  'POST /categories': async ({ env, user, body }) => {
    const name = str(body.name, 'Name', { min: 1, max: 40 });
    const icon = str(body.icon || '🏷️', 'Icon', { max: 8 }); const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#6366f1';
    await env.DB.prepare('INSERT INTO categories(user_id,name,icon,color) VALUES(?,?,?,?) ON CONFLICT(user_id,name) DO UPDATE SET icon=excluded.icon,color=excluded.color').bind(user.id, name, icon, color).run();
    return json({ ok: true });
  },
  'DELETE /categories/:name': async ({ env, user, params }) => {
    await env.DB.prepare('DELETE FROM categories WHERE user_id=? AND name=?').bind(user.id, decodeURIComponent(params.name)).run(); return json({ ok: true });
  },
  'POST /budgets': async ({ env, user, body }) => {
    const cat = str(body.category || '*', 'Category', { max: 40 });
    if (!body.amount || Number(body.amount) <= 0) { await env.DB.prepare('DELETE FROM budgets WHERE user_id=? AND category=?').bind(user.id, cat).run(); return json({ ok: true }); }
    await env.DB.prepare('INSERT INTO budgets(user_id,category,amount) VALUES(?,?,?) ON CONFLICT(user_id,category) DO UPDATE SET amount=excluded.amount').bind(user.id, cat, amountMinor(body.amount)).run();
    return json({ ok: true });
  },
  'POST /recurring': async ({ env, user, body }) => {
    const cur = isCurrency(body.currency) ? body.currency : user.base_currency;
    if (!['daily', 'weekly', 'monthly', 'yearly'].includes(body.frequency)) throw bad('Pick a frequency');
    if (!isDate(body.next_date)) throw bad('Pick a start date');
    let gid = null, mode = null, split = null;
    if (body.group_id) {
      if (!(await env.DB.prepare('SELECT 1 FROM group_members WHERE group_id=? AND user_id=?').bind(body.group_id, user.id).first())) throw forbidden();
      gid = body.group_id; mode = body.split_mode || 'equal'; split = JSON.stringify((body.parts || []).slice(0, 50).map((p) => ({ user_id: String(p.user_id), value: Number(p.value) || 0 })));
    }
    await ensureCategory(env, user.id, str(body.category || 'Other', 'Category', { max: 40 }), body.kind);
    await env.DB.prepare('INSERT INTO recurring(id,user_id,title,amount,currency,category,kind,frequency,next_date,group_id,split_mode,split_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid(), user.id, str(body.title, 'Title', { min: 1, max: 120 }), amountMinor(body.amount), cur, str(body.category || 'Other', 'Category', { max: 40 }), body.kind === 'income' ? 'income' : 'expense', body.frequency, body.next_date, gid, mode, split).run();
    return json({ ok: true });
  },
  'DELETE /recurring/:id': async ({ env, user, params }) => { await env.DB.prepare('DELETE FROM recurring WHERE id=? AND user_id=?').bind(params.id, user.id).run(); return json({ ok: true }); },
};

// ------------------------------------------------------------------ accounts, transfers
export const accountRoutes = {
  'GET /accounts': async ({ env, user }) => { const { rates } = await getRates(env); return json({ accounts: await accountList(env, user, rates) }); },
  'POST /accounts': async ({ env, user, body }) => {
    const cur = isCurrency(body.currency) ? body.currency : user.base_currency;
    const type = ['bank', 'cash', 'card', 'wallet', 'savings'].includes(body.type) ? body.type : 'bank';
    const opening = Math.round(Number(body.opening_balance || 0) * 100);
    if (!Number.isFinite(opening) || Math.abs(opening) > 1e13) throw bad('Invalid opening balance');
    const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : '#6366f1';
    const last4 = digits4(body.last4);
    const limit = type === 'card' && Number(body.credit_limit) > 0 ? Math.round(Number(body.credit_limit) * 100) : null;
    if (body.id) {
      const r = await env.DB.prepare('UPDATE accounts SET name=?,type=?,opening_balance=?,color=?,archived=?,credit_limit=?,last4=? WHERE id=? AND user_id=?')
        .bind(str(body.name, 'Name', { min: 1, max: 60 }), type, opening, color, body.archived ? 1 : 0, limit, last4, body.id, user.id).run();
      if (!r.meta.changes) throw notFound(); return json({ ok: true });
    }
    if (await env.DB.prepare('SELECT 1 FROM accounts WHERE user_id=? AND lower(name)=lower(?) AND archived=0').bind(user.id, str(body.name, 'Name', { min: 1, max: 60 })).first()) throw bad('You already have an account with that name');
    const id = uid();
    await env.DB.prepare('INSERT INTO accounts(id,user_id,name,type,currency,opening_balance,color,created_at,credit_limit,last4) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .bind(id, user.id, str(body.name, 'Name', { min: 1, max: 60 }), type, cur, opening, color, now(), limit, last4).run();
    return json({ id });
  },
  // create-or-set: an existing account with the same name gets its balance corrected, otherwise a new account is made
  'POST /accounts/batch': async ({ env, user, body }) => {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 10); if (!items.length) throw bad('Nothing to add');
    const { rates } = await getRates(env); const existing = await accountList(env, user, rates); const done = [];
    for (const it of items) {
      const name = str(it.name, 'Name', { min: 1, max: 60 }), hasBal = it.balance != null, bal = hasBal ? Math.round(Number(it.balance) * 100) : 0; if (!Number.isFinite(bal) || Math.abs(bal) > 1e13) throw bad('Invalid balance');
      const lim = Number(it.limit) > 0 ? Math.round(Number(it.limit) * 100) : null, l4 = digits4(it.last4);
      const hit = existing.find((a) => a.name.toLowerCase() === name.toLowerCase() && !a.archived);
      if (hit) { await env.DB.prepare('UPDATE accounts SET opening_balance=opening_balance+?,credit_limit=COALESCE(?,credit_limit),last4=? WHERE id=? AND user_id=?').bind(hasBal ? bal - hit.balance : 0, lim, digits4(`${hit.last4 || ''} ${l4 || ''}`), hit.id, user.id).run(); done.push({ name: hit.name, action: 'updated' }); }
      else {
        const type = ['bank', 'cash', 'card', 'wallet', 'savings'].includes(it.type) ? it.type : 'bank';
        await env.DB.prepare('INSERT INTO accounts(id,user_id,name,type,currency,opening_balance,color,created_at,credit_limit,last4) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(uid(), user.id, name, type, isCurrency(it.currency) ? it.currency : user.base_currency, bal, '#6366f1', now(), type === 'card' ? lim : null, l4).run();
        done.push({ name, action: 'created' }); existing.push({ name, balance: bal, archived: 0, last4: l4 });
      }
    }
    return json({ done });
  },
  'DELETE /accounts/:id': async ({ env, user, params }) => {
    await env.DB.batch([
      env.DB.prepare('UPDATE expenses SET account_id=NULL WHERE user_id=? AND account_id=?').bind(user.id, params.id),
      env.DB.prepare('DELETE FROM accounts WHERE id=? AND user_id=?').bind(params.id, user.id)]);
    return json({ ok: true });
  },
  'GET /transfers': async ({ env, user }) => json({ transfers: (await env.DB.prepare('SELECT * FROM transfers WHERE user_id=? ORDER BY date DESC,created_at DESC LIMIT 100').bind(user.id).all()).results }),
  'POST /transfers': async ({ env, user, body }) => {
    const { rates } = await getRates(env);
    const [a, b] = await Promise.all(['from_account', 'to_account'].map((k) => env.DB.prepare('SELECT id,currency FROM accounts WHERE id=? AND user_id=?').bind(String(body[k]), user.id).first()));
    if (!a || !b) throw notFound('Account not found'); if (a.id === b.id) throw bad('Pick two different accounts');
    if (!isDate(body.date)) throw bad('Invalid date');
    const from = amountMinor(body.amount);
    const to = body.amount_to ? amountMinor(body.amount_to) : (await import('../../shared/currencies.js')).convertMinor(from, a.currency, b.currency, rates);
    await env.DB.prepare('INSERT INTO transfers(id,user_id,from_account,to_account,amount_from,amount_to,date,note,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(uid(), user.id, a.id, b.id, from, to, body.date, str(body.note, 'Note', { max: 200, optional: true }), now()).run();
    return json({ ok: true });
  },
  'DELETE /transfers/:id': async ({ env, user, params }) => { await env.DB.prepare('DELETE FROM transfers WHERE id=? AND user_id=?').bind(params.id, user.id).run(); return json({ ok: true }); },
};

// ------------------------------------------------------------------ savings goals
export const goalRoutes = {
  'GET /goals': async ({ env, user, url }) => json({ goals: await goalList(env, user, today({ url })) }),
  'POST /goals': async ({ env, user, body }) => {
    const cur = isCurrency(body.currency) ? body.currency : user.base_currency;
    if (body.deadline && !isDate(body.deadline)) throw bad('Invalid deadline');
    let acc = null;
    if (body.account_id) { acc = await env.DB.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').bind(String(body.account_id), user.id).first(); if (!acc) throw notFound('Account not found'); }
    const vals = [str(body.name, 'Name', { min: 1, max: 60 }), str(body.icon || '🎯', 'Icon', { max: 8 }), amountMinor(body.target, 'target'), cur, body.deadline || null, acc?.id || null];
    if (body.id) {
      const r = await env.DB.prepare('UPDATE goals SET name=?,icon=?,target=?,currency=?,deadline=?,account_id=? WHERE id=? AND user_id=?').bind(...vals, body.id, user.id).run();
      if (!r.meta.changes) throw notFound(); return json({ ok: true });
    }
    const id = uid();
    await env.DB.prepare('INSERT INTO goals(id,user_id,name,icon,target,currency,deadline,account_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id, user.id, ...vals, now()).run();
    return json({ id });
  },
  'DELETE /goals/:id': async ({ env, user, params }) => { await env.DB.prepare('DELETE FROM goals WHERE id=? AND user_id=?').bind(params.id, user.id).run(); return json({ ok: true }); },
  'POST /goals/:id/contribute': async ({ env, user, params, body }) => {
    const g = await env.DB.prepare('SELECT id FROM goals WHERE id=? AND user_id=?').bind(params.id, user.id).first(); if (!g) throw notFound();
    if (!isDate(body.date)) throw bad('Invalid date');
    const amt = Math.round(Number(body.amount) * 100);
    if (!Number.isFinite(amt) || amt === 0 || Math.abs(amt) > 1e13) throw bad('Enter an amount (negative to withdraw)');
    if (amt < 0) {
      const s = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) s FROM goal_contributions WHERE goal_id=?').bind(g.id).first();
      if (s.s + amt < 0) throw bad('Cannot withdraw more than saved');
    }
    await env.DB.prepare('INSERT INTO goal_contributions(id,goal_id,amount,date,note,created_at) VALUES(?,?,?,?,?,?)').bind(uid(), g.id, amt, body.date, str(body.note, 'Note', { max: 200, optional: true }), now()).run();
    return json({ ok: true });
  },
  'DELETE /goals/:id/contributions/:cid': async ({ env, user, params }) => {
    await env.DB.prepare('DELETE FROM goal_contributions WHERE id=? AND goal_id IN (SELECT id FROM goals WHERE id=? AND user_id=?)').bind(params.cid, params.id, user.id).run(); return json({ ok: true });
  },
};

// ------------------------------------------------------------------ reports + export
export const reportRoutes = {
  'GET /reports': async ({ env, user, url }) => {
    const t = today({ url }); const sp = url.searchParams;
    const from = isDate(sp.get('from')) ? sp.get('from') : t.slice(0, 8) + '01', to = isDate(sp.get('to')) ? sp.get('to') : t;
    if (from > to) throw bad('Start date is after end date');
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 800) throw bad('Range too long (max ~2 years)');
    const { rates } = await getRates(env);
    const report = await buildReport(env, user, from, to, t, rates);
    const { results: budgets } = await env.DB.prepare('SELECT category,amount FROM budgets WHERE user_id=?').bind(user.id).all();
    const spent = new Map(report.by_category.map((c) => [c.category, c.total]));
    const monthLike = report.days <= 31;
    report.budgets = budgets.map((b) => ({ category: b.category, amount: b.amount, spent: b.category === '*' ? report.totals.expense : spent.get(b.category) || 0 })).map((b) => ({ ...b, applies: monthLike }));
    return json(report);
  },
  'GET /export': async ({ env, user, url }) => {
    const { results } = await env.DB.prepare('SELECT date,kind,title,category,amount,currency,note FROM expenses WHERE user_id=? ORDER BY date DESC').bind(user.id).all();
    if (url.searchParams.get('format') === 'csv') {
      const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // CSV-injection safe
      const csv = ['date,type,title,category,amount,currency,note', ...results.map((r) => [r.date, r.kind, r.title, r.category, (r.amount / 100).toFixed(2), r.currency, r.note].map(esc).join(','))].join('\n');
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="expenses.csv"', 'cache-control': 'no-store' } });
    }
    const [accounts, goals] = await Promise.all([env.DB.prepare('SELECT * FROM accounts WHERE user_id=?').bind(user.id).all(), env.DB.prepare('SELECT * FROM goals WHERE user_id=?').bind(user.id).all()]);
    return new Response(JSON.stringify({ exported_at: new Date().toISOString(), user: publicUser(user), expenses: results, accounts: accounts.results, goals: goals.results }, null, 2),
      { headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="spendwise-export.json"', 'cache-control': 'no-store' } });
  },
};
export { spendRows, computeSplits, addDays };
