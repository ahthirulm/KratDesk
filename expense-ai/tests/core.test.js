import test from 'node:test';
import assert from 'node:assert/strict';
import { parseText } from '../shared/parse.js';
import { computeSplits, groupBalances, simplifyDebts, addMonths, nextOccurrence } from '../shared/money.js';

const o = { today: '2026-12-07', defaultCurrency: 'LKR' }; // a Monday

test('user example: bought shoe for 25000LKR today', () => {
  const [e] = parseText('bought shoe for 25000LKR today', o);
  assert.equal(e.title, 'Shoe'); assert.equal(e.amount, 25000); assert.equal(e.currency, 'LKR');
  assert.equal(e.date, '2026-12-07'); assert.equal(e.category, 'Shopping'); assert.equal(e.kind, 'expense');
});
test('symbols, suffixes, commas, relative dates', () => {
  let [e] = parseText('$20 uber yesterday', o);
  assert.deepEqual([e.amount, e.currency, e.date, e.category], [20, 'USD', '2026-12-06', 'Transport']);
  [e] = parseText('lunch 1,250.50 rs', o); assert.deepEqual([e.amount, e.currency, e.category], [1250.5, 'LKR', 'Food & Dining']);
  [e] = parseText('rent 45k 3 days ago', o); assert.deepEqual([e.amount, e.date, e.category], [45000, '2026-12-04', 'Rent & Housing']);
  [e] = parseText('paid electricity bill 3200 last friday', o); assert.deepEqual([e.date, e.category], ['2026-12-04', 'Bills & Utilities']);
  [e] = parseText('coffee €4.5 on 3 dec', o); assert.deepEqual([e.amount, e.currency, e.date], [4.5, 'EUR', '2026-12-03']);
  [e] = parseText('dinner 2500 2026-11-30', o); assert.equal(e.date, '2026-11-30'); assert.equal(e.amount, 2500);
});
test('income detection', () => {
  const [e] = parseText('received salary 150000 LKR today', o);
  assert.deepEqual([e.kind, e.category, e.amount], ['income', 'Salary', 150000]);
});
test('multiple entries in one sentence', () => {
  const r = parseText('lunch 1200 and bus 80; tea 150 yesterday', o);
  assert.equal(r.length, 3); assert.deepEqual(r.map((x) => x.amount), [1200, 80, 150]);
});
test('garbage returns nothing', () => assert.deepEqual(parseText('hello there', o), []));
test('date number is not mistaken for the amount', () => {
  const [e] = parseText('taxi 12/11 800', o); assert.equal(e.amount, 800); assert.equal(e.date, '2026-11-12');
});

test('equal split distributes remainder exactly', () => {
  const s = computeSplits(10000, 'equal', [{ user_id: 'a' }, { user_id: 'b' }, { user_id: 'c' }]);
  assert.equal(s.reduce((x, y) => x + y.amount, 0), 10000);
  assert.deepEqual(s.map((x) => x.amount).sort(), [3333, 3333, 3334]);
});
test('percent / shares / exact', () => {
  assert.deepEqual(computeSplits(10000, 'percent', [{ user_id: 'a', value: 70 }, { user_id: 'b', value: 30 }]).map((x) => x.amount), [7000, 3000]);
  assert.deepEqual(computeSplits(9000, 'shares', [{ user_id: 'a', value: 2 }, { user_id: 'b', value: 1 }]).map((x) => x.amount), [6000, 3000]);
  assert.throws(() => computeSplits(10000, 'exact', [{ user_id: 'a', value: 50 }, { user_id: 'b', value: 40 }]));
  assert.throws(() => computeSplits(10000, 'percent', [{ user_id: 'a', value: 50 }, { user_id: 'b', value: 40 }]));
  assert.throws(() => computeSplits(10000, 'equal', [{ user_id: 'a' }, { user_id: 'a' }]));
});
test('balances and simplified settle-up', () => {
  // A pays 300 for A,B,C. B pays 150 for B,C.
  const ex = [{ paid_by: 'A', amount: 30000 }, { paid_by: 'B', amount: 15000 }];
  const sp = [{ user_id: 'A', amount: 10000 }, { user_id: 'B', amount: 10000 }, { user_id: 'C', amount: 10000 },
    { user_id: 'B', amount: 7500 }, { user_id: 'C', amount: 7500 }];
  const bal = groupBalances(ex, sp, []);
  assert.equal([...bal.values()].reduce((a, b) => a + b, 0), 0);
  const t = simplifyDebts(bal);
  const after = groupBalances(ex, sp, t.map((x) => ({ from_user: x.from, to_user: x.to, amount: x.amount })));
  assert.ok([...after.values()].every((v) => v === 0));
  assert.ok(t.length <= 2);
});
test('month arithmetic clamps', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28'); assert.equal(nextOccurrence('2026-12-31', 'monthly'), '2027-01-31');
});
