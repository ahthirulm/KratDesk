// Daily housekeeping, run by the cron Worker (and by the admin "Run now" button).
// Everything is idempotent: notifications are keyed, autopay advances next_due, so a double run changes nothing.
import { getRates } from './fx.js';
import { notify } from './notify.js';
import { spendRows, buildReport, accountList } from './data.js';
import { narrate } from './ai.js';
import { runAutopay } from './routes/bills.js';
import { ruleInsights } from '../shared/insights.js';
import { convertMinor } from '../shared/currencies.js';
import { addDays } from '../shared/money.js';

const dd = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const fmt = (m, c) => `${(m / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })} ${c}`;
const prevMonth = (t) => { const d = new Date(t.slice(0, 8) + '01T00:00:00Z'); d.setUTCDate(0); return { from: d.toISOString().slice(0, 8) + '01', to: d.toISOString().slice(0, 10), key: d.toISOString().slice(0, 7) }; };

export async function runDaily(env, { mailer = null, t = new Date().toISOString().slice(0, 10) } = {}) {
  const stats = { users: 0, notifications: 0, autopaid: 0, errors: 0 };
  const { rates } = await getRates(env);
  const send = async (u, n) => {
    if (await notify(env, u.id, n)) { stats.notifications++; if (mailer && u.email) { try { await mailer(u.email, n.title, n.body); } catch { /* email is best-effort */ } } }
  };
  const { results: users } = await env.DB.prepare('SELECT id,username,display_name,base_currency,email,digest_monthly FROM users WHERE disabled=0 AND must_change=0').all();
  for (const u of users) {
    stats.users++;
    try {
      await runAutopay(env, u, t, rates);
      // ---- bills
      const { results: bills } = await env.DB.prepare("SELECT * FROM bills WHERE user_id=? AND active=1 AND autopay=0 AND next_due<=date(?, '+' || remind_days || ' days')").bind(u.id, t).all();
      for (const b of bills) {
        const d = dd(t, b.next_due), amt = fmt(b.amount, b.currency);
        if (d < 0) { if (d >= -7) await send(u, { kind: 'bill', title: `Overdue: ${b.title}`, body: `${amt} was due ${-d} day(s) ago. Mark it paid once done.`, url: '/#/bills', key: `bill:${b.id}:${b.next_due}:od:${t}` }); }
        else if (d === 0) await send(u, { kind: 'bill', title: `Due today: ${b.title}`, body: `${amt} is due today.`, url: '/#/bills', key: `bill:${b.id}:${b.next_due}:today` });
        else await send(u, { kind: 'bill', title: `Coming up: ${b.title}`, body: `${amt} is due in ${d} day(s) (${b.next_due}).`, url: '/#/bills', key: `bill:${b.id}:${b.next_due}:soon` });
      }
      // ---- loans with a repay-by date (private contact loans + member loans), reminded 3 days ahead
      const { results: loans } = await env.DB.prepare(`
        SELECT 'x' k,id,person who,direction,amount-(SELECT COALESCE(SUM(amount),0) FROM ext_loan_payments WHERE loan_id=ext_loans.id) remaining,currency,due_date FROM ext_loans WHERE user_id=?1 AND due_date IS NOT NULL AND due_date<=date(?2,'+3 days')
        UNION ALL
        SELECT 'm',l.id,CASE WHEN l.lender_id=?1 THEN bu.display_name ELSE lu.display_name END,CASE WHEN l.lender_id=?1 THEN 'lent' ELSE 'borrowed' END,l.amount-(SELECT COALESCE(SUM(amount),0) FROM loan_payments WHERE loan_id=l.id) AS remaining,l.currency,l.due_date
          FROM loans l JOIN users lu ON lu.id=l.lender_id JOIN users bu ON bu.id=l.borrower_id WHERE l.status='active' AND (l.lender_id=?1 OR l.borrower_id=?1) AND l.due_date IS NOT NULL AND l.due_date<=date(?2,'+3 days')`).bind(u.id, t).all();
      for (const l of loans) {
        if (l.remaining <= 0) continue; const d = dd(t, l.due_date), amt = fmt(l.remaining, l.currency), owe = l.direction === 'borrowed';
        const what = owe ? `Repay ${l.who}` : `${l.who} owes you`; const when = d < 0 ? `was due ${-d} day(s) ago` : d === 0 ? 'is due today' : `is due in ${d} day(s) (${l.due_date})`;
        if (d < 0 && d < -7) continue;
        await send(u, { kind: 'loan', title: `${what}: ${amt}`, body: `${owe ? 'Your repayment' : 'Repayment'} ${when}.`, url: '/#/loans', key: `loan:${l.k}${l.id}:${l.due_date}:${d < 0 ? 'od' + t : d === 0 ? 'today' : 'soon'}` });
      }
      // ---- credit cards near their limit
      for (const a of (await accountList(env, u, rates)).filter((x) => x.type === 'card' && x.credit_limit && !x.archived)) {
        const used = Math.max(-a.balance, 0), pct = used / a.credit_limit, lvl = pct >= 1 ? 100 : pct >= 0.8 ? 80 : 0; if (!lvl) continue;
        await send(u, { kind: 'card', title: lvl === 100 ? `${a.name}: limit reached` : `${a.name}: ${Math.round(pct * 100)}% of limit used`, body: `You owe ${fmt(used, a.currency)} of ${fmt(a.credit_limit, a.currency)}. Available: ${fmt(Math.max(a.credit_limit - used, 0), a.currency)}.`, url: '/#/accounts', key: `card:${a.id}:${t.slice(0, 7)}:${lvl}` });
      }
      // ---- personal budgets (80% / 100%)
      const month = t.slice(0, 7), { results: budgets } = await env.DB.prepare('SELECT category,amount FROM budgets WHERE user_id=?').bind(u.id).all();
      if (budgets.length) {
        const rows = (await spendRows(env, u, month + '-01', t, rates)).filter((r) => r.kind === 'expense');
        const total = rows.reduce((a, r) => a + r.base, 0), byCat = new Map(); for (const r of rows) byCat.set(r.category, (byCat.get(r.category) || 0) + r.base);
        for (const b of budgets) {
          const spent = b.category === '*' ? total : byCat.get(b.category) || 0, pct = spent / b.amount; const name = b.category === '*' ? 'overall' : b.category;
          const lvl = pct >= 1 ? 100 : pct >= 0.8 ? 80 : 0; if (!lvl) continue;
          await send(u, { kind: 'budget', title: lvl === 100 ? `Budget exceeded: ${name}` : `Budget at 80%: ${name}`, body: `${fmt(spent, u.base_currency)} of ${fmt(b.amount, u.base_currency)} used this month.`, url: '/#/settings', key: `budget:${b.category}:${month}:${lvl}` });
        }
      }
      // ---- monthly AI digest (first days of the month; keyed so it is sent once)
      if (u.digest_monthly && t.slice(8) <= '05') {
        const p = prevMonth(t), key = `digest:${p.key}`;
        const have = await env.DB.prepare('SELECT 1 FROM notifications WHERE user_id=? AND dedupe_key=?').bind(u.id, key).first();
        if (!have) {
          const r = await buildReport(env, u, p.from, p.to, t, rates);
          if (r.totals.count) {
            const f = (m) => fmt(m, r.base); const fallback = ruleInsights(r, f);
            const facts = { month: p.key, currency: r.base, spent: f(r.totals.expense), earned: f(r.totals.income), savings_rate_pct: r.totals.savings_rate, previous_month_spent: f(r.prev.expense),
              top_categories: r.by_category.slice(0, 5).map((c) => ({ category: c.category, spent: f(c.total), previous: f(c.prev) })), largest: r.largest.slice(0, 3).map((x) => ({ title: x.title, amount: f(x.amount) })) };
            const s = await narrate(env, u, facts, fallback);
            await send(u, { kind: 'digest', title: `Your ${p.key} summary`, body: [s.headline, ...s.bullets.slice(0, 4).map((x) => '• ' + x)].join('\n'), url: '/#/reports', key });
          }
        }
      }
    } catch (e) { stats.errors++; console.error('job failed for user', u.id, e?.message); }
  }
  // ---- shared (group) budgets: tell every member once per level per month
  try {
    const { results: gb } = await env.DB.prepare('SELECT b.group_id,b.category,b.amount,g.name,g.currency FROM group_budgets b JOIN groups g ON g.id=b.group_id').all();
    const month = t.slice(0, 7);
    for (const b of gb) {
      const q = b.category === '*' ? 'SELECT SUM(amount) s FROM group_expenses WHERE group_id=? AND date>=? AND date<=?' : 'SELECT SUM(amount) s FROM group_expenses WHERE group_id=? AND date>=? AND date<=? AND category=?';
      const r = await env.DB.prepare(q).bind(...[b.group_id, month + '-01', month + '-31', ...(b.category === '*' ? [] : [b.category])]).first();
      const spent = r?.s || 0, lvl = spent >= b.amount ? 100 : spent >= b.amount * 0.8 ? 80 : 0; if (!lvl) continue;
      const { results: mem } = await env.DB.prepare('SELECT u.id,u.email FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? AND u.disabled=0').bind(b.group_id).all();
      for (const m of mem) await send(m, { kind: 'group_budget', title: lvl === 100 ? `${b.name}: budget exceeded` : `${b.name}: budget at 80%`,
        body: `${b.category === '*' ? 'Overall' : b.category}: ${fmt(spent, b.currency)} of ${fmt(b.amount, b.currency)} this month.`, url: '/#/groups/' + b.group_id, key: `gbudget:${b.group_id}:${b.category}:${month}:${lvl}` });
    }
  } catch (e) { stats.errors++; console.error('group budget job failed', e?.message); }
  return stats;
}
export { convertMinor, addDays };
