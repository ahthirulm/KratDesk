// AI layer. Design for accuracy:
//  * Numbers, currency and dates ALWAYS come from the deterministic parser (shared/parse.js).
//    The model never invents an amount. If it is the only source (free-form text the parser
//    can't read) its numbers must literally appear in the user's text.
//  * Category = (1) what YOU categorised the same title as before  >  (2) the model, forced to
//    choose from YOUR category list, shown YOUR recent examples  >  (3) keyword fallback.
//  * The model "asks your data" by emitting a filter that the server executes, never SQL or numbers.
import { now } from './util.js';
import { guessCategory, parseText } from '../shared/parse.js';
import { isCurrency } from '../shared/currencies.js';
import { isDate } from '../shared/money.js';

const MODEL = (env) => env.AI_MODEL || '@cf/meta/llama-3.1-8b-instruct';
const DAILY_LIMIT = 300;

export async function useAiQuota(env, userId) {
  const day = new Date().toISOString().slice(0, 10);
  const r = await env.DB.prepare(
    'INSERT INTO ai_usage(user_id,day,count) VALUES(?,?,1) ON CONFLICT(user_id,day) DO UPDATE SET count=count+1 RETURNING count').bind(userId, day).first();
  return r.count <= DAILY_LIMIT;
}
export const aiAvailable = (env) => !!env.AI && typeof env.AI.run === 'function';

async function runJson(env, system, user, schema, maxTokens = 600) {
  const out = await env.AI.run(MODEL(env), {
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    temperature: 0, max_tokens: maxTokens,
    response_format: { type: 'json_schema', json_schema: schema },
  });
  let r = out?.response ?? out;
  if (typeof r === 'string') { const m = /\{[\s\S]*\}/.exec(r); if (!m) throw new Error('no json'); r = JSON.parse(m[0]); }
  return r;
}

/** Most frequent category the user previously used for this exact (case-insensitive) title. */
export async function historyCategory(env, userId, title) {
  const r = await env.DB.prepare(
    'SELECT category,COUNT(*) n FROM expenses WHERE user_id=? AND lower(title)=lower(?) GROUP BY category ORDER BY n DESC LIMIT 1').bind(userId, title).first();
  return r?.category || null;
}
async function recentExamples(env, userId) {
  const { results } = await env.DB.prepare(
    'SELECT title,category FROM expenses WHERE user_id=? GROUP BY lower(title),category ORDER BY MAX(created_at) DESC LIMIT 12').bind(userId).all();
  return results || [];
}

/** Fill in category + cleaner title for parser entries. Returns same array, mutated. */
export async function categorize(env, user, entries, categories, text) {
  const names = categories.map((c) => c.name);
  const need = [];
  for (const e of entries) {
    const hist = await historyCategory(env, user.id, e.title);
    if (hist && names.includes(hist)) { e.category = hist; e.category_source = 'history'; continue; }
    need.push(e);
  }
  const type = (e) => (e.kind === 'income' ? 'income' : 'expense');
  if (need.length && aiAvailable(env) && (await useAiQuota(env, user.id))) {
    try {
      const ex = await recentExamples(env, user.id);
      const schema = { name: 'cats', schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object',
        properties: { i: { type: 'integer' }, category: { type: 'string', enum: names }, title: { type: 'string' } }, required: ['i', 'category', 'title'] } } }, required: ['items'] } };
      const r = await runJson(env,
        `You classify personal finance entries. Choose exactly ONE category from the allowed list for each item and give a short clean title (1-4 words, Title Case, no amounts, no dates, no currency). ` +
        `Allowed categories: ${names.join(' | ')}. Income items must use an income category. Use the user's past choices as strong hints.`,
        `Past choices: ${ex.map((x) => `"${x.title}"→${x.category}`).join('; ') || 'none'}\nOriginal text: ${text.slice(0, 300)}\nItems:\n` +
        need.map((e, i) => `${i}. [${type(e)}] ${e.title}`).join('\n'), schema);
      for (const it of r.items || []) {
        const e = need[it.i];
        if (!e || !names.includes(it.category)) continue;
        e.category = it.category; e.category_source = 'ai';
        const t = String(it.title || '').trim().slice(0, 60);
        if (t && !/\d/.test(t)) e.title = t.charAt(0).toUpperCase() + t.slice(1);
      }
    } catch { /* keyword fallback below */ }
  }
  for (const e of need) {
    if (!e.category_source) {
      e.category_source = 'rules';
      if (!names.includes(e.category)) e.category = names.includes('Other') ? 'Other' : names[0] || 'Other';
    }
  }
  return entries;
}

