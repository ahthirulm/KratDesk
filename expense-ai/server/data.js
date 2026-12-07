import { DEFAULT_CATEGORIES } from '../shared/parse.js';
import { convertMinor } from '../shared/currencies.js';
import { addDays, addMonths } from '../shared/money.js';
import { ruleInsights } from '../shared/insights.js';

export async function getCategories(env, userId) {
  let { results } = await env.DB.prepare('SELECT name,icon,color FROM categories WHERE user_id=? ORDER BY rowid').bind(userId).all();
  if (!results.length) {
    await env.DB.batch(DEFAULT_CATEGORIES.map(([n, i, c]) => env.DB.prepare('INSERT OR IGNORE INTO categories(user_id,name,icon,color) VALUES(?,?,?,?)').bind(userId, n, i, c)));
    ({ results } = await env.DB.prepare('SELECT name,icon,color FROM categories WHERE user_id=? ORDER BY rowid').bind(userId).all());
  }
  return results;
}
export async function ensureCategory(env, userId, name, kind) {
  const hue = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  await env.DB.prepare('INSERT OR IGNORE INTO categories(user_id,name,icon,color) VALUES(?,?,?,?)')
    .bind(userId, name, kind === 'income' ? '💵' : '🏷️', `hsl(${hue} 70% 55%)`).run();
}

/** value of a stored row in `base` currency (minor units). */
const inBase = (amount, cur, usd, base, rates) => (cur === base ? amount : Math.round((usd / 100) * rates[base] * 100) || convertMinor(amount, cur, base, rates));

/** Personal rows + the user's share of group expenses, converted to base currency. */
export async function spendRows(env, user, from, to, rates) {
  const base = user.base_currency;
  const [p, g] = await Promise.all([
    env.DB.prepare('SELECT id,date,kind,title,category,amount,currency,amount_usd,account_id FROM expenses WHERE user_id=? AND date>=? AND date<=?').bind(user.id, from, to).all(),
    env.DB.prepare(`SELECT ge.id,ge.date,ge.title,ge.category,gs.amount,g.currency,g.name gname FROM group_splits gs
      JOIN group_expenses ge ON ge.id=gs.expense_id JOIN groups g ON g.id=ge.group_id
      WHERE gs.user_id=? AND ge.date>=? AND ge.date<=? AND gs.amount>0`).bind(user.id, from, to).all(),
  ]);
  const rows = p.results.map((r) => ({ id: r.id, date: r.date, kind: r.kind, title: r.title, category: r.category, currency: r.currency, amount: r.amount,
    base: inBase(r.amount, r.currency, r.amount_usd, base, rates), source: 'personal', account_id: r.account_id }));
  for (const r of g.results) rows.push({ id: 'g:' + r.id, date: r.date, kind: 'expense', title: r.title, category: r.category, currency: r.currency, amount: r.amount,
    base: convertMinor(r.amount, r.currency, base, rates), source: 'group', group: r.gname });
  return rows;
}

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const sumBy = (rows, key, kind = 'expense') => {
  const m = new Map();
  for (const r of rows) if (r.kind === kind) m.set(r[key], (m.get(r[key]) || 0) + r.base);
  return m;
};
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

export async function buildReport(env, user, from, to, today, rates) {
  const days = diffDays(from, to) + 1;
  const prevTo = addDays(from, -1), prevFrom = addDays(from, -days);
  const trendFrom = addMonths(to.slice(0, 7) + '-01', -11);
  const rows = await spendRows(env, user, prevFrom < trendFrom ? prevFrom : trendFrom, to, rates);
  const cur = rows.filter((r) => r.date >= from && r.date <= to);
  const prv = rows.filter((r) => r.date >= prevFrom && r.date <= prevTo);
  const tot = (rs, k) => rs.filter((r) => r.kind === k).reduce((a, r) => a + r.base, 0);
  const expense = tot(cur, 'expense'), income = tot(cur, 'income');
  const prevCat = sumBy(prv, 'category');
  const by_category = [...sumBy(cur, 'category')].map(([category, total]) => ({ category, total, prev: prevCat.get(category) || 0 })).sort((a, b) => b.total - a.total);
  const by_income = [...sumBy(cur, 'category', 'income')].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
  const dayMap = sumBy(cur, 'date');
  const by_day = []; for (let d = from, n = 0; d <= to && n < 400; d = addDays(d, 1), n++) by_day.push({ date: d, total: dayMap.get(d) || 0 });
  const wd = WD.map((name) => ({ name, total: 0, count: 0 }));
  for (const r of cur) if (r.kind === 'expense') { const w = new Date(r.date + 'T00:00:00Z').getUTCDay(); wd[w].total += r.base; wd[w].count++; }
  const months = new Map();
  for (let i = 11; i >= 0; i--) months.set(addMonths(to.slice(0, 7) + '-01', -i).slice(0, 7), { month: '', expense: 0, income: 0 });
  for (const r of rows) { const m = months.get(r.date.slice(0, 7)); if (m) m[r.kind] += r.base; }
  const by_month = [...months].map(([month, v]) => ({ ...v, month }));
  const titles = new Map();
  for (const r of cur) if (r.kind === 'expense') { const k = r.title.toLowerCase(); const t = titles.get(k) || { title: r.title, total: 0, count: 0 }; t.total += r.base; t.count++; titles.set(k, t); }
  const top_titles = [...titles.values()].sort((a, b) => b.total - a.total).slice(0, 8);
  const largest = cur.filter((r) => r.kind === 'expense').sort((a, b) => b.base - a.base).slice(0, 5).map((r) => ({ title: r.title, category: r.category, date: r.date, amount: r.base }));
  const byCur = new Map();
  for (const r of cur) if (r.kind === 'expense') byCur.set(r.currency, (byCur.get(r.currency) || 0) + r.amount);
  const by_currency = [...byCur].map(([currency, total]) => ({ currency, total }));
  const shared = cur.filter((r) => r.kind === 'expense' && r.source === 'group').reduce((a, r) => a + r.base, 0);
  let forecast = null;
  if (today >= from && today <= to) {
    const elapsed = diffDays(from, today) + 1;
    const dim = new Date(Date.UTC(+to.slice(0, 4), +to.slice(5, 7), 0)).getUTCDate();
    if (from.slice(8) === '01' && from.slice(0, 7) === to.slice(0, 7) && elapsed >= 3) forecast = { projected: Math.round((expense / elapsed) * dim), elapsed, days: dim };
  }
  const report = {
    from, to, base: user.base_currency, days,
    totals: { expense, income, net: income - expense, count: cur.length, daily_avg: Math.round(expense / days), shared,
      savings_rate: income > 0 ? Math.round(((income - expense) / income) * 100) : 0 },
    prev: { expense: tot(prv, 'expense'), income: tot(prv, 'income'), from: prevFrom, to: prevTo },
    by_category, by_income, by_day, by_weekday: wd, by_month, top_titles, largest, by_currency, forecast,
  };
  return report;
}

