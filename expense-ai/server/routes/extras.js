// Notifications/push, receipt scan, bank-statement import, travel mode, shared budgets.
import { bad, notFound, forbidden, json, str, uid, now, amountMinor, HttpError } from '../util.js';
import { getRates } from '../fx.js';
import { getCategories, ensureCategory, tripFor } from '../data.js';
import { aiAvailable, useAiQuota, categorize } from '../ai.js';
import { isCurrency, toUsdMinor, convertMinor } from '../../shared/currencies.js';
import { isDate, addDays } from '../../shared/money.js';
import { guessCategory } from '../../shared/parse.js';
import { pushConfigured } from '../push.js';
import { notify, pushToUser } from '../notify.js';
import { runDaily } from '../jobs.js';
import { requireMember } from './groups.js';
import { findDuplicate } from './expenses.js';
import { today } from './core.js';

export const VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const T0 = () => new URL('http://x');

export const extraRoutes = {
  // ---------------------------------------------------------------- inbox + push
  'GET /inbox': async ({ env, user }) => {
    const { results } = await env.DB.prepare('SELECT id,kind,title,body,url,created_at,read_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 60').bind(user.id).all();
    return json({ items: results, unread: results.filter((r) => !r.read_at).length });
  },
  'POST /inbox/read': async ({ env, user, body }) => {
    if (body.id) await env.DB.prepare('UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL').bind(now(), String(body.id), user.id).run();
    else await env.DB.prepare('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').bind(now(), user.id).run();
    return json({ ok: true });
  },
  'POST /inbox/clear': async ({ env, user }) => { await env.DB.prepare('DELETE FROM notifications WHERE user_id=?').bind(user.id).run(); return json({ ok: true }); },
  'GET /push/key': async ({ env, user }) => {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id=?').bind(user.id).first();
    return json({ enabled: pushConfigured(env), key: env.VAPID_PUBLIC || null, devices: n.n });
  },
  'POST /push/subscribe': async ({ env, user, body, req }) => {
    const ep = String(body.endpoint || ''), k = body.keys || {};
    if (!/^https:\/\/[^\s]{10,1000}$/.test(ep) || typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 100) throw bad('Invalid subscription');
    await env.DB.prepare('INSERT INTO push_subs(id,user_id,endpoint,p256dh,auth,ua,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth')
      .bind(uid(), user.id, ep, k.p256dh, k.auth, (req.headers.get('user-agent') || '').slice(0, 200), now()).run();
    return json({ ok: true });
  },
  'POST /push/unsubscribe': async ({ env, user, body }) => { await env.DB.prepare('DELETE FROM push_subs WHERE user_id=? AND endpoint=?').bind(user.id, String(body.endpoint || '')).run(); return json({ ok: true }); },
  'POST /push/test': async ({ env, user }) => {
    if (!pushConfigured(env)) throw new HttpError(503, 'Push is not configured on this server');
    const sent = await pushToUser(env, user.id, { title: 'SpendWise', body: 'Notifications are working on this device ✓', url: '/#/inbox', tag: 'test' });
    if (!sent) throw bad('No device received it. Enable notifications on this device first (and allow them in your browser/phone settings).');
    return json({ sent });
  },
  'POST /me/notify': async ({ env, user, body }) => {
    const email = body.email ? String(body.email).trim().toLowerCase() : null;
    if (email && !EMAIL_RE.test(email)) throw bad('Enter a valid email address');
    await env.DB.prepare('UPDATE users SET email=?,digest_monthly=?,notify_push=? WHERE id=?').bind(email, body.digest_monthly ? 1 : 0, body.notify_push === false ? 0 : 1, user.id).run();
    return json({ ok: true });
  },
  'POST /admin/jobs/run': async ({ env, body }) => json(await runDaily(env, env.ALLOW_JOB_DATE && isDate(body.t) ? { t: body.t } : {})),

  // ---------------------------------------------------------------- receipt scan (vision AI → editable draft, never auto-saved)
  'POST /ai/receipt': async ({ env, user, body }) => {
    if (!aiAvailable(env)) throw new HttpError(503, 'AI is not enabled on this deployment');
    const img = String(body.image || '');
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 1_400_000) throw bad('Please choose a clear photo of the receipt (JPEG/PNG, under 1 MB).');
    if (!(await useAiQuota(env, user.id))) throw new HttpError(429, 'Daily AI limit reached');
    const t = today({ body, url: T0() });
    let out;
    try {
      out = await env.AI.run(VISION_MODEL, { max_tokens: 400, temperature: 0, messages: [{ role: 'user', content: [
        { type: 'text', text: 'This is a photo of a shop receipt or bill. Reply with ONLY JSON like {"merchant":"","total":0,"currency":"","date":"YYYY-MM-DD","items":[""]}. "total" is the final amount paid (grand total, plain number, no symbols). "currency" is the ISO 4217 code if it can be seen (e.g. LKR, USD) else "". "date" is the receipt date or "". "items" has at most 5 short item names. Use empty values when unreadable; never guess.' },
        { type: 'image_url', image_url: { url: img } }] }] });
    } catch (e) {
      if (/licen|agree|5016/i.test(String(e?.message || e))) throw new HttpError(503, 'Receipt scanning needs a one-time licence acceptance by the admin (Admin page → “Enable receipt scanning”).');
      throw new HttpError(502, 'The AI could not read this image. Try a brighter, closer photo.');
    }
    let r = out?.response ?? out; if (typeof r === 'string') { const m = /\{[\s\S]*\}/.exec(r); try { r = m ? JSON.parse(m[0]) : null; } catch { r = null; } }
    const total = Number(String(r?.total ?? '').replace(/,/g, ''));
    if (!r || !Number.isFinite(total) || total <= 0) return json({ error: 'I could not find a total on that receipt. Try again, or add it by typing.' }, 422);
    const cats = await getCategories(env, user.id);
    const entry = { title: String(r.merchant || 'Receipt').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || 'Receipt', amount: total, kind: 'expense', category: guessCategory(`${r.merchant || ''} ${(r.items || []).join(' ')}`, 'expense'), currency: '' };
    await categorize(env, user, [entry], cats, `Receipt from ${entry.title}: ${(Array.isArray(r.items) ? r.items : []).join(', ')}`);
    return json({ draft: { title: entry.title, amount: Math.round(total * 100), currency: isCurrency(String(r.currency || '').toUpperCase()) ? String(r.currency).toUpperCase() : user.base_currency,
      date: isDate(r.date) && r.date <= addDays(t, 1) ? r.date : t, category: entry.category, note: Array.isArray(r.items) ? r.items.map((x) => String(x).slice(0, 40)).filter(Boolean).slice(0, 5).join(', ') : '', kind: 'expense' } });
  },
  'POST /admin/ai/vision-license': async ({ env, user }) => {
    if (!aiAvailable(env)) throw new HttpError(503, 'AI is not enabled on this deployment');
    try { await env.AI.run(VISION_MODEL, { prompt: 'agree' }); } catch (e) { if (!/already|accepted|thank/i.test(String(e?.message || e))) throw new HttpError(502, 'Could not accept: ' + String(e?.message || e).slice(0, 150)); }
    return json({ ok: true });
  },

  // ---------------------------------------------------------------- bank-statement import
  'POST /import/preview': async ({ env, user, body }) => {
    const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 500); if (!rows.length) throw bad('No rows to import');
    const t = today({ body, url: T0() }); const cur = isCurrency(body.currency) ? body.currency : user.base_currency;
    const clean = []; 
    for (const r of rows) {
      if (!isDate(r.date) || r.date > addDays(t, 366) || r.date < '2000-01-01') continue;
      const a = Math.round(Number(r.amount) * 100); if (!Number.isFinite(a) || a <= 0 || a > 1e13) continue;
      clean.push({ date: r.date, title: String(r.title || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100), amount: a, kind: r.kind === 'income' ? 'income' : 'expense', currency: cur });
    }
    if (!clean.length) throw bad('No valid rows found');
    const cats = await getCategories(env, user.id); const names = new Set(cats.map((c) => c.name));
    // one category decision per distinct title (history → AI in small batches → keyword rules)
    const uniq = new Map(); for (const r of clean) { const k = r.kind + '|' + r.title.toLowerCase(); if (!uniq.has(k)) uniq.set(k, { title: r.title, kind: r.kind, category: guessCategory(r.title, r.kind) }); }
    const entries = [...uniq.values()];
    for (let i = 0; i < entries.length; i += 25) await categorize(env, user, entries.slice(i, i + 25), cats, 'bank statement lines'); // useAiQuota guards cost; falls back to rules
    const catOf = new Map([...uniq.keys()].map((k, i) => [k, entries[i].category]));
    const from = clean.reduce((m, r) => (r.date < m ? r.date : m), '9999'), to = clean.reduce((m, r) => (r.date > m ? r.date : m), '0000');
    const { results: ex } = await env.DB.prepare('SELECT date,amount,currency,kind FROM expenses WHERE user_id=? AND date>=? AND date<=?').bind(user.id, from, to).all();
    const seen = new Set(ex.map((e) => `${e.date}|${e.amount}|${e.currency}|${e.kind}`));
    const out = clean.map((r) => ({ ...r, category: names.has(catOf.get(r.kind + '|' + r.title.toLowerCase())) ? catOf.get(r.kind + '|' + r.title.toLowerCase()) : 'Other', duplicate: seen.has(`${r.date}|${r.amount}|${r.currency}|${r.kind}`) }));
    return json({ rows: out, duplicates: out.filter((r) => r.duplicate).length });
  },
  'POST /import/commit': async ({ env, user, body }) => {
    const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 500); const t = today({ body, url: T0() });
    const cur = isCurrency(body.currency) ? body.currency : user.base_currency; const { rates } = await getRates(env);
    let account_id = null; if (body.account_id) { const a = await env.DB.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').bind(String(body.account_id), user.id).first(); if (!a) throw notFound('Account not found'); account_id = a.id; }
    const stmts = [], cats = new Map(); let skipped = 0;
    for (const r of rows) {
      if (!isDate(r.date) || r.date > addDays(t, 366) || r.date < '2000-01-01') continue;
      const amount = Math.round(Number(r.amount) * 100); if (!Number.isFinite(amount) || amount <= 0 || amount > 1e13) continue;
      const kind = r.kind === 'income' ? 'income' : 'expense', category = str(r.category || 'Other', 'Category', { max: 40 }), title = str(r.title || 'Imported', 'Title', { min: 1, max: 120 });
      if (!r.dup_ok && (await findDuplicate(env, user.id, { date: r.date, amount, currency: cur, kind, account_id }))) { skipped++; continue; }   // never import what is already recorded unless explicitly kept
      cats.set(category, kind);
      const trip = await tripFor(env, user.id, r.date);
      stmts.push(env.DB.prepare('INSERT INTO expenses(id,user_id,kind,title,amount,currency,amount_usd,category,date,account_id,source,created_at,trip_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid(), user.id, kind, title, amount, cur, toUsdMinor(amount, cur, rates), category, r.date, account_id, 'import', now(), trip?.id || null));
    }
    if (!stmts.length) throw bad(skipped ? 'Everything selected was already recorded.' : 'Nothing to import');
    for (const [c, k] of cats) await ensureCategory(env, user.id, c, k);
    for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
    return json({ imported: stmts.length, skipped });
  },

  // ---------------------------------------------------------------- travel mode
  'GET /trips': async ({ env, user, url }) => {
    const t = today({ url }); const { rates } = await getRates(env); const base = user.base_currency;
    const { results } = await env.DB.prepare('SELECT * FROM trips WHERE user_id=? ORDER BY start_date DESC LIMIT 50').bind(user.id).all();
    const out = [];
    for (const tr of results) {
      const { results: rows } = await env.DB.prepare("SELECT date,category,amount,currency FROM expenses WHERE user_id=? AND trip_id=? AND kind='expense'").bind(user.id, tr.id).all();
      let spentBase = 0, spentLocal = 0; const byCat = new Map(), byDay = new Map();
      for (const r of rows) {
        const b = convertMinor(r.amount, r.currency, base, rates), l = convertMinor(r.amount, r.currency, tr.currency, rates);
        spentBase += b; spentLocal += l; byCat.set(r.category, (byCat.get(r.category) || 0) + b); byDay.set(r.date, (byDay.get(r.date) || 0) + b);
      }
      const active = t >= tr.start_date && t <= tr.end_date;
      const daysTotal = Math.round((Date.parse(tr.end_date) - Date.parse(tr.start_date)) / 864e5) + 1;
      const daysLeft = active ? Math.round((Date.parse(tr.end_date) - Date.parse(t)) / 864e5) + 1 : 0;
      out.push({ ...tr, active, upcoming: t < tr.start_date, count: rows.length, spent_base: spentBase, spent_local: spentLocal, days_total: daysTotal, days_left: daysLeft,
        per_day_left: tr.budget && active && daysLeft ? Math.max(Math.round((tr.budget - spentBase) / daysLeft), 0) : null,
        by_category: [...byCat].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total), by_day: [...byDay].map(([date, total]) => ({ date, total })).sort((a, b) => (a.date < b.date ? -1 : 1)) });
    }
    return json({ trips: out, base });
  },
  'POST /trips': async ({ env, user, body }) => {
    if (!isDate(body.start_date) || !isDate(body.end_date) || body.end_date < body.start_date) throw bad('Pick valid start and end dates');
    if (Date.parse(body.end_date) - Date.parse(body.start_date) > 400 * 864e5) throw bad('A trip can be at most 400 days');
    if (!isCurrency(body.currency)) throw bad('Pick the local currency of the trip');
    const budget = body.budget ? amountMinor(body.budget, 'budget') : null; const id = uid();
    await env.DB.prepare('INSERT INTO trips(id,user_id,name,currency,start_date,end_date,budget,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(id, user.id, str(body.name, 'Trip name', { min: 1, max: 60 }), body.currency, body.start_date, body.end_date, budget, now()).run();
    // claim existing expenses in that window so the trip total is complete
    await env.DB.prepare('UPDATE expenses SET trip_id=? WHERE user_id=? AND date>=? AND date<=? AND trip_id IS NULL').bind(id, user.id, body.start_date, body.end_date).run();
    return json({ id });
  },
  'DELETE /trips/:id': async ({ env, user, params }) => {
    await env.DB.batch([env.DB.prepare('UPDATE expenses SET trip_id=NULL WHERE user_id=? AND trip_id=?').bind(user.id, params.id), env.DB.prepare('DELETE FROM trips WHERE id=? AND user_id=?').bind(params.id, user.id)]);
    return json({ ok: true });
  },

  // ---------------------------------------------------------------- shared (group) monthly budgets
  'GET /groups/:id/budgets': async ({ env, user, params, url }) => {
    const g = await requireMember(env, params.id, user.id); const t = today({ url }); const from = t.slice(0, 8) + '01';
    const [b, s] = await Promise.all([env.DB.prepare('SELECT category,amount FROM group_budgets WHERE group_id=?').bind(g.id).all(),
      env.DB.prepare('SELECT category,SUM(amount) total FROM group_expenses WHERE group_id=? AND date>=? AND date<=? GROUP BY category').bind(g.id, from, t.slice(0, 8) + '31').all()]);
    const spent = new Map(s.results.map((r) => [r.category, r.total])); const all = s.results.reduce((a, r) => a + r.total, 0);
    return json({ currency: g.currency, owner: g.owner_id === user.id, budgets: b.results.map((x) => ({ category: x.category, amount: x.amount, spent: x.category === '*' ? all : spent.get(x.category) || 0 })) });
  },
  'POST /groups/:id/budgets': async ({ env, user, params, body }) => {
    const g = await requireMember(env, params.id, user.id); if (g.owner_id !== user.id) throw forbidden('Only the group owner can set budgets');
    const cat = str(body.category || '*', 'Category', { max: 40 });
    if (!body.amount || Number(body.amount) <= 0) await env.DB.prepare('DELETE FROM group_budgets WHERE group_id=? AND category=?').bind(g.id, cat).run();
    else await env.DB.prepare('INSERT INTO group_budgets(group_id,category,amount) VALUES(?,?,?) ON CONFLICT(group_id,category) DO UPDATE SET amount=excluded.amount').bind(g.id, cat, amountMinor(body.amount)).run();
    return json({ ok: true });
  },
};
export { notify };
