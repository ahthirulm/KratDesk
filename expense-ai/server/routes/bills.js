import { bad, notFound, json, str, uid, now, amountMinor, HttpError } from '../util.js';
import { getRates } from '../fx.js';
import { ensureCategory } from '../data.js';
import { isCurrency, toUsdMinor } from '../../shared/currencies.js';
import { isDate, nextOccurrence, addDays } from '../../shared/money.js';
import { today } from './core.js';

const FREQ = ['once', 'weekly', 'monthly', 'quarterly', 'yearly'];
const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

const view = (b, t) => {
  const d = days(t, b.next_due);
  const left = b.total_installments ? Math.max(b.total_installments - b.paid_count, 0) : null;
  return { ...b, days_until: d, status: d < 0 ? 'overdue' : d === 0 ? 'due_today' : d <= b.remind_days ? 'soon' : 'upcoming',
    remaining_installments: left, remaining_amount: left != null ? left * b.amount : null };
};

async function record(env, user, b, date, amount, accountId, rates) {
  let acc = null;
  if (accountId) { acc = await env.DB.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').bind(String(accountId), user.id).first(); if (!acc) throw notFound('Account not found'); }
  await ensureCategory(env, user.id, b.category, 'expense');
  const next = b.frequency === 'once' ? b.next_due : nextOccurrence(b.next_due, b.frequency);
  const paid = b.paid_count + 1;
  const done = b.frequency === 'once' || (b.total_installments && paid >= b.total_installments);
  // claim this instalment first (compare-and-swap on next_due/paid_count): a double tap, or autopay racing a manual tap, can never record it twice
  const claim = await env.DB.prepare('UPDATE bills SET next_due=?,paid_count=?,active=? WHERE id=? AND user_id=? AND next_due=? AND paid_count=?').bind(next, paid, done ? 0 : 1, b.id, user.id, b.next_due, b.paid_count).run();
  if (!claim.meta.changes) throw new HttpError(409, 'This payment was already recorded');
  await env.DB.prepare('INSERT INTO expenses(id,user_id,kind,title,amount,currency,amount_usd,category,note,date,account_id,source,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid(), user.id, 'expense', b.title, amount, b.currency, toUsdMinor(amount, b.currency, rates), b.category, b.total_installments ? `Instalment ${paid}/${b.total_installments}` : null, date, acc?.id || null, 'bill', now()).run();
}

/** Bills flagged autopay are recorded automatically once they fall due (called from /bootstrap). */
export async function runAutopay(env, user, t, rates) {
  const { results } = await env.DB.prepare('SELECT * FROM bills WHERE user_id=? AND active=1 AND autopay=1 AND next_due<=?').bind(user.id, t).all();
  for (let b of results) for (let g = 0; g < 24 && b.active && b.next_due <= t; g++) {
    try { await record(env, user, b, b.next_due, b.amount, b.account_id, rates); } catch (e) { if (e instanceof HttpError && e.status === 409) break; throw e; }
    b = await env.DB.prepare('SELECT * FROM bills WHERE id=?').bind(b.id).first();
  }
}

const ics = (s) => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
const RR = { weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY', quarterly: 'FREQ=MONTHLY;INTERVAL=3', yearly: 'FREQ=YEARLY' };

export const billRoutes = {
  'GET /bills': async ({ env, user, url }) => {
    const t = today({ url });
    const { results } = await env.DB.prepare('SELECT * FROM bills WHERE user_id=? ORDER BY active DESC,next_due').bind(user.id).all();
    const bills = results.map((b) => view(b, t));
    const act = bills.filter((b) => b.active);
    return json({ bills, summary: { overdue: act.filter((b) => b.status === 'overdue').length, due_soon: act.filter((b) => ['due_today', 'soon'].includes(b.status)).length,
      next30: act.filter((b) => b.days_until <= 30).reduce((a, b) => (b.currency === user.base_currency ? a + b.amount : a), 0) } });
  },
  'POST /bills': async ({ env, user, body }) => {
    if (!FREQ.includes(body.frequency)) throw bad('Pick how often it is due');
    if (!isDate(body.next_due)) throw bad('Pick the due date');
    const inst = body.total_installments ? Math.floor(Number(body.total_installments)) : null;
    if (inst != null && (!(inst >= 1) || inst > 600)) throw bad('Number of payments must be between 1 and 600');
    const remind = Math.min(Math.max(Math.floor(Number(body.remind_days ?? 3)), 0), 60);
    let acc = null; if (body.account_id) { acc = await env.DB.prepare('SELECT id FROM accounts WHERE id=? AND user_id=?').bind(String(body.account_id), user.id).first(); if (!acc) throw notFound('Account not found'); }
    const cat = str(body.category || 'Other', 'Category', { max: 40 }); await ensureCategory(env, user.id, cat, 'expense');
    const v = [str(body.title, 'Title', { min: 1, max: 120 }), amountMinor(body.amount), isCurrency(body.currency) ? body.currency : user.base_currency, cat, acc?.id || null,
      body.frequency, body.next_due, body.frequency === 'once' ? 1 : inst, remind, body.autopay ? 1 : 0, str(body.note, 'Note', { max: 300, optional: true })];
    if (body.id) {
      const r = await env.DB.prepare('UPDATE bills SET title=?,amount=?,currency=?,category=?,account_id=?,frequency=?,next_due=?,total_installments=?,remind_days=?,autopay=?,note=?,active=1 WHERE id=? AND user_id=?').bind(...v, body.id, user.id).run();
      if (!r.meta.changes) throw notFound(); return json({ ok: true });
    }
    const id = uid();
    await env.DB.prepare('INSERT INTO bills(id,user_id,title,amount,currency,category,account_id,frequency,next_due,total_installments,remind_days,autopay,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id, user.id, ...v, now()).run();
    return json({ id });
  },
  'DELETE /bills/:id': async ({ env, user, params }) => { await env.DB.prepare('DELETE FROM bills WHERE id=? AND user_id=?').bind(params.id, user.id).run(); return json({ ok: true }); },
  'POST /bills/:id/pay': async ({ env, user, params, body }) => {
    const b = await env.DB.prepare('SELECT * FROM bills WHERE id=? AND user_id=? AND active=1').bind(params.id, user.id).first(); if (!b) throw notFound('Bill not found');
    const date = isDate(body.date) ? body.date : today({ body, url: new URL('http://x') });
    const { rates } = await getRates(env);
    await record(env, user, b, date, body.amount ? amountMinor(body.amount) : b.amount, body.account_id !== undefined ? body.account_id : b.account_id, rates);
    return json({ ok: true });
  },
  'POST /bills/:id/skip': async ({ env, user, params }) => {
    const b = await env.DB.prepare('SELECT * FROM bills WHERE id=? AND user_id=? AND active=1').bind(params.id, user.id).first(); if (!b) throw notFound('Bill not found');
    if (b.frequency === 'once') throw bad('A one-off bill cannot be skipped — delete it instead');
    await env.DB.prepare('UPDATE bills SET next_due=? WHERE id=?').bind(nextOccurrence(b.next_due, b.frequency), b.id).run(); return json({ ok: true });
  },
  // Calendar file: import once into Google/Apple/Outlook calendar and your phone rings before every due date.
  'GET /bills/calendar': async ({ env, user }) => {
    const { results } = await env.DB.prepare('SELECT * FROM bills WHERE user_id=? AND active=1 ORDER BY next_due').bind(user.id).all();
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SpendWise//Bills//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:SpendWise bills'];
    for (const b of results) {
      const left = b.total_installments ? b.total_installments - b.paid_count : null;
      const rr = b.frequency !== 'once' ? RR[b.frequency] + (left ? `;COUNT=${left}` : '') : null;
      const amt = `${(b.amount / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${b.currency}`;
      L.push('BEGIN:VEVENT', `UID:${b.id}@spendwise`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${b.next_due.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(b.next_due, 1).replace(/-/g, '')}`,
        `SUMMARY:${ics(`💳 ${b.title} — ${amt}`)}`, `DESCRIPTION:${ics(`${b.category}${b.note ? ' · ' + b.note : ''}. Mark it paid in SpendWise.`)}`, ...(rr ? [`RRULE:${rr}`] : []),
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${ics(`${b.title} due ${b.remind_days ? 'in ' + b.remind_days + ' day(s)' : 'today'}`)}`, `TRIGGER:-P${b.remind_days}D`, 'END:VALARM', 'END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return new Response(L.join('\r\n'), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'attachment; filename="spendwise-bills.ics"', 'cache-control': 'no-store' } });
  },
};
