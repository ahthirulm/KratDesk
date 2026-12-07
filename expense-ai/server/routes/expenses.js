import { bad, notFound, json, str, uid, now, amountMinor, HttpError } from '../util.js';
import { getRates } from '../fx.js';
import { getCategories, ensureCategory, buildReport, spendRows, tripFor } from '../data.js';
import { isCurrency, toUsdMinor } from '../../shared/currencies.js';
import { isDate, addDays } from '../../shared/money.js';
import { ruleInsights } from '../../shared/insights.js';
import { parseSmart, narrate, questionToFilter, aiAvailable, useAiQuota } from '../ai.js';
import { today } from './core.js';

async function readExpense(env, user, b, rates, t) {
  const cur = isCurrency(b.currency) ? b.currency : user.base_currency;
  const amount = amountMinor(b.amount);
  if (!isDate(b.date)) throw bad('Invalid date');
  if (b.date > addDays(t, 366) || b.date < '2000-01-01') throw bad('Date is out of range');
  const kind = b.kind === 'income' ? 'income' : 'expense';
  const category = str(b.category || (kind === 'income' ? 'Other Income' : 'Other'), 'Category', { max: 40 });
  let account_id = null;
  if (b.account_id) { const a = await env.DB.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').bind(String(b.account_id), user.id).first(); if (!a) throw notFound('Account not found'); account_id = a.id; }
  return { kind, title: str(b.title, 'Title', { min: 1, max: 120 }), amount, currency: cur, amount_usd: toUsdMinor(amount, cur, rates), category, note: str(b.note, 'Note', { max: 500, optional: true }), date: b.date, account_id };
}
/** Same amount/date/kind already on record (an unlinked or same-account entry counts as the same transaction). */
export async function findDuplicate(env, userId, { date, amount, currency, kind, account_id }) {
  return !!(await env.DB.prepare("SELECT 1 FROM expenses WHERE user_id=? AND date=? AND amount=? AND currency=? AND kind=? AND (account_id IS NULL OR ?=''  OR account_id=?) LIMIT 1")
    .bind(userId, date, amount, currency, kind, account_id || '', account_id || '').first());
}
// double-taps / retries: an identical row created in the last 10 s (before this request started) is never added twice
async function insert(env, user, e, source, raw, guardAt = now()) {
  const same = await env.DB.prepare('SELECT 1 FROM expenses WHERE user_id=? AND title=? AND amount=? AND currency=? AND date=? AND kind=? AND COALESCE(account_id,\'\')=? AND created_at>? AND created_at<=? LIMIT 1')
    .bind(user.id, e.title, e.amount, e.currency, e.date, e.kind, e.account_id || '', guardAt - 10000, guardAt).first();
  if (same) throw new HttpError(409, 'You just added this exact transaction — not added again.');
  const id = uid();
  await ensureCategory(env, user.id, e.category, e.kind);
  const trip = await tripFor(env, user.id, e.date);
  await env.DB.prepare('INSERT INTO expenses(id,user_id,kind,title,amount,currency,amount_usd,category,note,date,account_id,source,raw_text,created_at,trip_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, user.id, e.kind, e.title, e.amount, e.currency, e.amount_usd, e.category, e.note, e.date, e.account_id, source, raw ? raw.slice(0, 500) : null, now(), trip?.id || null).run();
  return id;
}

export const expenseRoutes = {
  'GET /expenses': async ({ env, user, url }) => {
    const sp = url.searchParams; const t = today({ url });
    const from = isDate(sp.get('from')) ? sp.get('from') : '2000-01-01', to = isDate(sp.get('to')) ? sp.get('to') : addDays(t, 366);
    const q = (sp.get('q') || '').toLowerCase().slice(0, 60), cat = sp.get('category') || '', acc = sp.get('account') || '';
    const limit = Math.min(Number(sp.get('limit')) || 100, 500), offset = Math.max(Number(sp.get('offset')) || 0, 0);
    let sql = 'SELECT id,kind,title,amount,currency,category,note,date,account_id,source FROM expenses WHERE user_id=? AND date>=? AND date<=?'; const args = [user.id, from, to];
    if (q) { sql += " AND (lower(title) LIKE ? ESCAPE '\\' OR lower(COALESCE(note,'')) LIKE ? ESCAPE '\\')"; const l = '%' + q.replace(/[%_\\]/g, '\\$&') + '%'; args.push(l, l); }
    if (cat) { sql += ' AND category=?'; args.push(cat); }
    if (acc) { sql += ' AND account_id=?'; args.push(acc); }
    sql += ' ORDER BY date DESC,created_at DESC LIMIT ? OFFSET ?'; args.push(limit + 1, offset);
    const { results } = await env.DB.prepare(sql).bind(...args).all();
    return json({ items: results.slice(0, limit), more: results.length > limit });
  },
  'POST /expenses': async ({ env, user, body }) => {
    const { rates } = await getRates(env); const e = await readExpense(env, user, body, rates, today({ body, url: new URL('http://x') }));
    return json({ id: await insert(env, user, e, 'manual') });
  },
  'PUT /expenses/:id': async ({ env, user, params, body }) => {
    const { rates } = await getRates(env); const e = await readExpense(env, user, body, rates, today({ body, url: new URL('http://x') }));
    await ensureCategory(env, user.id, e.category, e.kind);
    const r = await env.DB.prepare('UPDATE expenses SET kind=?,title=?,amount=?,currency=?,amount_usd=?,category=?,note=?,date=?,account_id=? WHERE id=? AND user_id=?')
      .bind(e.kind, e.title, e.amount, e.currency, e.amount_usd, e.category, e.note, e.date, e.account_id, params.id, user.id).run();
    if (!r.meta.changes) throw notFound(); return json({ ok: true });
  },
  'DELETE /expenses/:id': async ({ env, user, params }) => {
    const r = await env.DB.prepare('DELETE FROM expenses WHERE id=? AND user_id=?').bind(params.id, user.id).run();
    if (!r.meta.changes) throw notFound(); return json({ ok: true });
  },
  // used by the SMS paste flow: several already-validated-by-the-user rows at once
  'POST /expenses/batch': async ({ env, user, body }) => {
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, 20); if (!items.length) throw bad('Nothing to record');
    const t = today({ body, url: new URL('http://x') }); const { rates } = await getRates(env); const ids = [];
    const t0 = now(); let skipped = 0;
    for (const it of items) { const e = await readExpense(env, user, it, rates, t); if (await findDuplicate(env, user.id, e)) { skipped++; continue; } ids.push(await insert(env, user, e, 'sms', it.raw, t0)); }
    if (!ids.length) throw new HttpError(409, 'Everything in this message was already recorded.');
    return json({ ids, skipped });
  },
  'POST /expenses/bulk-delete': async ({ env, user, body }) => {
    const ids = (Array.isArray(body.ids) ? body.ids : []).slice(0, 100).map(String);
    await env.DB.batch(ids.map((id) => env.DB.prepare('DELETE FROM expenses WHERE id=? AND user_id=?').bind(id, user.id))); return json({ ok: true });
  },

  // ---- AI: type a sentence, get it recorded
  'POST /ai/record': async ({ env, user, body }) => {
    const text = str(body.text, 'Text', { min: 2, max: 500 }); const t = today({ body, url: new URL('http://x') });
    const { rates } = await getRates(env); const cats = await getCategories(env, user.id);
    const trip = await tripFor(env, user.id, t);   // travelling? default to the local currency
    const { entries, via } = await parseSmart(env, trip ? { ...user, base_currency: trip.currency } : user, text, t, cats);
    if (!entries.length) return json({ error: "I couldn't find an amount. Try: “bought shoes for 25000 LKR today”." }, 422);
    let account_id = null;
    if (body.account_id) { const a = await env.DB.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').bind(String(body.account_id), user.id).first(); account_id = a?.id || null; }
    const saved = []; const t0 = now();
    for (const x of entries.slice(0, 10)) {
      const e = { kind: x.kind, title: x.title, amount: amountMinor(x.amount), currency: x.currency, category: x.category, date: x.date, note: null, account_id };
      if (e.date > addDays(t, 366)) e.date = t;
      e.amount_usd = toUsdMinor(e.amount, e.currency, rates);
      const id = await insert(env, user, e, via === 'ai' ? 'ai' : 'text', text, t0);
      saved.push({ id, ...e, category_source: x.category_source });
    }
    return json({ saved, via });
  },

  'POST /ai/summary': async ({ env, user, body }) => {
    const t = today({ body, url: new URL('http://x') });
    const from = isDate(body.from) ? body.from : t.slice(0, 8) + '01', to = isDate(body.to) ? body.to : t;
    const { rates } = await getRates(env); const r = await buildReport(env, user, from, to, t, rates);
    const fmt = (m) => `${(m / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })} ${r.base}`;
    const fallback = ruleInsights(r, fmt);
    const facts = { period: `${from}..${to}`, currency: r.base, spent: fmt(r.totals.expense), earned: fmt(r.totals.income), savings_rate_pct: r.totals.savings_rate, previous_period_spent: fmt(r.prev.expense),
      top_categories: r.by_category.slice(0, 5).map((c) => ({ category: c.category, spent: fmt(c.total), previous: fmt(c.prev) })), busiest_weekday: r.by_weekday.reduce((m, d) => (d.total > m.total ? d : m)).name,
      largest: r.largest.slice(0, 3).map((x) => ({ title: x.title, amount: fmt(x.amount) })), projected_month_end: r.forecast ? fmt(r.forecast.projected) : null };
    return json(r.totals.count ? await narrate(env, user, facts, fallback) : { ...fallback, ai: false });
  },

  'POST /ai/ask': async ({ env, user, body }) => {
    const q = str(body.question, 'Question', { min: 3, max: 300 }); const t = today({ body, url: new URL('http://x') });
    if (!aiAvailable(env)) throw new HttpError(503, 'AI is not enabled on this deployment');
    const cats = await getCategories(env, user.id);
    const f = await questionToFilter(env, user, q, t, cats.map((c) => c.name));
    if (!f) return json({ answer: "I couldn't understand that question. Try “How much did I spend on food last month?”" });
    const { rates } = await getRates(env);
    const rows = (await spendRows(env, user, f.from, f.to, rates)).filter((r) => r.kind === f.kind && (!f.category || r.category === f.category) && (!f.text || r.title.toLowerCase().includes(f.text)));
    const fmt = (m) => `${(m / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${user.base_currency}`;
    const total = rows.reduce((a, r) => a + r.base, 0);
    const label = `${f.from} → ${f.to}${f.category ? ' · ' + f.category : ''}${f.text ? ' · “' + f.text + '”' : ''}`;
    let groups = null;
    if (f.group_by !== 'none') {
      const m = new Map(); for (const r of rows) { const k = f.group_by === 'category' ? r.category : f.group_by === 'month' ? r.date.slice(0, 7) : r.date; m.set(k, (m.get(k) || 0) + r.base); }
      groups = [...m].sort((a, b) => (f.group_by === 'category' ? b[1] - a[1] : a[0] < b[0] ? -1 : 1)).slice(0, 15).map(([k, v]) => ({ key: k, total: v, text: fmt(v) }));
    }
    const answer = !rows.length ? `No ${f.kind} records found for ${label}.` : f.metric === 'count' ? `${rows.length} ${f.kind} record(s) for ${label}.`
      : f.metric === 'average' ? `Average ${f.kind}: ${fmt(Math.round(total / rows.length))} across ${rows.length} record(s) (${label}).` : `${f.kind === 'income' ? 'Income' : 'Spending'}: ${fmt(total)} across ${rows.length} record(s) (${label}).`;
    return json({ answer, groups, rows: f.metric === 'list' ? rows.sort((a, b) => b.base - a.base).slice(0, 15).map((r) => ({ date: r.date, title: r.title, category: r.category, text: fmt(r.base) })) : null, filter: f });
  },
  'GET /ai/status': async ({ env }) => json({ ai: aiAvailable(env) }),
};
export { useAiQuota };
