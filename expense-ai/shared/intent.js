// Deterministic intent detection + field extraction for the "type anything" bar.
// Pure functions (no I/O) so they are fully unit-tested. Server resolves names -> real records.
import { parseOne, findDate, guessCategory } from './parse.js';
import { addDays, addMonths, isDate } from './money.js';
import { looksLikeSms } from './sms.js';

export function detectIntent(raw) {
  const t = raw.trim().toLowerCase();
  if (/\?\s*$/.test(t) || /^(how|what|which|when|where|who|show|list|total|average|compare|did i|do i|am i|can i)\b/.test(t)) return 'question';
  if (looksLikeSms(raw)) return 'sms';
  if (/\btransfer(?:red)?\b/.test(t) && /\bfrom\b/.test(t) && /\bto\b/.test(t)) return 'transfer';
  if (/\d/.test(t) && !/\b(transfer|from|paid|pay|bought|payment|bill|instal?lments?)\b/.test(t)
    && ((/\baccounts?\b/.test(t) && /\b(add|create|open|new|make|set\s?up|balance|has|have|now|is|with)\b/.test(t)) || (/\b(credit cards?|debit cards?|wallet|cash)\b/.test(t) && /\b(add|create|open|new|make|owe|owing|outstanding|limit|balance)\b/.test(t)))) return 'account';
  if (/\b(repaid|repay|paid back|returned|gave back|settled)\b|\bpaid \w+ back\b|\b\w+ (paid|returned|repaid) me\b/.test(t) && !/\bsplit\b/.test(t)) return 'repay';
  if (/\b(lent|lend|loaned|borrowed|borrow)\b/.test(t)) return 'loan';
  if (/\bsplit\b|\bshare\b.*\bwith\b/.test(t)) return 'group';
  if (/\b(save|saved|saving|deposit|deposited|contribute|contributed|put|add)\b.*\b(to|into|towards|for|in)\b/.test(t)) return 'goal?';       // confirmed only if a goal name matches
  if (/\b(every|each|monthly|weekly|yearly|annually|quarterly|instal?lments?|emi|due|remind(?:er)?|schedule[d]?|per month|per year|per term|a month)\b/.test(t)) return 'bill';
  return 'expense';
}

