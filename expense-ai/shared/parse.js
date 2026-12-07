// Deterministic natural-language expense parser (works with no AI at all, and
// is used to validate AI output). "bought shoe for 25000LKR today" ->
// { title:'Shoe', amount:25000, currency:'LKR', date:today, category:'Shopping' }
import { CURRENCIES, isCurrency } from './currencies.js';
import { addDays, isDate } from './money.js';

export const DEFAULT_CATEGORIES = [
  ['Food & Dining', '🍽️', '#f97316'], ['Groceries', '🛒', '#22c55e'], ['Transport', '🚌', '#3b82f6'],
  ['Shopping', '🛍️', '#ec4899'], ['Bills & Utilities', '💡', '#eab308'], ['Rent & Housing', '🏠', '#8b5cf6'],
  ['Health', '💊', '#ef4444'], ['Education', '🎓', '#06b6d4'], ['Entertainment', '🎬', '#a855f7'],
  ['Travel', '✈️', '#14b8a6'], ['Family & Kids', '👨‍👩‍👧', '#f43f5e'], ['Gifts & Charity', '🎁', '#d946ef'],
  ['Subscriptions', '🔁', '#6366f1'], ['Personal Care', '💈', '#fb7185'], ['Fuel', '⛽', '#64748b'],
  ['Salary', '💰', '#16a34a'], ['Other Income', '📈', '#10b981'], ['Other', '🏷️', '#94a3b8'],
];

const KEYWORDS = {
  'Food & Dining': 'lunch dinner breakfast meal restaurant cafe coffee tea snack pizza burger rice kottu biryani juice takeaway food eat ate drink bakery ice cream dessert',
  Groceries: 'grocery groceries supermarket vegetables fruits milk eggs bread market keells cargills arpico',
  Transport: 'bus train taxi uber pickme grab tuk ride metro parking toll flight ticket commute cab',
  Fuel: 'petrol diesel fuel gas station',
  Shopping: 'shoe shoes shirt clothes dress bag watch phone laptop shopping bought mall jeans trousers sandals gadget furniture electronics',
  'Bills & Utilities': 'electricity water bill internet wifi mobile recharge phone-bill dialog mobitel airtel utility gas-bill broadband',
  'Rent & Housing': 'rent mortgage maintenance repair plumber housing deposit',
  Health: 'doctor medicine pharmacy chemist chemists hospital clinic dental dentist medical lab test gym health insurance',
  Education: 'school tuition fees course class book books exam university college stationery',
  Entertainment: 'movie cinema game concert party show bar pub fun',
  Travel: 'hotel trip vacation holiday airbnb booking visa tour resort',
  'Family & Kids': 'kids baby child toys diaper family daycare',
  'Gifts & Charity': 'gift donation charity zakat tithe present wedding birthday',
  Subscriptions: 'subscription spotify youtube prime membership icloud chatgpt claude saas',
  'Personal Care': 'haircut salon barber spa cosmetics skincare perfume',
  Salary: 'salary wage paycheck payroll',
  'Other Income': 'income earned received refund bonus dividend interest cashback freelance sold',
};
const KW = Object.entries(KEYWORDS).map(([cat, w]) => [cat, new Set(w.split(/\s+/))]);

export function guessCategory(text, kind = 'expense') {
  const words = text.toLowerCase().replace(/[^a-z\- ]/g, ' ').split(/\s+/).filter(Boolean);
  for (const [cat, set] of KW) {
    if ((kind === 'income') !== (cat === 'Salary' || cat === 'Other Income')) continue;
    if (words.some((w) => set.has(w) || set.has(w.replace(/s$/, '')))) return cat;
  }
  return kind === 'income' ? 'Other Income' : 'Other';
}

const SYMBOLS = [
  ['rs.', 'LKR'], ['rs', 'LKR'], ['රු', 'LKR'], ['lkr', 'LKR'], ['₹', 'INR'], ['inr', 'INR'], ['€', 'EUR'], ['£', 'GBP'],
  ['us$', 'USD'], ['$', 'USD'], ['¥', 'JPY'], ['₩', 'KRW'], ['₺', 'TRY'], ['₱', 'PHP'], ['฿', 'THB'], ['₫', 'VND'],
  ['₦', 'NGN'], ['₪', 'ILS'], ['₽', 'RUB'], ['৳', 'BDT'], ['rm', 'MYR'], ['dirhams', 'AED'], ['dirham', 'AED'],
  ['rupees', 'LKR'], ['rupee', 'LKR'], ['dollars', 'USD'], ['dollar', 'USD'], ['bucks', 'USD'], ['euros', 'EUR'], ['euro', 'EUR'],
  ['pounds', 'GBP'], ['yen', 'JPY'], ['riyals', 'SAR'], ['baht', 'THB'],
];
const WORD_CUR = new Set(['rupees', 'rupee', 'rs', 'rs.']);

