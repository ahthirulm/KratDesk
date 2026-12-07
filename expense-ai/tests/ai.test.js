import test from 'node:test';
import assert from 'node:assert/strict';
import { categorize, parseSmart } from '../server/ai.js';

const cats = ['Food & Dining', 'Shopping', 'Subscriptions', 'Transport', 'Other', 'Salary', 'Other Income'].map((name) => ({ name }));
// minimal D1 stand-in: history lookup + quota counter + recent examples
const db = (history = {}) => ({ prepare: (sql) => ({ bind: (...a) => ({
  first: async () => (/lower\(title\)=lower/i.test(sql) ? (history[String(a[1]).toLowerCase()] ? { category: history[String(a[1]).toLowerCase()] } : null) : /ai_usage/i.test(sql) ? { count: 1 } : null),
  all: async () => ({ results: [] }) }) }) });
const user = { id: 'u1', base_currency: 'LKR' };
const entry = (title, extra = {}) => ({ title, amount: 100, currency: 'LKR', date: '2026-12-07', kind: 'expense', category: 'Other', ...extra });

test("your own past choice beats the model", async () => {
  let called = false; const env = { DB: db({ cinnamon: 'Food & Dining' }), AI: { run: async () => { called = true; return {}; } } };
  const [e] = await categorize(env, user, [entry('Cinnamon')], cats, 'cinnamon 100');
  assert.equal(e.category, 'Food & Dining'); assert.equal(e.category_source, 'history'); assert.equal(called, false);
});
test('model picks from the allowed list and cleans the title', async () => {
  const env = { DB: db(), AI: { run: async () => ({ response: { items: [{ i: 0, category: 'Subscriptions', title: 'Netflix' }] } }) } };
  const [e] = await categorize(env, user, [entry('Netflix premium plan')], cats, 'x');
  assert.equal(e.category, 'Subscriptions'); assert.equal(e.title, 'Netflix'); assert.equal(e.category_source, 'ai');
});
test('invented category is rejected, falls back to rules', async () => {
  const env = { DB: db(), AI: { run: async () => ({ response: { items: [{ i: 0, category: 'Gadgets!!', title: 'Shoe' }] } }) } };
  const [e] = await categorize(env, user, [entry('Shoe', { category: 'Shopping' })], cats, 'x');
  assert.equal(e.category, 'Shopping'); assert.equal(e.category_source, 'rules');
});
test('AI outage never blocks recording', async () => {
  const env = { DB: db(), AI: { run: async () => { throw new Error('503'); } } };
  const [e] = await categorize(env, user, [entry('Lunch', { category: 'Food & Dining' })], cats, 'x');
  assert.equal(e.category, 'Food & Dining');
});
test('numbers come from the parser, not the model', async () => {
  const env = { DB: db(), AI: { run: async () => ({ response: { items: [{ i: 0, category: 'Shopping', title: 'Shoe' }] } }) } };
  const r = await parseSmart(env, user, 'bought shoe for 25000LKR today', '2026-12-07', cats);
  assert.equal(r.entries[0].amount, 25000); assert.equal(r.entries[0].date, '2026-12-07'); assert.equal(r.via, 'rules');
});
test('AI-only parse rejects amounts that are not in the text', async () => {
  const env = { DB: db(), AI: { run: async () => ({ response: { entries: [{ title: 'Thing', amount: 999999, currency: 'LKR', date: '2026-12-07', category: 'Other', kind: 'expense' }] } }) } };
  const r = await parseSmart(env, user, 'paid the plumber five hundred', '2026-12-07', cats);
  assert.equal(r.entries.length, 0);
});