const MONTH_RE = /(?:every|each)\s+(?:(\d+)\s+)?(week|month|year|term|quarter)s?/;
export function parseBill(raw, { today, defaultCurrency }) {
  const t = raw.toLowerCase();
  const base = parseOne(raw, { today, defaultCurrency }); if (!base) return null;
  let frequency = 'once';
  if (/\b(weekly|every week|each week|per week|a week)\b/.test(t)) frequency = 'weekly';
  else if (/\b(quarterly|every term|each term|per term|every 3 months|every three months|every quarter)\b/.test(t)) frequency = 'quarterly';
  else if (/\b(yearly|annually|annual|every year|each year|per year|a year)\b/.test(t)) frequency = 'yearly';
  else if (/\b(monthly|every month|each month|per month|a month|emi|instal?lments?)\b/.test(t)) frequency = 'monthly';
  const m = /(?:for|x|over|×)\s*(\d{1,3})\s*(?:instal?lments?|payments?|months?|terms?|times|weeks?|years?)/.exec(t) || /(\d{1,3})\s*(?:instal?lments?|payments?)\b/.exec(t);
  const total = m && frequency !== 'once' ? Math.min(Number(m[1]), 600) : null;
  const r = /(?:remind(?:er)?(?:\s+me)?\s*(?:about it\s*)?)(\d{1,2})\s*days?(?:\s*before)?/.exec(t) || /(\d{1,2})\s*days?\s*before/.exec(t);
  const remind = r ? Math.min(Number(r[1]), 60) : 3;
  // due date: explicit date phrase, or "on the 5th" (next such day-of-month on/after today)
  let due = findDate(raw, today)?.date;
  const od = /\b(?:on|by|every)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/.exec(t);
  if (od && !due) { const d = Number(od[1]); const [y, mo, td] = today.split('-').map(Number); let cand = new Date(Date.UTC(y, mo - 1, Math.min(d, 28 + 3))); if (cand.getUTCMonth() !== mo - 1) cand = new Date(Date.UTC(y, mo, 0)); let s = cand.toISOString().slice(0, 10); if (s < today) { const n = new Date(Date.UTC(y, mo, Math.min(d, 28))); s = n.toISOString().slice(0, 10); } due = s; }
  if (/\bnext month\b/.test(t) && !due) due = addDays(today, 30);
  if (!due) due = today;
  let title = raw
    .replace(/(?:rs\.?|lkr|usd|eur|gbp|inr|\$|€|£)?\s*\d[\d,]*(?:\.\d+)?\s*(?:[kKmM](?![a-zA-Z]))?\s*(?:rs\.?|lkr|usd|eur|gbp|inr)?/i, ' ')
    .replace(/remind(?:er)?(?:\s+me)?[^,.;]*/i, ' ').replace(MONTH_RE, ' ').replace(/\b(weekly|monthly|yearly|annually|quarterly|per (?:month|year|week|term)|a (?:month|week|year)|every \w+|each \w+)\b/gi, ' ')
    .replace(/\b(for|x|over)\s*\d+\s*\w+/i, ' ').replace(/\b(due|on|by|the|schedule[d]?|pay|payment|bill|please|set|add|create|new)\b/gi, ' ')
    .replace(/\b\d{1,2}(?:st|nd|rd|th)\b/gi, ' ').replace(/\b(today|tomorrow|next month)\b/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '');
  if (!title) title = base.title && base.title !== 'Expense' ? base.title : 'Bill';
  title = title.charAt(0).toUpperCase() + title.slice(1);
  let category = guessCategory(title + ' ' + t, 'expense');
  if (/\b(emi|loan|instal?lment|insurance|leasing|credit card)\b/.test(t)) category = 'Bills & Utilities';
  return { title, amount: base.amount, currency: base.currency, category, frequency, next_due: due, total_installments: total, remind_days: remind };
}