const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([kKmM](?![a-zA-Z]))?`;
const CODES = Object.keys(CURRENCIES).join('|');
const SYM_ALT = SYMBOLS.map(([s]) => s.replace(/[.$]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|');
// currency before OR after the number
const RE_BEFORE = new RegExp(String.raw`(?<![A-Za-z])(${CODES}|${SYM_ALT})\s*${NUM}`, 'i');
const RE_AFTER = new RegExp(String.raw`${NUM}\s*(${CODES}|${SYM_ALT})(?![A-Za-z])`, 'i');
const RE_PLAIN = new RegExp(String.raw`(?<![\w.])${NUM}(?![\w])`);

function symToCode(tok) {
  const t = tok.toLowerCase();
  const up = tok.toUpperCase();
  if (isCurrency(up)) return up;
  const hit = SYMBOLS.find(([s]) => s === t);
  return hit ? hit[1] : null;
}
function num(raw, suffix) {
  let v = parseFloat(raw.replace(/,/g, ''));
  if (suffix) v *= suffix.toLowerCase() === 'k' ? 1e3 : 1e6;
  return v;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
const pad = (n) => String(n).padStart(2, '0');

/** Find a date phrase. Returns {date, span:[start,end]} or null. */
export function findDate(text, today) {
  const t = text;
  let m;
  if ((m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t)) && isDate(m[0])) return { date: m[0], span: [m.index, m.index + m[0].length] };
  if ((m = /\bday before yesterday\b/i.exec(t))) return { date: addDays(today, -2), span: [m.index, m.index + m[0].length] };
  if ((m = /\byesterday\b/i.exec(t))) return { date: addDays(today, -1), span: [m.index, m.index + m[0].length] };
  if ((m = /\b(today|tonight|this morning|this evening|just now)\b/i.exec(t))) return { date: today, span: [m.index, m.index + m[0].length] };
  if ((m = /\btomorrow\b/i.exec(t))) return { date: addDays(today, 1), span: [m.index, m.index + m[0].length] };
  if ((m = /\b(\d{1,3})\s*days?\s*ago\b/i.exec(t))) return { date: addDays(today, -Number(m[1])), span: [m.index, m.index + m[0].length] };
  if ((m = /\blast week\b/i.exec(t))) return { date: addDays(today, -7), span: [m.index, m.index + m[0].length] };
  if ((m = /\b(?:last|on|this)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(t))) {
    const want = DAYS.indexOf(m[1].toLowerCase());
    let diff = (dow(today) - want + 7) % 7;
    if (diff === 0 && /last/i.test(m[0])) diff = 7;
    return { date: addDays(today, -diff), span: [m.index, m.index + m[0].length] };
  }
  const mon = MONTHS.map((x) => x).join('|');
  const yr = Number(today.slice(0, 4));
  const build = (d, mi, y) => {
    let yy = y ?? yr;
    let s = `${yy}-${pad(mi + 1)}-${pad(d)}`;
    if (!isDate(s)) return null;
    if (y == null && s > today) { yy -= 1; s = `${yy}-${pad(mi + 1)}-${pad(d)}`; } // "12 dec" said in Jan = last Dec
    return isDate(s) ? s : null;
  };
  if ((m = new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${mon})[a-z]*\.?(?:,?\s+(\d{4}))?\b`, 'i').exec(t))) {
    const s = build(+m[1], MONTHS.indexOf(m[2].toLowerCase()), m[3] ? +m[3] : null);
    if (s) return { date: s, span: [m.index, m.index + m[0].length] };
  }
  if ((m = new RegExp(String.raw`\b(${mon})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b`, 'i').exec(t))) {
    const s = build(+m[2], MONTHS.indexOf(m[1].toLowerCase()), m[3] ? +m[3] : null);
    if (s) return { date: s, span: [m.index, m.index + m[0].length] };
  }
  if ((m = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/.exec(t)) && !/\d\.\d{3,}/.test(m[0])) { // dd/mm[/yyyy]
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
    const s = build(+m[1], +m[2] - 1, y);
    if (s && /\//.test(m[0])) return { date: s, span: [m.index, m.index + m[0].length] };
  }
  return null;
}

