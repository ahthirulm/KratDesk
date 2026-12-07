// "Type anything" endpoint. Interprets free text and either records it (plain expense/income) or returns a
// confirmation card whose `action` is just a call to an existing, fully validated endpoint.
// Names are resolved ONLY against the signed-in user's own accounts, goals, groups and group-mates.
import { json, str } from '../util.js';
import { detectIntent, parseBill, parseLoan, parseSplit, parseTransfer, parseSaving } from '../../shared/intent.js';
import { getCategories } from '../data.js';
import { guessCategory } from '../../shared/parse.js';
import { expenseRoutes } from './expenses.js';
import { today } from './core.js';

const fmt = (minor, cur) => `${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
const clarify = (message) => json({ intent: 'clarify', message });
const confirm = (type, title, lines, path, body) => json({ intent: 'confirm', type, title, lines, action: { path, body } });
const FREQ_TXT = { once: 'One time', weekly: 'Every week', monthly: 'Every month', quarterly: 'Every 3 months (term)', yearly: 'Every year' };

const nameHit = (text, name) => { const n = name.toLowerCase(); return text.includes(n) || n.split(/\s+/).filter((w) => w.length >= 4).some((w) => text.includes(w)); };

async function mates(env, user) {
  // people who share a group with me (so names resolve only inside circles I already belong to)
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT u.id,u.username,u.display_name,m2.group_id FROM group_members m1 JOIN group_members m2 ON m2.group_id=m1.group_id
       JOIN users u ON u.id=m2.user_id WHERE m1.user_id=? AND u.disabled=0 AND u.id<>?`).bind(user.id, user.id).all();
  return results;
}
const sameName = (p, tok) => p.username === tok || p.display_name.toLowerCase() === tok || p.display_name.toLowerCase().split(/\s+/)[0] === tok;

