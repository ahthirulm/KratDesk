import { bad, forbidden, notFound, json, str, uid, now, amountMinor } from '../util.js';
import { getRates } from '../fx.js';
import { ensureCategory } from '../data.js';
import { isCurrency, convertMinor, CURRENCIES } from '../../shared/currencies.js';
import { isDate, computeSplits, groupBalances, simplifyDebts } from '../../shared/money.js';

export async function requireMember(env, gid, uid_) {
  const g = await env.DB.prepare('SELECT g.* FROM groups g JOIN group_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=?').bind(gid, uid_).first();
  if (!g) throw notFound('Group not found'); return g;
}
const members = async (env, gid) => (await env.DB.prepare('SELECT u.id,u.username,u.display_name FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY m.joined_at').bind(gid).all()).results;

async function computeBalances(env, gid) {
  const [ex, sp, st] = await Promise.all([
    env.DB.prepare('SELECT id,paid_by,amount FROM group_expenses WHERE group_id=?').bind(gid).all(),
    env.DB.prepare('SELECT s.user_id,s.amount FROM group_splits s JOIN group_expenses e ON e.id=s.expense_id WHERE e.group_id=?').bind(gid).all(),
    env.DB.prepare('SELECT from_user,to_user,amount FROM group_settlements WHERE group_id=?').bind(gid).all()]);
  return groupBalances(ex.results, sp.results, st.results);
}

/** Shared by the API and recurring rent. Validates members, converts currency, stores exact splits. */
export async function createGroupExpense(env, user, gid, b, rates) {
  const g = await requireMember(env, gid, user.id); const mem = new Set((await members(env, gid)).map((m) => m.id));
  const cur = isCurrency(b.currency) ? b.currency : g.currency;
  const orig = amountMinor(b.amount); if (!isDate(b.date)) throw bad('Invalid date');
  const paidBy = String(b.paid_by || user.id); if (!mem.has(paidBy)) throw bad('Payer must be a group member');
  const parts = (Array.isArray(b.parts) && b.parts.length ? b.parts : [...mem].map((id) => ({ user_id: id, value: 1 }))).slice(0, 50).map((p) => ({ user_id: String(p.user_id), value: Number(p.value) }));
  if (parts.some((p) => !mem.has(p.user_id))) throw bad('Everyone in the split must be a group member');
  const mode = ['equal', 'exact', 'percent', 'shares'].includes(b.split_mode) ? b.split_mode : 'equal';
  let splits;
  try {
    const inOrig = computeSplits(orig, mode, parts);
    const total = convertMinor(orig, cur, g.currency, rates);
    splits = cur === g.currency ? inOrig : computeSplits(total, 'shares', inOrig.map((s) => ({ user_id: s.user_id, value: s.amount })));
  } catch (e) { throw bad(e.message); }
  const amount = splits.reduce((a, s) => a + s.amount, 0);
  if (!b.recurring_run && await env.DB.prepare('SELECT 1 FROM group_expenses WHERE group_id=? AND title=? AND orig_amount=? AND orig_currency=? AND paid_by=? AND date=? AND created_at>?').bind(gid, str(b.title, 'Title', { min: 1, max: 120 }), orig, cur, paidBy, b.date, now() - 10000).first())
    throw bad('You just added this exact expense — not added again.');
  const category = str(b.category || 'Other', 'Category', { max: 40 });
  const id = uid();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO group_expenses(id,group_id,title,category,amount,orig_amount,orig_currency,paid_by,date,note,split_mode,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, gid, str(b.title, 'Title', { min: 1, max: 120 }), category, amount, orig, cur, paidBy, b.date, str(b.note, 'Note', { max: 300, optional: true }), mode, user.id, now()),
    ...splits.map((s) => env.DB.prepare('INSERT INTO group_splits(expense_id,user_id,amount) VALUES(?,?,?)').bind(id, s.user_id, s.amount))]);
  return id;
}

