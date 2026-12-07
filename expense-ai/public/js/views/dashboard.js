import { icon, h, state, money, field, relDay, catMeta, monthStart, monthEnd, toast, modal, empty, clear, spinner, shortDate } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { donut, monthBars, areaChart, legend, progress, hbars } from '../charts.js';
import { refresh } from '../main.js';
import { editExpenseModal, txRow } from './transactions.js';
import { billRow } from './bills.js';
import { loadState } from '../main.js';
import { pickReceipt } from '../scan.js';

const EXAMPLES = ['school fee 45000 every term, remind me 5 days before', 'split dinner 6000 with amma', 'lent kamal 5000', 'save 10000 to laptop', 'how much did I spend on food this month?', 'bought shoes for 25000 LKR today', 'lunch 1,200 and bus fare 80 yesterday', '$15 netflix 3 days ago', 'received salary 150000'];

export async function render() {
  const base = state.user.base_currency;
  const [rep, goals, recent, billsRes] = await Promise.all([get(`/reports?from=${monthStart()}&to=${monthEnd()}`), get('/goals'), get('/expenses?limit=8'), get('/bills')]);
  const dueBills = billsRes.bills.filter((b) => b.active && ['overdue', 'due_today', 'soon'].includes(b.status));
  const root = h('div', {});
  const t = rep.totals, dExp = rep.prev.expense ? Math.round(((t.expense - rep.prev.expense) / rep.prev.expense) * 100) : null;
  const totalBal = state.accounts.filter((a) => !a.archived).reduce((a, x) => a + x.balance_base, 0);

  // ---- AI quick add
  const inp = h('input', { placeholder: 'Type anything, or paste a bank SMS…', 'aria-label': 'Describe an expense', maxlength: 500 });
  const acc = state.accounts.length ? h('select', { 'aria-label': 'Account', style: { maxWidth: '170px' } }, h('option', { value: '' }, 'Account…'), state.accounts.filter((a) => !a.archived).map((a) => h('option', { value: a.id }, a.name))) : null;
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Add ✨');
  const scan = state.ai ? h('button', { class: 'btn', type: 'button', title: 'Scan a receipt', 'aria-label': 'Scan a receipt', onclick: () => pickReceipt() }, icon('camera', 18)) : null;
  // a pasted multi-line bank alert would be flattened by a one-line input, so keep the original text aside
  let pasted = ''; inp.addEventListener('paste', (e) => { const t = e.clipboardData?.getData('text') || ''; if (/\n/.test(t.trim())) { e.preventDefault(); pasted = t; inp.value = t.trim().replace(/\s+/g, ' ').slice(0, 80) + '…'; } }); inp.addEventListener('input', () => { pasted = ''; });
  const record = async (e) => {
    e.preventDefault(); const text = (pasted || inp.value).trim(); if (!text) return; go.disabled = true; go.textContent = 'Thinking…';
    const r = await attempt(() => post('/ai/smart', { text, account_id: acc?.value || undefined }));
    go.disabled = false; go.textContent = 'Add ✨'; if (!r) return;
    if (r.intent === 'clarify') return toast(r.message, { kind: 'err', ms: 8000 });
    if (r.intent === 'question') { inp.value = ''; return askNow(r.question); }
    if (r.intent === 'confirm') return confirmCard(r, () => { inp.value = ''; pasted = ''; });
    inp.value = '';
    for (const s of r.saved) toast(`${s.kind === 'income' ? '＋' : '✓'} ${s.title} · ${money(s.amount, s.currency)} · ${catMeta(s.category).icon} ${s.category} · ${relDay(s.date)}`, {
      ms: 9000, action: { label: 'Undo', fn: async () => { await attempt(() => del('/expenses/' + s.id), 'Removed'); refresh(); } } });
    refresh();
  };
  const answer = h('div', {});
  const askNow = async (q) => {
    clear(answer).append(spinner()); const r = await attempt(() => post('/ai/ask', { question: q })); clear(answer); if (!r) return;
    answer.append(h('div', { class: 'card', style: { marginTop: '12px' } }, h('div', { class: 'muted', style: { fontSize: '.8rem' } }, '✦ ' + q), h('p', { class: 'headline' }, r.answer), r.groups && hbars(r.groups.map((g) => ({ label: g.key, value: g.total, text: g.text }))), r.rows && h('div', { class: 'list' }, r.rows.map((x) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, x.title), h('div', { class: 's' }, `${x.date} · ${x.category}`)), h('div', { class: 'amt' }, x.text))))));
  };
  root.append(h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, `Hi ${state.user.display_name.split(' ')[0]} 👋`), h('p', {}, new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })))),
    h('form', { class: 'ai', onsubmit: record }, h('h2', {}, h('span', { class: 'spark' }, icon('sparkle', 16)), 'Tell me anything'), h('div', { class: 'ai-in' }, inp, acc, scan, go),
      state.trip && h('div', { class: 'muted', style: { fontSize: '.8rem', margin: '6px 0' } }, `✈️ Travel mode: ${state.trip.name} — amounts without a currency are recorded in ${state.trip.currency}`),
      h('div', { class: 'ex' }, EXAMPLES.map((x) => h('button', { type: 'button', onclick: () => { inp.value = x; inp.focus(); } }, x)))),
    answer);

  // ---- KPIs
  const kpi = (l, v, sub, cls, ic = 'wallet') => h('div', { class: 'card kpi' }, h('span', { class: 'kpi-i ' + (cls || '') }, icon(ic, 18)), h('div', { class: 'lbl' }, l), h('div', { class: 'val ' + (cls || '') }, v), h('div', { class: 'sub' }, sub));
  root.append(h('div', { class: 'grid g4 keep2', style: { margin: '16px 0' } },
    kpi('Spent this month', money(t.expense, base), dExp == null ? 'No data last month' : h('span', { class: 'chip ' + (dExp > 0 ? 'up' : 'down') }, `${dExp > 0 ? '▲' : '▼'} ${Math.abs(dExp)}% vs last month`), '', 'wallet'),
    kpi('Income', money(t.income, base), `${t.count} transactions`, '', 'down'),
    kpi('Net / savings rate', money(t.net, base, { sign: true }), t.income ? `${t.savings_rate}% of income saved` : 'Add income to see rate', t.net >= 0 ? 'pos' : 'neg', 'trend'),
    kpi('Total balance', state.accounts.length ? money(totalBal, base) : '—', state.accounts.length ? `${state.accounts.length} account(s)` : h('a', { href: '#/accounts', class: 'link' }, 'Add a bank account'), '', 'bank')));

  if (dueBills.length) root.append(h('div', { class: 'card', style: { marginBottom: '16px', borderColor: 'var(--warn)' } }, h('div', { class: 'card-h' }, h('h2', {}, `📅 ${dueBills.length} payment${dueBills.length > 1 ? "s need" : " needs"} attention`), h('a', { class: 'link', href: '#/bills' }, 'All bills')), h('div', { class: 'list' }, dueBills.slice(0, 4).map((b) => billRow(b, () => { loadState().then(refresh); })))));

  // ---- charts
  const catData = rep.by_category.slice(0, 7).map((c) => ({ label: `${catMeta(c.category).icon} ${c.category}`, value: c.total, color: catMeta(c.category).color, text: money(c.total, base, { compact: true }) }));
  const insightsBox = h('div', {}, h('ul', { class: 'insights' }, h('li', {}, 'Tap “Refresh with AI” for a personalised summary.')));
  const loadInsights = async (btn) => {
    btn && (btn.disabled = true); clear(insightsBox).append(spinner());
    const r = await attempt(() => post('/ai/summary', { from: monthStart(), to: monthEnd() }));
    clear(insightsBox); if (!r) return;
    insightsBox.append(h('div', { class: 'headline' }, r.headline), h('ul', { class: 'insights' }, r.bullets.map((b) => h('li', {}, b))), h('small', { class: 'muted' }, r.ai ? '✦ Written by AI from your numbers' : 'Rule-based insights (AI unavailable)'));
    btn && (btn.disabled = false);
  };
  const btn = h('button', { class: 'btn sm', onclick: (e) => loadInsights(e.target) }, '✦ Refresh with AI');
  root.append(h('div', { class: 'grid g21' },
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Daily spending · this month')), t.count ? areaChart(rep.by_day, base, { cumulative: true }) : empty('✨', 'Nothing yet', 'Add your first expense above.')),
    h('div', { class: 'card' }, h('h2', {}, 'By category'), catData.length ? h('div', { class: 'col' }, donut(catData, { centre: money(t.expense, base, { compact: true }), sub: 'spent' }), legend(catData)) : h('p', { class: 'muted' }, 'No spending yet.'))));
  root.append(h('div', { class: 'grid g2', style: { marginTop: '16px' } },
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, '✦ AI insights'), btn), insightsBox, askBox()),
    h('div', { class: 'card' }, h('h2', {}, 'Income vs spending · 12 months'), monthBars(rep.by_month, base), h('div', { class: 'row gap muted', style: { fontSize: '.8rem', marginTop: '6px' } }, h('span', {}, '■ Income'), h('span', {}, '■ Spent')))));

  // budgets + goals + recent
  const buds = rep.budgets.filter((b) => b.applies);
  root.append(h('div', { class: 'grid g3', style: { marginTop: '16px' } },
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Budgets'), h('a', { class: 'link', href: '#/settings' }, 'Manage')),
      buds.length ? h('div', { class: 'col' }, buds.map((b) => h('div', {}, h('div', { class: 'row between', style: { fontSize: '.88rem', marginBottom: '4px' } }, h('b', {}, b.category === '*' ? 'Overall' : `${catMeta(b.category).icon} ${b.category}`), h('span', { class: 'num' }, `${money(b.spent, base, { compact: true })} / ${money(b.amount, base, { compact: true })}`)), progress((b.spent / b.amount) * 100, { warn: b.spent > b.amount })))) : h('p', { class: 'muted' }, 'Set monthly budgets in Settings to track them here.')),
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Savings goals'), h('a', { class: 'link', href: '#/goals' }, 'Open')),
      goals.goals.length ? h('div', { class: 'col' }, goals.goals.slice(0, 4).map((g) => h('div', {}, h('div', { class: 'row between', style: { fontSize: '.88rem', marginBottom: '4px' } }, h('b', {}, `${g.icon} ${g.name}`), h('span', { class: 'num' }, g.pct + '%')), progress(g.pct, { color: 'var(--ok)' })))) : h('p', { class: 'muted' }, 'Create a savings plan to start tracking progress.')),
    h('div', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Recent'), h('a', { class: 'link', href: '#/transactions' }, 'All')),
      recent.items.length ? h('div', { class: 'list' }, recent.items.slice(0, 6).map((x) => txRow(x, () => editExpenseModal(x, refresh)))) : h('p', { class: 'muted' }, 'Nothing here yet.'))));
  return root;
}

