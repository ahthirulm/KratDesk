// Split + settlement maths. All values are integer minor units. Remainders are
// distributed so the parts ALWAYS sum exactly to the total.

function distribute(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) throw new Error('Nothing to split between');
  const raw = weights.map((w) => (total * w) / sum);
  const base = raw.map(Math.floor);
  let left = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k++, left--) base[order[k % order.length][1]]++;
  return base;
}

/**
 * @param {number} total minor units
 * @param {'equal'|'exact'|'percent'|'shares'} mode
 * @param {Array<{user_id:string, value?:number}>} parts value = exact amount (major units), percent, or share count
 * @returns {Array<{user_id:string, amount:number}>}
 */
export function computeSplits(total, mode, parts) {
  if (!Number.isInteger(total) || total <= 0) throw new Error('Invalid amount');
  if (!Array.isArray(parts) || parts.length === 0) throw new Error('Pick at least one person');
  const ids = parts.map((p) => p.user_id);
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate participant');
  let amounts;
  if (mode === 'equal') amounts = distribute(total, parts.map(() => 1));
  else if (mode === 'shares') {
    const w = parts.map((p) => Number(p.value));
    if (w.some((x) => !(x >= 0) || !Number.isFinite(x))) throw new Error('Invalid shares');
    amounts = distribute(total, w);
  } else if (mode === 'percent') {
    const w = parts.map((p) => Number(p.value));
    if (w.some((x) => !(x >= 0) || !Number.isFinite(x))) throw new Error('Invalid percentage');
    if (Math.abs(w.reduce((a, b) => a + b, 0) - 100) > 0.01) throw new Error('Percentages must add up to 100');
    amounts = distribute(total, w);
  } else if (mode === 'exact') {
    amounts = parts.map((p) => Math.round(Number(p.value) * 100));
    if (amounts.some((x) => !Number.isInteger(x) || x < 0)) throw new Error('Invalid amount');
    if (amounts.reduce((a, b) => a + b, 0) !== total) throw new Error('Amounts must add up to the total');
  } else throw new Error('Unknown split mode');
  return parts.map((p, i) => ({ user_id: p.user_id, amount: amounts[i] }));
}

/** net balance per user: positive = is owed money, negative = owes. */
export function groupBalances(expenses, splits, settlements) {
  const bal = new Map();
  const add = (u, v) => bal.set(u, (bal.get(u) || 0) + v);
  for (const e of expenses) add(e.paid_by, e.amount);
  for (const s of splits) add(s.user_id, -s.amount);
  for (const s of settlements) { add(s.from_user, s.amount); add(s.to_user, -s.amount); }
  return bal;
}

/** Minimal-ish list of transfers that clears all balances (greedy). */
export function simplifyDebts(bal) {
  const cred = [], debt = [];
  for (const [u, v] of bal) { if (v > 0) cred.push([u, v]); else if (v < 0) debt.push([u, -v]); }
  cred.sort((a, b) => b[1] - a[1]); debt.sort((a, b) => b[1] - a[1]);
  const out = []; let i = 0, j = 0;
  while (i < cred.length && j < debt.length) {
    const x = Math.min(cred[i][1], debt[j][1]);
    if (x > 0) out.push({ from: debt[j][0], to: cred[i][0], amount: x });
    cred[i][1] -= x; debt[j][1] -= x;
    if (cred[i][1] === 0) i++;
    if (debt[j][1] === 0) j++;
  }
  return out;
}

// ---- dates (all YYYY-MM-DD strings, UTC arithmetic so timezones never shift them)
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
export const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
export function nextOccurrence(s, freq) {
  if (freq === 'daily') return addDays(s, 1);
  if (freq === 'weekly') return addDays(s, 7);
  if (freq === 'monthly') return addMonths(s, 1);
  if (freq === 'quarterly') return addMonths(s, 3);
  return addMonths(s, 12);
}
