import { bad, forbidden, notFound, json, str, uid, now, amountMinor } from '../util.js';
import { isCurrency } from '../../shared/currencies.js';
import { isDate } from '../../shared/money.js';
import { getRates } from '../fx.js';
import { ensureCategory, tripFor } from '../data.js';
import { toUsdMinor } from '../../shared/currencies.js';

async function mine(env, id, userId) {
  const l = await env.DB.prepare('SELECT * FROM loans WHERE id=? AND (lender_id=? OR borrower_id=?)').bind(id, userId, userId).first();
  if (!l) throw notFound('Loan not found'); return l;
}
const paidOf = async (env, id) => (await env.DB.prepare('SELECT COALESCE(SUM(amount),0) s FROM loan_payments WHERE loan_id=?').bind(id).first()).s;

export const loanRoutes = {
  'GET /loans': async ({ env, user }) => {
    const { results } = await env.DB.prepare(
      `SELECT l.*, lu.display_name lender_name, lu.username lender_username, bu.display_name borrower_name, bu.username borrower_username
         FROM loans l JOIN users lu ON lu.id=l.lender_id JOIN users bu ON bu.id=l.borrower_id
        WHERE l.lender_id=? OR l.borrower_id=? ORDER BY l.date DESC,l.created_at DESC LIMIT 300`).bind(user.id, user.id).all();
    const ids = results.map((r) => r.id);
    const pays = ids.length ? (await env.DB.prepare(`SELECT * FROM loan_payments WHERE loan_id IN (${ids.map(() => '?').join(',')}) ORDER BY date DESC,created_at DESC`).bind(...ids).all()).results : [];
    const loans = results.map((l) => {
      const p = pays.filter((x) => x.loan_id === l.id); const paid = p.reduce((a, x) => a + x.amount, 0);
      const iLend = l.lender_id === user.id;
      return { ...l, direction: iLend ? 'lent' : 'borrowed', counterparty: iLend ? l.borrower_name : l.lender_name, counterparty_username: iLend ? l.borrower_username : l.lender_username,
        paid, outstanding: l.amount - paid, settled: paid >= l.amount, needs_my_approval: l.status === 'pending' && l.created_by !== user.id, payments: p };
    });
    const totals = {};
    for (const l of loans) if (l.status === 'active' && !l.settled) { const t = (totals[l.currency] ||= { lent: 0, borrowed: 0 }); t[l.direction] += l.outstanding; }
    // loans with people who have no account (private to me, no approval step) share the same shape
    const { results: xs } = await env.DB.prepare('SELECT * FROM ext_loans WHERE user_id=? ORDER BY date DESC,created_at DESC LIMIT 300').bind(user.id).all();
    const xp = xs.length ? (await env.DB.prepare(`SELECT * FROM ext_loan_payments WHERE loan_id IN (${xs.map(() => '?').join(',')}) ORDER BY date DESC,created_at DESC`).bind(...xs.map((x) => x.id)).all()).results : [];
    for (const x of xs) {
      const p = xp.filter((y) => y.loan_id === x.id); const paid = p.reduce((a, y) => a + y.amount, 0);
      loans.push({ ...x, ext: true, status: 'active', counterparty: x.person, counterparty_username: null, paid, outstanding: x.amount - paid, settled: paid >= x.amount, needs_my_approval: false, payments: p });
      if (paid < x.amount) { const t = (totals[x.currency] ||= { lent: 0, borrowed: 0 }); t[x.direction] += x.amount - paid; }
    }
    return json({ loans, totals });
  },
  'POST /xloans': async ({ env, user, body }) => {
    if (!isDate(body.date)) throw bad('Invalid date'); if (body.due_date && !isDate(body.due_date)) throw bad('Invalid due date');
    const person = str(body.person, 'Name', { min: 1, max: 60 }), cur = isCurrency(body.currency) ? body.currency : user.base_currency, amount = amountMinor(body.amount);
    const direction = body.direction === 'lent' ? 'lent' : 'borrowed', id = uid(), note = str(body.note, 'Note', { max: 300, optional: true });
    const twin = await env.DB.prepare('SELECT id FROM ext_loans WHERE user_id=? AND lower(person)=lower(?) AND direction=? AND amount=? AND currency=? AND date=? AND created_at>?').bind(user.id, person, direction, amount, cur, body.date, now() - 120000).first();
    if (twin) return json({ id: twin.id, duplicate: true });          // double tap / retry: same loan within 2 minutes is not created again
    const stmts = [env.DB.prepare('INSERT INTO ext_loans(id,user_id,person,direction,amount,currency,note,date,due_date,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id, user.id, person, direction, amount, cur, note, body.date, body.due_date || null, now())];
    if (body.expense_title && direction === 'borrowed') {      // "borrowed X from A and paid for Y": also record the purchase
      const { rates } = await getRates(env); const cat = str(body.expense_category || 'Other', 'Category', { max: 40 }); await ensureCategory(env, user.id, cat, 'expense'); const trip = await tripFor(env, user.id, body.date);
      stmts.push(env.DB.prepare('INSERT INTO expenses(id,user_id,kind,title,amount,currency,amount_usd,category,note,date,source,created_at,trip_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid(), user.id, 'expense', str(body.expense_title, 'Title', { min: 1, max: 120 }), amount, cur, toUsdMinor(amount, cur, rates), cat, `Borrowed from ${person} — repay later`, body.date, 'text', now(), trip?.id || null));
    }
    await env.DB.batch(stmts); return json({ id });
  },
  'POST /xloans/:id/payments': async ({ env, user, params, body }) => {
    const l = await env.DB.prepare('SELECT * FROM ext_loans WHERE id=? AND user_id=?').bind(params.id, user.id).first(); if (!l) throw notFound('Loan not found');
    if (!isDate(body.date)) throw bad('Invalid date');
    const paid = (await env.DB.prepare('SELECT COALESCE(SUM(amount),0) s FROM ext_loan_payments WHERE loan_id=?').bind(l.id).first()).s, amt = amountMinor(body.amount);
    if (amt > l.amount - paid) throw bad('That is more than the outstanding balance');
    await env.DB.prepare('INSERT INTO ext_loan_payments(id,loan_id,amount,date,note,created_at) VALUES(?,?,?,?,?,?)').bind(uid(), l.id, amt, body.date, str(body.note, 'Note', { max: 200, optional: true }), now()).run(); return json({ ok: true });
  },
  'DELETE /xloans/:id/payments/:pid': async ({ env, user, params }) => {
    const l = await env.DB.prepare('SELECT id FROM ext_loans WHERE id=? AND user_id=?').bind(params.id, user.id).first(); if (!l) throw notFound();
    await env.DB.prepare('DELETE FROM ext_loan_payments WHERE id=? AND loan_id=?').bind(params.pid, l.id).run(); return json({ ok: true });
  },
  'DELETE /xloans/:id': async ({ env, user, params }) => { await env.DB.prepare('DELETE FROM ext_loans WHERE id=? AND user_id=?').bind(params.id, user.id).run(); return json({ ok: true }); },
  'POST /loans': async ({ env, user, body }) => {
    const other = await env.DB.prepare('SELECT id FROM users WHERE username=? AND disabled=0 AND id<>?').bind(str(body.username, 'Username', { min: 3, max: 32 }).toLowerCase(), user.id).first();
    if (!other) throw notFound('No other user with that username');
    if (!isDate(body.date)) throw bad('Invalid date'); if (body.due_date && !isDate(body.due_date)) throw bad('Invalid due date');
    const lent = body.direction !== 'borrowed';
    const twin = await env.DB.prepare('SELECT id FROM loans WHERE created_by=? AND lender_id=? AND borrower_id=? AND amount=? AND currency=? AND date=? AND created_at>?').bind(user.id, lent ? user.id : other.id, lent ? other.id : user.id, amountMinor(body.amount), isCurrency(body.currency) ? body.currency : user.base_currency, body.date, now() - 120000).first();
    if (twin) return json({ ok: true, duplicate: true });
    await env.DB.prepare('INSERT INTO loans(id,lender_id,borrower_id,amount,currency,note,date,due_date,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid(), lent ? user.id : other.id, lent ? other.id : user.id, amountMinor(body.amount), isCurrency(body.currency) ? body.currency : user.base_currency,
        str(body.note, 'Note', { max: 300, optional: true }), body.date, body.due_date || null, 'pending', user.id, now()).run();
    return json({ ok: true });
  },
  // the other person confirms the loan is real before it counts
  'POST /loans/:id/accept': async ({ env, user, params }) => {
    const l = await mine(env, params.id, user.id); if (l.created_by === user.id || l.status !== 'pending') throw forbidden('Only the other person can accept');
    await env.DB.prepare("UPDATE loans SET status='active' WHERE id=?").bind(l.id).run(); return json({ ok: true });
  },
  'DELETE /loans/:id': async ({ env, user, params }) => {
    const l = await mine(env, params.id, user.id); if (l.status !== 'pending') throw bad('Only unconfirmed loans can be removed. Record a payment (or forgiveness) instead.');
    await env.DB.prepare('DELETE FROM loans WHERE id=?').bind(l.id).run(); return json({ ok: true });
  },
  'POST /loans/:id/payments': async ({ env, user, params, body }) => {
    const l = await mine(env, params.id, user.id); if (l.status !== 'active') throw bad('Loan is not confirmed yet');
    if (!isDate(body.date)) throw bad('Invalid date');
    const amt = amountMinor(body.amount), left = l.amount - (await paidOf(env, l.id));
    if (amt > left) throw bad('That is more than the outstanding balance');
    await env.DB.prepare('INSERT INTO loan_payments(id,loan_id,amount,date,note,created_by,created_at) VALUES(?,?,?,?,?,?,?)')
      .bind(uid(), l.id, amt, body.date, str(body.note, 'Note', { max: 200, optional: true }), user.id, now()).run(); return json({ ok: true });
  },
  'DELETE /loans/:id/payments/:pid': async ({ env, user, params }) => {
    const l = await mine(env, params.id, user.id);
    const p = await env.DB.prepare('SELECT created_by FROM loan_payments WHERE id=? AND loan_id=?').bind(params.pid, l.id).first(); if (!p) throw notFound();
    if (p.created_by !== user.id) throw forbidden('Only the person who recorded a payment can remove it');
    await env.DB.prepare('DELETE FROM loan_payments WHERE id=?').bind(params.pid).run(); return json({ ok: true });
  },
};