export const groupRoutes = {
  'GET /groups': async ({ env, user }) => {
    const { results } = await env.DB.prepare('SELECT g.id,g.name,g.icon,g.currency,g.owner_id FROM groups g JOIN group_members m ON m.group_id=g.id WHERE m.user_id=? ORDER BY g.created_at').bind(user.id).all();
    const out = [];
    for (const g of results) { const bal = await computeBalances(env, g.id); out.push({ ...g, my_balance: bal.get(user.id) || 0, member_count: (await members(env, g.id)).length }); }
    return json({ groups: out });
  },
  'POST /groups': async ({ env, user, body }) => {
    const id = uid(); const cur = isCurrency(body.currency) ? body.currency : user.base_currency;
    await env.DB.batch([
      env.DB.prepare('INSERT INTO groups(id,name,icon,currency,owner_id,created_at) VALUES(?,?,?,?,?,?)').bind(id, str(body.name, 'Name', { min: 1, max: 60 }), str(body.icon || '👥', 'Icon', { max: 8 }), cur, user.id, now()),
      env.DB.prepare('INSERT INTO group_members(group_id,user_id,joined_at) VALUES(?,?,?)').bind(id, user.id, now())]);
    return json({ id });
  },
  'GET /groups/:id': async ({ env, user, params }) => {
    const g = await requireMember(env, params.id, user.id);
    const [mem, ex, sp, st, bal] = await Promise.all([members(env, g.id),
      env.DB.prepare('SELECT * FROM group_expenses WHERE group_id=? ORDER BY date DESC,created_at DESC LIMIT 200').bind(g.id).all(),
      env.DB.prepare('SELECT s.expense_id,s.user_id,s.amount FROM group_splits s JOIN group_expenses e ON e.id=s.expense_id WHERE e.group_id=?').bind(g.id).all(),
      env.DB.prepare('SELECT * FROM group_settlements WHERE group_id=? ORDER BY date DESC,created_at DESC LIMIT 100').bind(g.id).all(), computeBalances(env, g.id)]);
    const by = new Map(); for (const s of sp.results) { if (!by.has(s.expense_id)) by.set(s.expense_id, []); by.get(s.expense_id).push({ user_id: s.user_id, amount: s.amount }); }
    return json({ group: g, members: mem, expenses: ex.results.map((e) => ({ ...e, splits: by.get(e.id) || [] })), settlements: st.results,
      balances: mem.map((m) => ({ user_id: m.id, balance: bal.get(m.id) || 0 })), suggestions: simplifyDebts(bal) });
  },
  'POST /groups/:id': async ({ env, user, params, body }) => {
    const g = await requireMember(env, params.id, user.id); if (g.owner_id !== user.id) throw forbidden('Only the group owner can edit it');
    await env.DB.prepare('UPDATE groups SET name=?,icon=? WHERE id=?').bind(str(body.name, 'Name', { min: 1, max: 60 }), str(body.icon || g.icon, 'Icon', { max: 8 }), g.id).run(); return json({ ok: true });
  },
  'DELETE /groups/:id': async ({ env, user, params }) => {
    const g = await requireMember(env, params.id, user.id); if (g.owner_id !== user.id) throw forbidden('Only the group owner can delete it');
    await env.DB.prepare('DELETE FROM groups WHERE id=?').bind(g.id).run(); return json({ ok: true });
  },
  'POST /groups/:id/members': async ({ env, user, params, body }) => {
    const g = await requireMember(env, params.id, user.id); if (g.owner_id !== user.id) throw forbidden('Only the group owner can add members');
    const u = await env.DB.prepare('SELECT id FROM users WHERE username=? AND disabled=0').bind(str(body.username, 'Username', { min: 3, max: 32 }).toLowerCase()).first();
    if (!u) throw notFound('No user with that username');
    await env.DB.prepare('INSERT OR IGNORE INTO group_members(group_id,user_id,joined_at) VALUES(?,?,?)').bind(g.id, u.id, now()).run(); return json({ ok: true });
  },
  'DELETE /groups/:id/members/:uid': async ({ env, user, params }) => {
    const g = await requireMember(env, params.id, user.id);
    if (params.uid !== user.id && g.owner_id !== user.id) throw forbidden();
    if (params.uid === g.owner_id) throw bad('The owner cannot leave — delete the group instead');
    const bal = await computeBalances(env, g.id);
    if ((bal.get(params.uid) || 0) !== 0) throw bad('Settle up first: this member still has a balance');
    const used = await env.DB.prepare('SELECT 1 FROM group_expenses WHERE group_id=? AND paid_by=? UNION SELECT 1 FROM group_splits s JOIN group_expenses e ON e.id=s.expense_id WHERE e.group_id=? AND s.user_id=? LIMIT 1').bind(g.id, params.uid, g.id, params.uid).first();
    if (used) throw bad('This member appears in past expenses, so they stay in the group (balance is zero).');
    await env.DB.prepare('DELETE FROM group_members WHERE group_id=? AND user_id=?').bind(g.id, params.uid).run(); return json({ ok: true });
  },
  'POST /groups/:id/expenses': async ({ env, user, params, body }) => {
    const { rates } = await getRates(env); const id = await createGroupExpense(env, user, params.id, body, rates);
    await ensureCategory(env, user.id, str(body.category || 'Other', 'Category', { max: 40 }), 'expense'); return json({ id });
  },
  'DELETE /groups/:id/expenses/:eid': async ({ env, user, params }) => {
    const g = await requireMember(env, params.id, user.id);
    const e = await env.DB.prepare('SELECT created_by,paid_by FROM group_expenses WHERE id=? AND group_id=?').bind(params.eid, g.id).first(); if (!e) throw notFound();
    if (![e.created_by, e.paid_by, g.owner_id].includes(user.id)) throw forbidden('Only the creator, payer or group owner can delete this');
    await env.DB.prepare('DELETE FROM group_expenses WHERE id=?').bind(params.eid).run(); return json({ ok: true });
  },
  'POST /groups/:id/settle': async ({ env, user, params, body }) => {
    const g = await requireMember(env, params.id, user.id); const mem = new Set((await members(env, g.id)).map((m) => m.id));
    const from = String(body.from_user), to = String(body.to_user);
    if (!mem.has(from) || !mem.has(to) || from === to) throw bad('Pick two different members');
    if (![from, to].includes(user.id) && g.owner_id !== user.id) throw forbidden('Only the people involved (or the owner) can record a payment');
    if (!isDate(body.date)) throw bad('Invalid date');
    await env.DB.prepare('INSERT INTO group_settlements(id,group_id,from_user,to_user,amount,date,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(uid(), g.id, from, to, amountMinor(body.amount), body.date, str(body.note, 'Note', { max: 200, optional: true }), user.id, now()).run(); return json({ ok: true });
  },
  'DELETE /groups/:id/settlements/:sid': async ({ env, user, params }) => {
    const g = await requireMember(env, params.id, user.id);
    const s = await env.DB.prepare('SELECT created_by FROM group_settlements WHERE id=? AND group_id=?').bind(params.sid, g.id).first(); if (!s) throw notFound();
    if (s.created_by !== user.id && g.owner_id !== user.id) throw forbidden();
    await env.DB.prepare('DELETE FROM group_settlements WHERE id=?').bind(params.sid).run(); return json({ ok: true });
  },
};
export { CURRENCIES };