/** "lent kamal 5000", "borrowed 2000 from amma" -> {direction, who, rest} */
/** Forward-looking due date: "next month", "in 2 weeks", "end of month", "by the 15th", "by 20 jan", "tomorrow", "next friday". */
const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
export function parseDue(raw, today) {
  const t = raw; let m; const r = (d) => ({ date: d, span: [m.index, m.index + m[0].length] });
  if ((m = /\b(?:by|on|before|until)\s+(\d{4}-\d{2}-\d{2})\b/i.exec(t)) && isDate(m[1])) return r(m[1]);
  if ((m = /\b(?:in|after)\s+(\d{1,3})\s*(day|week|month)s?\b/i.exec(t))) { const n = +m[1]; return r(m[2].toLowerCase() === 'day' ? addDays(today, n) : m[2].toLowerCase() === 'week' ? addDays(today, 7 * n) : addMonths(today, n)); }
  if ((m = /\bnext month\b/i.exec(t))) return r(addMonths(today, 1));
  if ((m = /\bnext week\b/i.exec(t))) return r(addDays(today, 7));
  if ((m = /\b(?:end of|by the end of|by end of)\s+(?:the\s+|this\s+)?month\b/i.exec(t))) { const [y, mo] = today.split('-').map(Number); return r(new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)); }
  if ((m = /\b(?:(?:pay|repay|return|back|due)\s+)?tomorrow\b/i.exec(t)) && /(pay|repay|return|due|back)/i.test(t)) return r(addDays(today, 1));
  if ((m = /\b(?:by|on|before|until)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?!\s*(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i.exec(t))) {
    const [y, mo, td] = today.split('-').map(Number); let yy = y, mm = mo; const d = +m[1]; if (d <= td) { mm++; if (mm > 12) { mm = 1; yy++; } }
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate(); return r(`${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`);
  }
  const fwd = (d, mi) => { let y = +today.slice(0, 4); let s = `${y}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (s < today) { y++; s = `${y}-${String(mi + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; } return isDate(s) ? s : null; };
  const mon = MON.join('|');
  if ((m = new RegExp(`\\b(?:by|on|before|until)\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${mon})[a-z]*\\b`, 'i').exec(t))) { const d = fwd(+m[1], MON.indexOf(m[2].toLowerCase())); if (d) return r(d); }
  if ((m = new RegExp(`\\b(?:by|on|before|until)\\s+(${mon})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i').exec(t))) { const d = fwd(+m[2], MON.indexOf(m[1].toLowerCase())); if (d) return r(d); }
  if ((m = /\bnext\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(t))) { const w = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(m[1].toLowerCase()); const cur = new Date(today + 'T00:00:00Z').getUTCDay(); return r(addDays(today, ((w - cur + 7) % 7) || 7)); }
  return null;
}

export function parseLoan(raw, opts) {
  const due = parseDue(raw, opts.today);
  const text = due ? (raw.slice(0, due.span[0]) + ' ' + raw.slice(due.span[1])).replace(/\s+/g, ' ') : raw;   // the due phrase must not become the loan date
  const t = text.trim();
  const direction = /\b(borrowed|borrow)\b/i.test(t) ? 'borrowed' : 'lent';
  const base = parseOne(text, opts); if (!base) return null;
  const nameMatch = /\b(?:to|from)\s+@?([a-z0-9._-]{3,32})\b/i.exec(t) || /\b(?:lent|lend|loaned|borrowed)\s+@?([a-z][a-z0-9._-]{2,31})\b/i.exec(t);
  const tokens = [...new Set((t.toLowerCase().match(/@?[a-z0-9][a-z0-9._-]{2,31}/g) || []).map((x) => x.replace(/^@/, '')))];
  return { direction, amount: base.amount, currency: base.currency, date: base.date, due_date: due ? due.date : null, who: nameMatch ? nameMatch[1].toLowerCase() : null, tokens, note: null };
}

/** "split dinner 6000 with amma and bob in family" */
export function parseSplit(raw, opts) {
  const base = parseOne(raw, opts); if (!base) return null;
  const withPart = /\bwith\b(.+)$/i.exec(raw)?.[1] || '';
  const tokens = [...new Set((withPart.toLowerCase().match(/@?[a-z][a-z0-9._-]{1,31}/g) || []).map((x) => x.replace(/^@/, '')))].filter((x) => !['and', 'the', 'in', 'equally', 'between', 'all', 'me', 'my', 'group'].includes(x));
  let title = base.title.replace(/\bwith\b.*$/i, ' ').replace(/\b(split|share[d]?|equally|between)\b/gi, ' ').replace(/\s+/g, ' ').trim() || 'Shared expense';
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return { title, amount: base.amount, currency: base.currency, date: base.date, category: base.category, tokens, raw: raw.toLowerCase() };
}

/** "transfer 20000 from boc to cash" -> {amount, currency, from, to} (names, lower-cased) */
export function parseTransfer(raw, opts) {
  const base = parseOne(raw, opts); if (!base) return null;
  const m = /\bfrom\s+(.+?)\s+to\s+(.+?)(?:\s+(?:today|yesterday|on|for)\b.*)?$/i.exec(raw.replace(/\d[\d,]*(?:\.\d+)?\s*[kKmM]?/, ' '));
  if (!m) return null;
  return { amount: base.amount, currency: base.currency, date: base.date, from: m[1].trim().toLowerCase(), to: m[2].trim().toLowerCase() };
}

/** "save 10000 to laptop" -> {amount, date, words} */
export function parseSaving(raw, opts) {
  const base = parseOne(raw, opts); if (!base) return null;
  return { amount: base.amount, currency: base.currency, date: base.date, text: raw.toLowerCase() };
}
export { isDate };

/** "repaid anees 300", "paid anees back", "anees paid me 200 back" -> { amount|null, currency, date, tokens, incoming } */
export function parseRepay(raw, opts) {
  const t = raw.toLowerCase(); const base = parseOne(raw, opts);
  const stop = new Set(['repaid', 'repay', 'paid', 'back', 'returned', 'gave', 'settled', 'the', 'and', 'loan', 'money', 'today', 'yesterday', 'for', 'from', 'with', 'full', 'some', 'rest']);
  const tokens = [...new Set((t.match(/@?[a-z][a-z0-9._-]{2,31}/g) || []).map((x) => x.replace(/^@/, '')).filter((x) => !stop.has(x) && !/^(lkr|usd|aed|eur|gbp|inr|rs)$/.test(x)))];
  return { amount: base ? base.amount : null, currency: base ? base.currency : null, date: base ? base.date : opts.today, tokens, incoming: /\b\w+ (paid|returned|repaid) me\b/.test(t) };
}

/** "add salary account 152,927.79 and saving account 10000" -> [{name,type,currency,balance}] */
export function parseAccounts(raw, opts) {
  const segs = raw.split(/\s*(?:\band\b|;|&|,\s)\s*/i).map((x) => x.trim()).filter(Boolean); const out = [];
  const drop = /\b(add|create|open|new|make|set\s?up|my|the|a|an|me|please|bank|balance|balances|is|are|has|have|now|with|of|opening|currently|as|at|in|total|owe|owing|outstanding|limit|due|used|ending|ends|last|digits|four|rs|lkr|usd|aed|eur|gbp|inr)\b/gi;
  let ctxCur = null;
  for (let seg of segs) {
    const l4 = /\b(?:ending(?:\s+with|\s+in)?|ends(?:\s+with)?|last\s*(?:4|four)(?:\s*digits)?(?:\s*(?:are|is|:))?)\s*[x*.]*(\d{4})\b/i.exec(seg); const last4 = l4 ? l4[1] : null; if (l4) seg = seg.replace(l4[0], ' ');
    const base = parseOne(seg, opts); if (!base && !last4) continue;
    let name = seg.replace(/[\d,]*\d(?:\.\d+)?\s*(?:[kKmM](?![a-zA-Z]))?/g, ' ').replace(drop, ' ').replace(/[^a-zA-Z' -]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/\baccount\b/i.test(name) && /\baccount/i.test(seg)) name += ' Account';
    name = name.split(' ').filter(Boolean).map((w) => (w === w.toUpperCase() && w.length > 1 ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ') || 'Bank Account';
    const low = name.toLowerCase(); const type = /\bcash\b/.test(low) ? 'cash' : /\b(card|credit)\b/.test(low) ? 'card' : /\bwallet\b/.test(low) ? 'wallet' : /\bsaving/.test(low) ? 'savings' : 'bank';
    if (!base) { out.push({ name, type, currency: opts.defaultCurrency, balance: null, last4 }); continue; }   // "add Salary Account ending 2106": only attach the digits
    ctxCur = ctxCur || (/\b(lkr|usd|aed|eur|gbp|inr)\b/i.test(seg) ? base.currency : null);
    // a credit card's number is what you OWE (stored as a negative balance); a stated limit is not a balance
    const isLimit = type === 'card' && /\blimit\b/i.test(seg);
    const balance = type === 'card' ? (isLimit ? null : -Math.abs(base.amount)) : base.amount;
    out.push({ name, type, currency: base.currency, explicitCur: /\b(lkr|usd|aed|eur|gbp|inr|rs)\b/i.test(seg), balance, ...(isLimit ? { limit: base.amount } : {}), ...(last4 ? { last4 } : {}) });
  }
  for (const a of out) if (!a.explicitCur && ctxCur) a.currency = ctxCur;
  return out.map(({ explicitCur, ...a }) => a);
}
