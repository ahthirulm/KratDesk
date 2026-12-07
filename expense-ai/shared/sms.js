// Bank / card SMS & e-mail alert parser. Deterministic and pure: numbers always come from the message text.
import { parseDate } from '../public/js/csv.js';
import { addDays } from './money.js';

const CUR = { LKR: 'LKR', RS: 'LKR', 'RS.': 'LKR', USD: 'USD', $: 'USD', AED: 'AED', EUR: 'EUR', '€': 'EUR', GBP: 'GBP', '£': 'GBP', INR: 'INR', SGD: 'SGD', AUD: 'AUD' };
const NOT_AMOUNT = /(bal(?:ance)?|avl|avail(?:able)?|limit|outstanding|total due|min(?:imum)?|credit limit)\W{0,8}$/i;
const VERB = /\b(debited|credited|purchase[d]?|spent|used|withdraw(?:al|n)?|transaction|txn|payment|paid|received|deposit(?:ed)?|transferred|charged|refund(?:ed)?|reversal|atm|pos|auth(?:ori[sz]ed|ori[sz]ation)?|pmt)\b/i;
const LAST4 = [/(?:ending|ends|ends with|ending with|no\.?|number|a\/c|acct|account|card)\s*(?:no\.?|number)?\s*[:#-]?\s*[x*•.\-\s]*(\d{4})\b/i, /[x*•]{2,}[\s-]*(\d{4})\b/i, /\.{2,}(\d{4})\b/];

export function findLast4(t) { for (const re of LAST4) { const m = re.exec(t); if (m) return m[1]; } return null; }

export function looksLikeSms(text) {
  const t = String(text);
  if (t.length < 25 || !VERB.test(t)) return false;
  const hasAmt = /(?:LKR|RS\.?|USD|AED|EUR|GBP|INR|\$)\s?\d|\d\s?(?:LKR|USD|AED|EUR|GBP)\b/i.test(t);
  if (!hasAmt) return false;
  return !!findLast4(t) || /\b(avl\.?\s*bal|available\s*(?:bal|limit|balance)|bal\s*:)/i.test(t);
}

function amountOf(t) {
  const re = /(LKR|RS\.?|USD|AED|EUR|GBP|INR|SGD|AUD|\$|€|£)\s?([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s?(LKR|USD|AED|EUR|GBP|INR)\b/gi; let m;
  while ((m = re.exec(t))) {
    if (NOT_AMOUNT.test(t.slice(Math.max(0, m.index - 24), m.index))) continue;
    const num = parseFloat((m[2] || m[3]).replace(/,/g, '')); if (!(num > 0)) continue;
    return { amount: Math.round(num * 100) / 100, currency: CUR[(m[1] || m[4]).toUpperCase()] || 'LKR' };
  }
  return null;
}
const tidy = (s) => { s = s.replace(/[*#]+/g, ' ').replace(/\s+/g, ' ').replace(/\b(LK|LKA|SRI LANKA|COLOMBO \d+)\b\s*$/i, '').replace(/[\s.,:;-]+$/, '').trim(); if (s === s.toUpperCase() && /[A-Z]/.test(s)) s = s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()); return s.slice(0, 60); };
function merchantOf(t, kind) {
  const stop = String.raw`(?=\s+(?:on|using|with|via|ref|card|from|at|dated|towards|avl|avail(?:able)?|bal(?:ance)?|enq|enquiries|call|limit|\d{1,2}[- ][A-Za-z]{3}\b|\d{1,2}[-/.]\d{1,2}|\d{1,2}:\d{2})\b|[.,;(]|\s*$)`;
  const pats = kind === 'income' ? [/\bfrom\s+([A-Za-z0-9&' ._-]{2,40}?)/i, /\((\s*[A-Za-z][A-Za-z0-9 _-]{2,30})\)/, /\bref(?:erence)?\s*[:.]?\s*([A-Za-z][A-Za-z0-9 _-]{2,30}?)/i]
    : [/\bat\s+([A-Za-z0-9][A-Za-z0-9&'*@ ._-]{1,48}?)/i, /\b(?:to|towards)\s+([A-Za-z0-9][A-Za-z0-9&'*@ ._-]{1,40}?)/i, /@\s*([A-Za-z0-9][A-Za-z0-9&'*@ ._-]{1,40}?)/, /\bmerchant\s*[:\-]\s*([A-Za-z0-9&'*@ ._-]{2,40}?)/i, /\bref(?:erence)?\s*[:.]?\s*([A-Za-z][A-Za-z0-9 _-]{2,30}?)/i];
  for (const p of pats) { const m = new RegExp(p.source + stop, 'i').exec(t); if (m && m[1] && !/^(a\/c|ac|your|the|card|account|lkr|usd)\b/i.test(m[1].trim())) { const x = tidy(m[1]); if (x.length >= 2) return x; } }
  return kind === 'income' ? 'Deposit' : /\batm\b/i.test(t) ? 'ATM withdrawal' : 'Card transaction';
}
function dateOf(t, today) {
  let m = /(\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[- ][A-Za-z]{3}[a-z]*[- ,]*\d{2,4})/.exec(t);
  let d = m && parseDate(m[1], true);
  if (!d && (m = /\b(\d{1,2})[- ](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.exec(t))) {   // "07-DEC" (no year): latest such day not in the future
    d = parseDate(`${m[1]}-${m[2]}-${today.slice(0, 4)}`, true); if (d && d > addDays(today, 1)) d = parseDate(`${m[1]}-${m[2]}-${+today.slice(0, 4) - 1}`, true);
  }
  return d && d <= addDays(today, 1) && d >= '2000-01-01' ? d : today;
}
export function splitMessages(text) {
  const parts = String(text).split(/\n\s*\n+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1) return parts;
  const lines = String(text).split(/\n/).map((x) => x.trim()).filter(Boolean);
  return lines.length > 1 && lines.every((l) => looksLikeSms(l)) ? lines : [String(text).trim()];
}
/** -> [{amount,currency,kind,merchant,date,last4,refund,payment}] */
export function parseSms(text, { today }) {
  const out = [];
  for (const raw of splitMessages(text).slice(0, 15)) {
    const a = amountOf(raw); if (!a) continue;
    const debit = /\b(debited|purchase[d]?|spent|used|withdraw(?:al|n)?|charged|paid)\b/i.test(raw), credit = /\b(credited|received|deposit(?:ed)?|refund(?:ed)?|reversal)\b/i.test(raw);
    const kind = credit && !debit ? 'income' : 'expense';
    out.push({ ...a, kind, merchant: merchantOf(raw, kind), date: dateOf(raw, today), last4: findLast4(raw), refund: /\b(refund(?:ed)?|reversal)\b/i.test(raw), payment: kind === 'income' && /\bpayment\b/i.test(raw) && !/refund/i.test(raw), raw: raw.slice(0, 500) });
  }
  return out;
}