export const smartRoutes = {
  'POST /ai/smart': async (ctx) => {
    const { env, user, body } = ctx;
    const text = str(body.text, 'Text', { min: 2, max: 500 }); const t = today({ body, url: new URL('http://x') });
    const opts = { today: t, defaultCurrency: user.base_currency };
    let intent = detectIntent(text);

    if (intent === 'question') return json({ intent: 'question', question: text });

    if (intent === 'goal?') {
      const { results: goals } = await env.DB.prepare('SELECT id,name,currency FROM goals WHERE user_id=?').bind(user.id).all();
      const low = text.toLowerCase(); const g = goals.find((x) => nameHit(low, x.name));
      const p = g && parseSaving(text, opts);
      if (g && p) {
        const cur = p.currency === user.base_currency && g.currency !== user.base_currency ? g.currency : p.currency;
        return confirm('goal', `Add to “${g.name}”`, [['Plan', g.name], ['Amount', fmt(Math.round(p.amount * 100), cur)], ['Date', p.date]], `/goals/${g.id}/contribute`, { amount: p.amount, date: p.date });
      }
      intent = /\b(every|each|monthly|weekly|yearly|due|remind)/i.test(text) ? 'bill' : 'expense';
    }

    if (intent === 'bill') {
      const b = parseBill(text, opts); if (!b) return clarify('I need an amount to schedule a payment, e.g. “school fee 45,000 every term”.');
      const lines = [['Payment', b.title], ['Amount', fmt(Math.round(b.amount * 100), b.currency)], ['Repeats', FREQ_TXT[b.frequency]], ['First due', b.next_due]];
      if (b.total_installments) lines.push(['Number of payments', `${b.total_installments} (total ${fmt(Math.round(b.amount * 100) * b.total_installments, b.currency)})`]);
      lines.push(['Reminder', `${b.remind_days} day(s) before`], ['Category', b.category]);
      return confirm('bill', 'Schedule this payment', lines, '/bills', { ...b, amount: b.amount, autopay: false });
    }

    if (intent === 'transfer') {
      const p = parseTransfer(text, opts); if (!p) return clarify('Try: “transfer 20,000 from Commercial Bank to Cash”.');
      const { results: accs } = await env.DB.prepare('SELECT id,name,currency FROM accounts WHERE user_id=? AND archived=0').bind(user.id).all();
      const find = (q) => accs.filter((a) => a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
      const from = find(p.from), to = find(p.to);
      if (!from || !to || from.id === to.id) return clarify(`I couldn't match both accounts. Your accounts: ${accs.map((a) => a.name).join(', ') || 'none yet'}.`);
      return confirm('transfer', 'Transfer between accounts', [['From', from.name], ['To', to.name], ['Amount', fmt(Math.round(p.amount * 100), from.currency)], ['Date', p.date]], '/transfers', { from_account: from.id, to_account: to.id, amount: p.amount, date: p.date });
    }

    if (intent === 'loan') {
      const p = parseLoan(text, opts); if (!p) return clarify('Try: “lent kamal 5000” or “borrowed 2000 from amma” (use their username).');
      const toks = p.tokens.filter((x) => x !== user.username);
      const { results: found } = toks.length ? await env.DB.prepare(`SELECT id,username,display_name FROM users WHERE disabled=0 AND id<>? AND username IN (${toks.map(() => '?').join(',')})`).bind(user.id, ...toks).all() : { results: [] };
      let who = found.find((u) => u.username === p.who) || (found.length === 1 ? found[0] : null);
      if (!who) { const m = (await mates(env, user)).filter((x) => p.tokens.some((tk) => sameName(x, tk))); if (m.length) who = m[0]; }
      if (!who && p.direction === 'borrowed' && /\b(paid|pay|bought|for)\b/i.test(text)) {
        // lender has no account here: still record what was bought, with a "repay later" note
        const name = (p.who || '').replace(/^./, (c) => c.toUpperCase()) || 'someone';
        const what = (/\b(?:paid for|bought|for|at)\s+(.+?)(?:[.,;]|\s+so\b|\s+and\b|$)/i.exec(text)?.[1] || 'Borrowed expense').replace(/\s+/g, ' ').trim().slice(0, 60);
        const title = what.charAt(0).toUpperCase() + what.slice(1);
        const cats = await getCategories(env, user.id); const g = guessCategory(title, 'expense');
        const category = cats.some((c) => c.name === g) ? g : 'Other';
        return confirm('expense', 'Record expense (to repay later)', [['Expense', title], ['Amount', fmt(Math.round(p.amount * 100), p.currency)], ['Category', category], ['Date', p.date], ['Note', `Borrowed from ${name} — repay later`], ['Tip', `${name} has no account here, so this is tracked as a note. Ask the admin to create an account for them to track the loan properly.`]],
          '/expenses', { title, amount: p.amount, currency: p.currency, date: p.date, category, kind: 'expense', note: `Borrowed from ${name} — repay later` });
      }
      if (!who) return clarify('I couldn’t find that person. Loans are between members with an account here — use their exact username, e.g. “lent kamal 5000”. Not a member yet? Ask the admin to create their account.');
      return confirm('loan', p.direction === 'lent' ? `Lend to ${who.display_name}` : `Borrow from ${who.display_name}`,
        [['Direction', p.direction === 'lent' ? 'You lent' : 'You borrowed'], ['Person', `${who.display_name} (@${who.username})`], ['Amount', fmt(Math.round(p.amount * 100), p.currency)], ['Date', p.date], ['Note', `${who.display_name} must accept before it counts`]],
        '/loans', { username: who.username, direction: p.direction, amount: p.amount, currency: p.currency, date: p.date });
    }

    if (intent === 'group') {
      const p = parseSplit(text, opts); if (!p) return clarify('Try: “split dinner 6000 with amma and bob”.');
      const { results: groups } = await env.DB.prepare('SELECT g.id,g.name,g.currency FROM groups g JOIN group_members m ON m.group_id=g.id WHERE m.user_id=?').bind(user.id).all();
      if (!groups.length) return clarify('You are not in any group yet. Create one on the Split page first.');
      const all = await mates(env, user);
      const named = new Set(); const missing = [];
      for (const tk of p.tokens) { const hit = all.filter((x) => sameName(x, tk)); if (hit.length) hit.forEach((x) => named.add(x.id)); else if (!groups.some((g) => p.raw.includes(g.name.toLowerCase()) && g.name.toLowerCase().split(/\s+/).includes(tk))) missing.push(tk); }
      let cand = groups.filter((g) => p.raw.includes(g.name.toLowerCase()));
      if (!cand.length) cand = groups.filter((g) => [...named].every((id) => all.some((x) => x.id === id && x.group_id === g.id)));
      if (cand.length !== 1) return clarify(cand.length ? `Which group? Add “in ${cand.map((g) => g.name).join('” or “in ')}” to your message.` : 'I couldn’t find a group that has all those people.');
      if (missing.length && !named.size) return clarify(`I couldn’t find ${missing.join(', ')} in your groups.`);
      const g = cand[0];
      const members = (await env.DB.prepare('SELECT u.id,u.display_name FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=?').bind(g.id).all()).results;
      const ids = named.size ? [user.id, ...[...named].filter((id) => members.some((m) => m.id === id))] : members.map((m) => m.id);
      const names = ids.map((id) => (id === user.id ? 'You' : members.find((m) => m.id === id)?.display_name)).join(', ');
      return confirm('group', `Split in “${g.name}”`, [['Expense', p.title], ['Amount', fmt(Math.round(p.amount * 100), p.currency)], ['Paid by', 'You'], ['Split equally', names], ['Group', g.name], ['Date', p.date]],
        `/groups/${g.id}/expenses`, { title: p.title, amount: p.amount, currency: p.currency, date: p.date, category: p.category, paid_by: user.id, split_mode: 'equal', parts: ids.map((id) => ({ user_id: id, value: 1 })) });
    }

    // plain expense / income: record immediately (undoable)
    const r = await expenseRoutes['POST /ai/record'](ctx); const d = await r.json();
    if (r.status === 422) return clarify(d.error);
    return json({ intent: 'expense', ...d }, r.status);
  },
};
export { getCategories };