export function reportInsights(report, fmt) { return ruleInsights(report, fmt); }

export async function accountList(env, user, rates) {
  const { results: accs } = await env.DB.prepare('SELECT * FROM accounts WHERE user_id=? ORDER BY archived,created_at').bind(user.id).all();
  if (!accs.length) return [];
  const [ex, tr] = await Promise.all([
    env.DB.prepare('SELECT account_id,kind,currency,SUM(amount) a FROM expenses WHERE user_id=? AND account_id IS NOT NULL GROUP BY account_id,kind,currency').bind(user.id).all(),
    env.DB.prepare('SELECT from_account,to_account,SUM(amount_from) f,SUM(amount_to) t FROM transfers WHERE user_id=? GROUP BY from_account,to_account').bind(user.id).all(),
  ]);
  const bal = new Map(accs.map((a) => [a.id, a.opening_balance]));
  const cur = new Map(accs.map((a) => [a.id, a.currency]));
  for (const r of ex.results) {
    if (!bal.has(r.account_id)) continue;
    const v = convertMinor(r.a, r.currency, cur.get(r.account_id), rates);
    bal.set(r.account_id, bal.get(r.account_id) + (r.kind === 'income' ? v : -v));
  }
  for (const r of tr.results) { if (bal.has(r.from_account)) bal.set(r.from_account, bal.get(r.from_account) - r.f); if (bal.has(r.to_account)) bal.set(r.to_account, bal.get(r.to_account) + r.t); }
  return accs.map((a) => ({ ...a, balance: bal.get(a.id), balance_base: convertMinor(bal.get(a.id), a.currency, user.base_currency, rates) }));
}

export async function goalList(env, user, today) {
  const { results: goals } = await env.DB.prepare('SELECT * FROM goals WHERE user_id=? ORDER BY created_at').bind(user.id).all();
  if (!goals.length) return [];
  const { results: cs } = await env.DB.prepare(
    'SELECT c.goal_id,c.id,c.amount,c.date,c.note FROM goal_contributions c JOIN goals g ON g.id=c.goal_id WHERE g.user_id=? ORDER BY c.date DESC,c.created_at DESC').bind(user.id).all();
  const d90 = addDays(today, -90);
  return goals.map((g) => {
    const mine = cs.filter((c) => c.goal_id === g.id);
    const saved = mine.reduce((a, c) => a + c.amount, 0);
    const remaining = Math.max(0, g.target - saved);
    const recent = mine.filter((c) => c.date >= d90).reduce((a, c) => a + c.amount, 0);
    const pace = Math.round(recent / 3); // per month, last 90 days
    let months_left = null, required_monthly = null, status = remaining === 0 ? 'done' : 'open', eta = null;
    if (g.deadline && remaining > 0) {
      months_left = Math.max(diffDays(today, g.deadline) / 30.4375, 0);
      required_monthly = months_left > 0.05 ? Math.ceil(remaining / months_left) : remaining;
      status = months_left <= 0 ? 'overdue' : pace >= required_monthly ? 'on_track' : 'behind';
    }
    if (remaining > 0 && pace > 0) eta = addDays(today, Math.ceil((remaining / pace) * 30.4375));
    return { ...g, saved, remaining, pct: Math.min(100, Math.round((saved / g.target) * 100)), pace, months_left, required_monthly, status, eta, contributions: mine.slice(0, 20) };
  });
}

/** The user's trip covering `date` (newest first), or null. */
export async function tripFor(env, userId, date) {
  return (await env.DB.prepare('SELECT id,name,currency,start_date,end_date,budget FROM trips WHERE user_id=? AND start_date<=? AND end_date>=? ORDER BY created_at DESC LIMIT 1').bind(userId, date, date).first()) || null;
}
