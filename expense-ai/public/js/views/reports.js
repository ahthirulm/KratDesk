import { h, state, money, field, input, catMeta, shortDate, monthLabel, clear, spinner, toast, fmtDate } from '../ui.js';
import { get, post, attempt } from '../api.js';
import { donut, monthBars, areaChart, hbars, legend } from '../charts.js';

const iso = (d) => d.toISOString().slice(0, 10);
function presets() {
  const t = new Date(state.today + 'T00:00:00Z'), y = t.getUTCFullYear(), m = t.getUTCMonth();
  const d = (yy, mm, dd) => iso(new Date(Date.UTC(yy, mm, dd)));
  return { 'This month': [d(y, m, 1), d(y, m + 1, 0)], 'Last month': [d(y, m - 1, 1), d(y, m, 0)], 'Last 30 days': [d(y, m, t.getUTCDate() - 29), state.today], 'Last 3 months': [d(y, m - 2, 1), d(y, m + 1, 0)], 'This year': [d(y, 0, 1), d(y, 11, 31)], 'Last year': [d(y - 1, 0, 1), d(y - 1, 11, 31)] };
}

export async function render() {
  const base = state.user.base_currency, P = presets(); let [from, to] = P['This month'];
  const body = h('div', {}); const root = h('div', {});
  const f = input({ type: 'date', value: from, onchange: (e) => { from = e.target.value; load(); } }), t = input({ type: 'date', value: to, onchange: (e) => { to = e.target.value; load(); } });
  const sel = h('select', { onchange: (e) => { [from, to] = P[e.target.value]; f.value = from; t.value = to; load(); } }, Object.keys(P).map((k) => h('option', {}, k)));
  root.append(h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Reports'), h('p', {}, 'Understand where your money goes.')),
    h('div', { class: 'row gap wrap' }, h('button', { class: 'btn sm', onclick: () => window.print() }, '🖨 Print / PDF'), h('a', { class: 'btn sm', href: '/api/export?format=csv', download: '' }, '⬇ CSV'))),
    h('div', { class: 'toolbar' }, sel, f, t), body);

  async function load() {
    clear(body).append(spinner()); const r = await attempt(() => get(`/reports?from=${from}&to=${to}`)); if (!r) return clear(body);
    const tt = r.totals, pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null), dE = pct(tt.expense, r.prev.expense);
    const kpi = (l, v, s, c) => h('div', { class: 'card kpi' }, h('div', { class: 'lbl' }, l), h('div', { class: 'val ' + (c || '') }, v), h('div', { class: 'sub' }, s));
    clear(body);
    body.append(h('div', { class: 'grid g4 keep2' },
      kpi('Spent', money(tt.expense, base), dE == null ? '—' : h('span', { class: 'chip ' + (dE > 0 ? 'up' : 'down') }, `${dE > 0 ? '▲' : '▼'} ${Math.abs(dE)}% vs previous`)),
      kpi('Income', money(tt.income, base), `prev ${money(r.prev.income, base, { compact: true })}`),
      kpi('Saved', money(tt.net, base, { sign: true }), `${tt.savings_rate}% savings rate`, tt.net >= 0 ? 'pos' : 'neg'),
      kpi('Daily average', money(tt.daily_avg, base), `${tt.count} transactions · ${r.days} days`)));
    // AI summary
    const sum = h('div', {}, h('p', { class: 'muted' }, 'Generate a plain-English summary of this period.')); const b = h('button', { class: 'btn sm primary', onclick: async () => {
      clear(sum).append(spinner()); const s = await attempt(() => post('/ai/summary', { from, to })); clear(sum); if (!s) return;
      sum.append(h('div', { class: 'headline' }, s.headline), h('ul', { class: 'insights' }, s.bullets.map((x) => h('li', {}, x))), h('small', { class: 'muted' }, s.ai ? '✦ AI-written from your numbers' : 'Rule-based (AI unavailable)')); } }, '✦ Summarise with AI');
    body.append(h('div', { class: 'card', style: { marginTop: '16px' } }, h('div', { class: 'card-h' }, h('h2', {}, '✦ Summary'), b), sum));

    const cats = r.by_category.map((c) => ({ label: `${catMeta(c.category).icon} ${c.category}`, value: c.total, color: catMeta(c.category).color, text: money(c.total, base, { compact: true }), delta: pct(c.total, c.prev) }));
    body.append(h('div', { class: 'grid g2', style: { marginTop: '16px' } },
      h('div', { class: 'card' }, h('h2', {}, 'Spending by category'), cats.length ? h('div', { class: 'grid g2' }, donut(cats.slice(0, 8), { centre: money(tt.expense, base, { compact: true }), sub: 'total' }), legend(cats.slice(0, 8).map((c) => ({ ...c, text: `${c.text}  ${Math.round((c.value / Math.max(tt.expense, 1)) * 100)}%` })))) : h('p', { class: 'muted' }, 'No data.')),
      h('div', { class: 'card' }, h('h2', {}, 'Change vs previous period'), r.by_category.length ? hbars(r.by_category.slice(0, 8).map((c) => ({ label: `${catMeta(c.category).icon} ${c.category}`, value: c.total, color: catMeta(c.category).color, text: money(c.total, base, { compact: true }), sub: c.prev ? `${pct(c.total, c.prev) > 0 ? '▲' : '▼'}${Math.abs(pct(c.total, c.prev))}%` : 'new' }))) : h('p', { class: 'muted' }, 'No data.'))));
    body.append(h('div', { class: 'grid g2', style: { marginTop: '16px' } },
      h('div', { class: 'card' }, h('h2', {}, r.days > 62 ? 'Daily spending' : 'Daily spending (cumulative)'), areaChart(r.by_day, base, { cumulative: r.days <= 62 })),
      h('div', { class: 'card' }, h('h2', {}, 'Income vs spending · 12 months'), monthBars(r.by_month, base), h('div', { class: 'row gap muted', style: { fontSize: '.8rem' } }, h('span', {}, '■ Income'), h('span', {}, '■ Spent')))));
    const wmax = Math.max(...r.by_weekday.map((d) => d.total), 1);
    body.append(h('div', { class: 'grid g3', style: { marginTop: '16px' } },
      h('div', { class: 'card' }, h('h2', {}, 'By weekday'), hbars(r.by_weekday.map((d) => ({ label: d.name.slice(0, 3), value: d.total, text: money(d.total, base, { compact: true }), color: d.total === wmax ? 'var(--warn)' : undefined })))),
      h('div', { class: 'card' }, h('h2', {}, 'Top items'), r.top_titles.length ? hbars(r.top_titles.map((x) => ({ label: x.title, value: x.total, text: money(x.total, base, { compact: true }), sub: x.count > 1 ? `×${x.count}` : '' }))) : h('p', { class: 'muted' }, 'No data.')),
      h('div', { class: 'card' }, h('h2', {}, 'Largest purchases'), h('div', { class: 'list' }, r.largest.length ? r.largest.map((x) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, x.title), h('div', { class: 's' }, `${shortDate(x.date)} · ${x.category}`)), h('div', { class: 'amt' }, money(x.amount, base)))) : h('p', { class: 'muted' }, 'No data.')))));
    const extra = [];
    if (r.by_income.length) extra.push(h('div', { class: 'card' }, h('h2', {}, 'Income sources'), hbars(r.by_income.map((c) => ({ label: c.category, value: c.total, text: money(c.total, base, { compact: true }), color: 'var(--ok)' })))));
    if (r.by_currency.length > 1 || (r.by_currency[0] && r.by_currency[0].currency !== base)) extra.push(h('div', { class: 'card' }, h('h2', {}, 'Spent by currency'), h('div', { class: 'list' }, r.by_currency.map((c) => h('div', { class: 'item' }, h('div', { class: 'grow t' }, c.currency), h('div', { class: 'amt' }, money(c.total, c.currency)))))));
    if (tt.shared) extra.push(h('div', { class: 'card' }, h('h2', {}, 'Shared vs personal'), hbars([{ label: 'Personal', value: tt.expense - tt.shared, text: money(tt.expense - tt.shared, base, { compact: true }) }, { label: 'Your share of group expenses', value: tt.shared, text: money(tt.shared, base, { compact: true }), color: 'var(--accent2)' }])));
    if (extra.length) body.append(h('div', { class: 'grid g3', style: { marginTop: '16px' } }, extra));
    body.append(h('div', { class: 'card scroll-x', style: { marginTop: '16px' } }, h('h2', {}, 'Monthly breakdown'), h('table', {}, h('thead', {}, h('tr', {}, ['Month', 'Income', 'Spent', 'Saved', 'Rate'].map((x) => h('th', {}, x)))),
      h('tbody', {}, [...r.by_month].reverse().filter((m) => m.income || m.expense).map((m) => h('tr', {}, h('td', {}, m.month), h('td', { class: 'num pos' }, money(m.income, base)), h('td', { class: 'num' }, money(m.expense, base)), h('td', { class: 'num ' + (m.income - m.expense >= 0 ? 'pos' : 'neg') }, money(m.income - m.expense, base, { sign: true })), h('td', {}, m.income ? Math.round(((m.income - m.expense) / m.income) * 100) + '%' : '—')))))));
    body.append(h('p', { class: 'muted', style: { fontSize: '.8rem', marginTop: '12px' } }, `All amounts converted to ${base}${state.rates_live ? ' using live exchange rates' : ' using approximate rates (live rates unavailable)'}. Your share of group expenses is included.`));
  }
  load(); return root;
}