const INCOME_RE = /\b(salary|received|receive|earned|earn|income|refund(?:ed)?|got paid|paid me|bonus|dividend|cashback|sold|credited|deposit(?:ed)?)\b/i;
const FILLER = /^(?:i\s+)?(?:just\s+|also\s+)?(?:bought|buy|purchased|purchase|paid|pay|spent|spend|got|get|ordered|order|had|took|gave|give|received|earned)\b\s*(?:for|on|a|an|the|my|some)?\s*/i;

function cleanTitle(s) {
  let t = s.replace(/\s+/g, ' ').trim();
  t = t.replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, '');
  for (let i = 0; i < 3; i++) t = t.replace(FILLER, '').replace(/^(?:for|on|at|to|from|of|with|using|via|by|cost|costs|costing|was|is|=|@)\s+/i, '').replace(/\s+(?:for|on|at|of|cost|costs|was|is|=|@|rs|only|just)$/i, '').trim();
  t = t.replace(/^(a|an|the|my|some)\s+/i, '');
  if (!t) return '';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Split "lunch 1200 and bus 80; tea 150" into segments that each contain a number. */
export function splitSegments(text) {
  const parts = text.split(/[;\n]+|,\s+(?=[^\d])|\s+(?:and|&|\+)\s+(?=[^\d]*\d)/i).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (/\d/.test(p) || !out.length) out.push(p); else out[out.length - 1] += ', ' + p;
  }
  return out;
}

export function parseOne(text, { today, defaultCurrency = 'USD' }) {
  const original = text.trim();
  let work = original;
  let amount = null, currency = null, span = null, m;

  if ((m = RE_AFTER.exec(work))) { amount = num(m[1], m[2]); currency = symToCode(m[3]); span = [m.index, m.index + m[0].length]; }
  if (amount == null && (m = RE_BEFORE.exec(work))) { amount = num(m[2], m[3]); currency = symToCode(m[1]); span = [m.index, m.index + m[0].length]; }
  // choose the earlier match if both exist? prefer whichever has a currency and appears first
  if (amount != null) {
    const b = RE_BEFORE.exec(work), a = RE_AFTER.exec(work);
    if (a && b && b.index < a.index) { amount = num(b[2], b[3]); currency = symToCode(b[1]); span = [b.index, b.index + b[0].length]; }
  }
  const dt = findDate(work, today);
  if (amount == null) {
    // plain number that is not part of the date phrase
    const re = new RegExp(RE_PLAIN.source, 'g');
    while ((m = re.exec(work))) {
      const s = m.index, e = s + m[0].length;
      if (dt && s >= dt.span[0] && e <= dt.span[1]) continue;
      amount = num(m[1], m[2]); span = [s, e]; break;
    }
  }
  if (amount == null || !(amount > 0) || !Number.isFinite(amount)) return null;
  if (!currency || (WORD_CUR.has(currency.toLowerCase()) && !isCurrency(currency))) currency = null;
  if (!currency) currency = defaultCurrency;
  // "rs"/"rupees" mean the user's own rupee-type currency if they have one
  if (span && /\b(rs\.?|rupees?)\b/i.test(work.slice(span[0], span[1]) + ' ' + work) && ['INR', 'PKR', 'NPR', 'LKR'].includes(defaultCurrency) && currency === 'LKR') currency = defaultCurrency;

  // remove spans (descending) to leave the title
  const cuts = [span, dt?.span].filter(Boolean).sort((a, b) => b[0] - a[0]);
  let rest = work;
  for (const [s, e] of cuts) rest = rest.slice(0, s) + ' ' + rest.slice(e);
  const kind = INCOME_RE.test(original) ? 'income' : 'expense';
  const title = cleanTitle(rest.replace(/\b(today|yesterday|tonight)\b/gi, ''));
  const category = guessCategory(rest || original, kind);
  return {
    title: title || (kind === 'income' ? 'Income' : category === 'Other' ? 'Expense' : category),
    amount: Math.round(amount * 100) / 100,
    currency, date: dt?.date || today, category, kind,
    confidence: (dt ? 0.1 : 0) + (title ? 0.3 : 0) + 0.5,
  };
}

export function parseText(text, opts) {
  const clean = String(text || '').slice(0, 1000);
  const segs = splitSegments(clean);
  const out = [];
  for (const s of segs) { const e = parseOne(s, opts); if (e) out.push(e); }
  // A shared trailing date/currency ("lunch 500, bus 80 yesterday") applies to the whole sentence
  return out;
}
