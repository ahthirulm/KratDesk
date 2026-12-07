import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSms, looksLikeSms, findLast4 } from '../shared/sms.js';
import { detectIntent, parseAccounts } from '../shared/intent.js';
const T = '2026-12-09';
test('card purchase SMS', () => {
  const [m] = parseSms('Sampath Bank: Your Credit Card ending 1234 was used for LKR 5,250.00 at KEELLS SUPER on 09-12-2026 10:15. Available limit LKR 194,750.00', { today: T });
  assert.deepEqual([m.amount, m.currency, m.kind, m.merchant, m.date, m.last4], [5250, 'LKR', 'expense', 'Keells Super', '2026-12-09', '1234']);
});
test('bank debit / credit SMS', () => {
  const [d] = parseSms('Commercial Bank: Rs. 1,200.00 debited from A/C ...4321 on 09-DEC-26. Avl Bal: Rs. 151,727.79', { today: T });
  assert.deepEqual([d.amount, d.kind, d.last4], [1200, 'expense', '4321']);
  const [c] = parseSms('Your a/c XXXX4321 credited with LKR 150,000.00 on 05-12-2026 (SALARY). Bal: LKR 301,000.00', { today: T });
  assert.deepEqual([c.amount, c.kind, c.merchant, c.date], [150000, 'income', 'Salary', '2026-12-05']);
});
test('foreign currency + several messages', () => {
  const r = parseSms('Card ending 1234 charged USD 15.00 at NETFLIX.COM\n\nHNB: Purchase LKR 2,500.00 at UBER on card XXXX5678', { today: T });
  assert.deepEqual(r.map((x) => [x.amount, x.currency, x.last4]), [[15, 'USD', '1234'], [2500, 'LKR', '5678']]);
});
test('normal sentences are not treated as SMS; intent routing', () => {
  assert.equal(looksLikeSms('bought shoes for 25000 LKR today'), false);
  assert.equal(detectIntent('Card ending 1234 charged USD 15.00 at NETFLIX.COM'), 'sms');
  assert.equal(detectIntent('add Sampath credit card ending 1234 limit 200000'), 'account');
  assert.equal(findLast4('card no. XXXX 9876'), '9876');
  assert.equal(parseAccounts('add Sampath credit card ending 1234 limit 200000', { today: T, defaultCurrency: 'LKR' })[0].last4, '1234');
});

test('real Sampath card alert (no year, "Auth Pmt", Avl Bal ignored)', () => {
  const t = 'Cr Crd no..**3032 Auth Pmt LKR 10,000.00 at UNION CHEMISTS PTE LTD Avl Bal LKR 190,000.00 Enq Call 0112300604\n- Sampath Bank 07-DEC';
  assert.equal(detectIntent(t), 'sms');
  const [m] = parseSms(t, { today: '2026-12-09' });
  assert.deepEqual([m.amount, m.currency, m.kind, m.merchant, m.date, m.last4], [10000, 'LKR', 'expense', 'Union Chemists Pte Ltd', '2026-12-07', '3032']);
});

test('attach digits to an existing account without an amount', () => {
  const o = { today: T, defaultCurrency: 'LKR' };
  const a = parseAccounts('add HNB Salary Account ending 2106', o);
  assert.deepEqual(a.map((x) => [x.name, x.balance, x.last4]), [['HNB Salary Account', null, '2106']]);
  assert.equal(detectIntent('add HNB Salary Account ending 2106'), 'account');
});
