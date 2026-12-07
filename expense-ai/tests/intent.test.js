import test from 'node:test';
import assert from 'node:assert/strict';
import { detectIntent, parseBill, parseLoan, parseSplit, parseTransfer } from '../shared/intent.js';
const o = { today: '2026-12-07', defaultCurrency: 'LKR' }; // Monday

test('intent routing', () => {
  const c = { 'how much did I spend on food last month?': 'question', 'bought shoe for 25000LKR today': 'expense', 'lunch 1200': 'expense',
    'school fee 45000 every term remind me 5 days before': 'bill', 'car loan emi 38000 for 24 months': 'bill', 'netflix $15 monthly': 'bill',
    'lent kamal 5000': 'loan', 'borrowed 2000 from amma': 'loan', 'split dinner 6000 with amma and bob': 'group',
    'transfer 20000 from boc to cash': 'transfer', 'save 10000 to laptop': 'goal?', 'salary 150000': 'expense' };
  for (const [t, i] of Object.entries(c)) assert.equal(detectIntent(t), i, t);
});
test('bill: school fee per term with reminder', () => {
  const b = parseBill('school fee 45000 every term remind me 5 days before', o);
  assert.deepEqual([b.title, b.amount, b.frequency, b.remind_days, b.category], ['School fee', 45000, 'quarterly', 5, 'Education']);
});
test('bill: loan instalments with count and due day', () => {
  const b = parseBill('car loan emi 38000 monthly for 24 months on the 15th', o);
  assert.deepEqual([b.amount, b.frequency, b.total_installments, b.next_due, b.category], [38000, 'monthly', 24, '2026-12-15', 'Bills & Utilities']);
});
test('bill: title is not mangled by amount suffix', () => assert.equal(parseBill('car loan emi 38000 monthly for 24 months', o).title, 'Car loan emi'));
test('bill: one-off with date', () => {
  const b = parseBill('insurance premium 12000 due 2026-12-20', o);
  assert.deepEqual([b.frequency, b.next_due, b.total_installments], ['once', '2026-12-20', null]);
});
test('loan / split / transfer extraction', () => {
  assert.deepEqual([parseLoan('lent kamal 5000 yesterday', o).direction, parseLoan('lent kamal 5000', o).who, parseLoan('lent kamal 5000', o).amount], ['lent', 'kamal', 5000]);
  const l = parseLoan('borrowed 2000 from amma', o); assert.deepEqual([l.direction, l.who], ['borrowed', 'amma']);
  const s = parseSplit('split dinner 6000 with amma and bob', o); assert.deepEqual([s.title, s.amount, s.tokens], ['Dinner', 6000, ['amma', 'bob']]);
  const t = parseTransfer('transfer 20000 from boc savings to cash', o); assert.deepEqual([t.amount, t.from, t.to], [20000, 'boc savings', 'cash']);
});

import { parseRepay } from '../shared/intent.js';
test('repay intent', () => {
  const o = { today: '2026-12-09', defaultCurrency: 'LKR' };
  assert.equal(detectIntent('paid anees back 300 AED'), 'repay'); assert.equal(detectIntent('anees paid me 200'), 'repay'); assert.equal(detectIntent('borrowed 500 from anees'), 'loan');
  const r = parseRepay('paid anees back 300 AED', o); assert.deepEqual([r.amount, r.currency, r.tokens, r.incoming], [300, 'AED', ['anees'], false]);
  assert.equal(parseRepay('anees paid me 200', o).incoming, true);
});

import { parseDue } from '../shared/intent.js';
test('loan due dates are forward-looking and do not become the loan date', () => {
  const o = { today: '2026-12-09', defaultCurrency: 'LKR' };
  const l = parseLoan('borrowed 150000lkr from azab and need to pay next month', o);
  assert.deepEqual([l.amount, l.currency, l.date, l.due_date, l.who], [150000, 'LKR', '2026-12-09', '2027-01-09', 'azab']);
  assert.equal(parseLoan('borrowed 500 from nimal, pay tomorrow', o).due_date, '2026-12-10');
  assert.equal(parseLoan('lent 500 to nimal, he will pay by the 15th', o).due_date, '2026-12-15');
  assert.equal(parseDue('pay by 20 jan', o.today).date, '2027-01-20');
  assert.equal(parseDue('in 2 weeks', o.today).date, '2026-12-23');
  assert.equal(parseDue('end of the month', o.today).date, '2026-12-31');
  assert.equal(parseLoan('borrowed 940 AED from anees 3 days ago', o).due_date, null);
});

import { parseAccounts } from '../shared/intent.js';
test('account intent', () => {
  const o = { today: '2026-12-09', defaultCurrency: 'LKR' };
  assert.equal(detectIntent('add salary account balance 152,927.79 and saving account 10000'), 'account');
  assert.equal(detectIntent('transfer 20000 from salary account to cash'), 'transfer');
  const a = parseAccounts('add salary account balance 152,927.79 and saving account 10000', o);
  assert.deepEqual(a.map((x) => [x.name, x.type, x.currency, x.balance]), [['Salary Account', 'bank', 'LKR', 152927.79], ['Saving Account', 'savings', 'LKR', 10000]]);
  assert.equal(parseAccounts('create cash account 5000', o)[0].type, 'cash');
});

test('credit cards store what you owe as a negative balance', () => {
  const o = { today: '2026-12-09', defaultCurrency: 'LKR' };
  const a = parseAccounts('Sampath credit card 200000 lkr, HNB credit card 98000lkr', o);
  assert.deepEqual(a.map((x) => [x.name, x.type, x.balance]), [['Sampath Credit Card', 'card', -200000], ['HNB Credit Card', 'card', -98000]]);
  assert.equal(parseAccounts('HNB credit card limit 98000', o)[0].balance, null);
});

test('credit card limits', () => {
  const o = { today: '2026-12-09', defaultCurrency: 'LKR' };
  const a = parseAccounts('add Sampath credit card limit 200000 lkr, HNB credit card limit 98000lkr', o);
  assert.deepEqual(a.map((x) => [x.name, x.balance, x.limit]), [['Sampath Credit Card', null, 200000], ['HNB Credit Card', null, 98000]]);
});