function askBox() {
  if (!state.ai) return h('span');
  const out = h('div', { style: { marginTop: '10px' } }); const q = h('input', { placeholder: 'Ask: “how much did I spend on food last month?”', maxlength: 300 });
  return h('form', { style: { marginTop: '16px', borderTop: '1px solid var(--card-b)', paddingTop: '14px' }, onsubmit: async (e) => {
    e.preventDefault(); if (!q.value.trim()) return; clear(out).append(spinner());
    const r = await attempt(() => post('/ai/ask', { question: q.value })); clear(out); if (!r) return;
    out.append(h('p', { class: 'headline' }, r.answer), r.groups && h('div', {}, hbars(r.groups.map((g) => ({ label: g.key, value: g.total, text: g.text })))), r.rows && h('div', { class: 'list' }, r.rows.map((x) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { class: 't' }, x.title), h('div', { class: 's' }, `${x.date} · ${x.category}`)), h('div', { class: 'amt' }, x.text)))));
  } }, h('div', { class: 'row gap' }, q, h('button', { class: 'btn' }, 'Ask')), out);
}

const TYPE_ICON = { sms: '💬', account: '🏦', bill: '📅', goal: '🎯', transfer: '⇄', loan: '🤝', group: '👥' };
function confirmCard(r, done) {
  const m = modal(`${TYPE_ICON[r.type] || '✦'} ${r.title}`, h('div', {},
    h('div', { class: 'list' }, r.lines.map(([k, v]) => h('div', { class: 'item' }, h('div', { class: 'grow muted' }, k), h('div', { class: 'amt' }, v)))),
    h('p', { class: 'muted', style: { fontSize: '.85rem' } }, 'Check this looks right. Nothing is saved until you confirm.'),
    h('div', { class: 'row end gap' }, h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Cancel'),
      h('button', { class: 'btn primary', onclick: async (e) => { e.target.disabled = true; const ok = await attempt(() => post(r.action.path, r.action.body), 'Done ✓'); if (ok) { m.close(); done(); await loadState(); refresh(); } else e.target.disabled = false; } }, 'Confirm'))));
}
