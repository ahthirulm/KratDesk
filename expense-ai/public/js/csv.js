// Bank-statement CSV helpers (pure, shared by browser + tests).
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); if (row.some((x) => x.trim())) rows.push(row); row = []; f = ''; }
    else f += c;
  }
  row.push(f); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
const HEAD = { date: /date|time|posted|value/i, title: /desc|detail|narrat|memo|payee|merchant|particular|reference|name/i, amount: /^amount|amt|value$/i, debit: /debit|withdraw|paid out|money out|dr\b/i, credit: /credit|deposit|paid in|money in|cr\b/i };
export function detectColumns(header) {
  const idx = (re, skip = []) => header.findIndex((h, i) => !skip.includes(i) && re.test(String(h).trim()));
  const date = idx(HEAD.date), debit = idx(HEAD.debit), credit = idx(HEAD.credit);
  const amount = idx(HEAD.amount, [date]);
  const title = idx(HEAD.title, [date, amount, debit, credit]);
  return { date, title, amount: debit >= 0 && credit >= 0 ? -1 : amount, debit, credit };
}
export function parseAmount(s) {
  if (s == null) return NaN; let t = String(s).trim(); if (!t) return NaN;
  let neg = /^\(.*\)$/.test(t) || /^-/.test(t) || /-$/.test(t) || /\bDR\b/i.test(t);
  t = t.replace(/[^\d.,]/g, '');
  if (/,\d{1,2}$/.test(t) && t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, '');
  const n = parseFloat(t); return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}
export function parseDate(s, dayFirst = true) {
  s = String(s || '').trim(); let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) return ok(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) { let [a, b, y] = [+m[1], +m[2], +m[3]]; if (y < 100) y += 2000; return dayFirst || a > 12 ? ok(y, b, a) : ok(y, a, b); }
  if ((m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ ,-]*(\d{2,4})/.exec(s))) { const mo = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[2].toLowerCase()) + 1; let y = +m[3]; if (y < 100) y += 2000; return mo ? ok(y, mo, +m[1]) : null; }
  return null;
}
function ok(y, m, d) { if (m < 1 || m > 12 || d < 1 || d > 31) return null; return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
/** rows -> [{date,title,amount>0,kind}] using a column map; skips unreadable lines and reports how many. */
export function normalizeRows(rows, map, { dayFirst = true, invert = false } = {}) {
  const out = []; let skipped = 0;
  for (const r of rows) {
    const date = parseDate(r[map.date], dayFirst); const title = String(r[map.title] ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
    let a = NaN;
    if (map.amount >= 0) a = parseAmount(r[map.amount]);
    else { const d = parseAmount(r[map.debit]), c = parseAmount(r[map.credit]); a = Number.isFinite(c) && Math.abs(c) > 0 ? Math.abs(c) : Number.isFinite(d) && Math.abs(d) > 0 ? -Math.abs(d) : NaN; }
    if (!date || !title || !Number.isFinite(a) || a === 0) { skipped++; continue; }
    if (invert) a = -a;
    out.push({ date, title, amount: Math.round(Math.abs(a) * 100) / 100, kind: a < 0 ? 'expense' : 'income' });
  }
  return { rows: out, skipped };
}
