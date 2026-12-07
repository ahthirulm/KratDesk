import { h, state, money, field, input, modal, currencySelect, empty, confirmBox, catMeta, shortDate } from '../ui.js';
import { get, post, del, attempt } from '../api.js';
import { progress, hbars } from '../charts.js';
import { refresh, loadState } from '../main.js';

function newTrip() {
  const name = input({ maxlength: 60, placeholder: 'e.g. Japan 2026' }), cur = currencySelect('USD'), s = input({ type: 'date', value: state.today }), e = input({ type: 'date', value: state.today }), bud = input({ type: 'number', step: '0.01', min: '0', placeholder: `Optional, in ${state.user.base_currency}`, inputmode: 'decimal' });
  const m = modal('New trip', h('form', { onsubmit: async (ev) => { ev.preventDefault(); const r = await attempt(() => post('/trips', { name: name.value, currency: cur.value, start_date: s.value, end_date: e.value, budget: bud.value || undefined }), 'Trip created'); if (r) { m.close(); await loadState(); refresh(); } } },
    field('Name', name), h('div', { class: 'fgrid' }, field('Local currency', cur, 'While the trip is on, “coffee 450” in the AI bar is recorded in this currency.'), field('Total budget', bud)), h('div', { class: 'fgrid' }, field('Start', s), field('End', e)), h('button', { class: 'btn primary' }, 'Create trip')));
}
export async function render() {
  const { trips, base } = await get('/trips');
  const root = h('div', {}, h('div', { class: 'page-h' }, h('div', {}, h('h1', {}, 'Trips'), h('p', {}, 'Travel mode: local currency by default, running total in your home currency.')), h('button', { class: 'btn primary', onclick: newTrip }, '＋ New trip')));
  if (!trips.length) { root.append(h('div', { class: 'card' }, empty('✈️', 'No trips yet', 'Create a trip with its dates and local currency. Anything you add during those dates is tracked against it automatically.', h('button', { class: 'btn primary', onclick: newTrip }, 'Plan a trip')))); return root; }
  for (const t of trips) {
    const pct = t.budget ? Math.round((t.spent_base / t.budget) * 100) : 0;
    root.append(h('div', { class: 'card', style: { marginBottom: '16px' } },
      h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, `✈️ ${t.name}`), h('small', { class: 'muted' }, `${shortDate(t.start_date)} → ${shortDate(t.end_date)} · ${t.currency} · ${t.active ? `${t.days_left} day(s) left` : t.upcoming ? 'upcoming' : 'finished'}`)),
        h('button', { class: 'icon-btn', 'aria-label': 'Delete trip', onclick: async () => { if (await confirmBox(`Delete the trip “${t.name}”? Your expenses stay.`)) { await attempt(() => del('/trips/' + t.id)); await loadState(); refresh(); } } }, '🗑')),
      h('div', { class: 'grid g3' },
        h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, `Spent (${base})`), h('div', { class: 'val' }, money(t.spent_base, base))),
        h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, `Spent (${t.currency})`), h('div', { class: 'val' }, money(t.spent_local, t.currency))),
        h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, t.budget ? 'Left per day' : 'Transactions'), h('div', { class: 'val' }, t.budget ? (t.per_day_left != null ? money(t.per_day_left, base) : '—') : t.count))),
      t.budget && h('div', { style: { margin: '10px 0' } }, progress(pct, { warn: pct >= 100 }), h('small', { class: 'muted' }, `${pct}% of ${money(t.budget, base)} budget`)),
      t.by_category.length > 0 && hbars(t.by_category.slice(0, 6).map((c) => ({ label: `${catMeta(c.category).icon} ${c.category}`, value: c.total, text: money(c.total, base) })))));
  }
  return root;
}