const fullSchema = (names) => ({ name: 'entries', schema: { type: 'object', properties: { entries: { type: 'array', items: { type: 'object', properties: {
  title: { type: 'string' }, amount: { type: 'number' }, currency: { type: 'string' }, date: { type: 'string' }, category: { type: 'string', enum: names }, kind: { type: 'string', enum: ['expense', 'income'] } },
  required: ['title', 'amount', 'currency', 'date', 'category', 'kind'] } } }, required: ['entries'] } });

/** Parse text into entries. Deterministic first; AI only as a (verified) second opinion. */
export async function parseSmart(env, user, text, today, categories) {
  const opts = { today, defaultCurrency: user.base_currency };
  let entries = parseText(text, opts);
  let via = 'rules';
  if (!entries.length && aiAvailable(env) && (await useAiQuota(env, user.id))) {
    try {
      const names = categories.map((c) => c.name);
      const r = await runJson(env,
        `Extract every money transaction from the text. Today is ${today}. Default currency ${user.base_currency}. Dates must be YYYY-MM-DD. ` +
        `amount is the plain number written by the user (expand 5k = 5000). Never invent values.`, text.slice(0, 500), fullSchema(names), 800);
      const digits = new Set((text.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) || []).map(Number));
      const kmul = (text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*[kKmM]\b/g) || []).map((s) => parseFloat(s) * (/[kK]/.test(s) ? 1e3 : 1e6));
      entries = (r.entries || []).filter((e) => Number.isFinite(e.amount) && e.amount > 0 && (digits.has(e.amount) || kmul.includes(e.amount)))
        .map((e) => ({ title: String(e.title).slice(0, 80) || 'Expense', amount: Math.round(e.amount * 100) / 100,
          currency: isCurrency(e.currency) ? e.currency : user.base_currency, date: isDate(e.date) ? e.date : today,
          category: e.category, kind: e.kind === 'income' ? 'income' : 'expense' }));
      via = 'ai';
    } catch { entries = []; }
  }
  if (entries.length) await categorize(env, user, entries, categories, text);
  return { entries, via };
}

/** Narrative summary: model rephrases precomputed facts. Falls back to rule-based text. */
export async function narrate(env, user, facts, fallback) {
  if (!aiAvailable(env) || !(await useAiQuota(env, user.id))) return { ...fallback, ai: false };
  try {
    const schema = { name: 'sum', schema: { type: 'object', properties: { headline: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } }, required: ['headline', 'bullets'] } };
    const r = await runJson(env,
      'You are a friendly, precise personal finance coach. Write ONE headline sentence and 3-5 short bullet insights using ONLY the facts provided. Copy numbers exactly as given (do not recalculate or invent). Be specific and actionable. No markdown.',
      JSON.stringify(facts), schema, 500);
    const clean = (s) => String(s).replace(/[*_#`]/g, '').slice(0, 220);
    if (r.headline && Array.isArray(r.bullets) && r.bullets.length) return { headline: clean(r.headline), bullets: r.bullets.slice(0, 6).map(clean), ai: true };
  } catch { /* fallback */ }
  return { ...fallback, ai: false };
}

/** Natural-language question -> safe filter. */
export async function questionToFilter(env, user, q, today, names) {
  if (!aiAvailable(env) || !(await useAiQuota(env, user.id))) return null;
  const schema = { name: 'f', schema: { type: 'object', properties: {
    from: { type: 'string' }, to: { type: 'string' }, category: { type: 'string' }, kind: { type: 'string', enum: ['expense', 'income'] },
    text: { type: 'string' }, metric: { type: 'string', enum: ['sum', 'count', 'average', 'list'] }, group_by: { type: 'string', enum: ['none', 'category', 'month', 'day'] } },
    required: ['from', 'to', 'kind', 'metric', 'group_by'] } };
  try {
    const r = await runJson(env,
      `Convert the question into a filter. Today is ${today}. Dates YYYY-MM-DD inclusive. "this month" = first day of this month..today. Categories: ${names.join(' | ')}. ` +
      'category must be one of those or empty. text is an optional word the title must contain. Default kind=expense, metric=sum, group_by=none.', q.slice(0, 300), schema, 300);
    if (!isDate(r.from) || !isDate(r.to)) return null;
    return { from: r.from, to: r.to, category: names.includes(r.category) ? r.category : '', kind: r.kind === 'income' ? 'income' : 'expense',
      text: String(r.text || '').slice(0, 40).toLowerCase(), metric: r.metric, group_by: r.group_by };
  } catch { return null; }
}
export { guessCategory, now };
