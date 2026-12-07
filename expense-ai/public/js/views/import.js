// Bank-statement CSV import: pick file → map columns → AI/history categorise → review (duplicates unticked) → import.
import { h, state, money, field, input, modal, currencySelect, categorySelect, accountSelect, catMeta, clear, spinner, toast } from '../ui.js';
import { post, attempt } from '../api.js';
import { parseCsv, detectColumns, normalizeRows } from '../csv.js';
import { refresh } from '../main.js';

export function importModal(done) {
  const body = h('div', {}); const m = modal('Import bank statement', body, { wide: true });
  const file = input({ type: 'file', accept: '.csv,text/csv,text/plain' });
  clear(body).append(h('p', { class: 'muted' }, 'Export your statement as CSV from your bank’s app or website, then choose it here. Nothing is saved until you review it. Possible duplicates are left unticked.'), file);
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return; if (f.size > 2e6) return toast('That file is too large (max 2 MB).', { kind: 'err' });
    const grid = parseCsv(await f.text()); if (grid.length < 2) return toast('I could not read any rows in that file.', { kind: 'err' });
    mapStep(grid);
  };
  function mapStep(grid) {
    let map = detectColumns(grid[0]); const head = grid[0];
    const sel = (v, none) => h('select', {}, none && h('option', { value: -1 }, '—'), head.map((x, i) => h('option', { value: i, selected: i === v }, x || `Column ${i + 1}`)));
    const cDate = sel(map.date), cTitle = sel(map.title), cAmt = sel(map.amount, true), cDeb = sel(map.debit, true), cCred = sel(map.credit, true);
    const dayFirst = h('select', {}, h('option', { value: '1' }, 'Day first (31/12/2026)'), h('option', { value: '0' }, 'Month first (12/31/2026)'));
    const invert = h('select', {}, h('option', { value: '0' }, 'Negative = money out'), h('option', { value: '1' }, 'Positive = money out'));
    const cur = currencySelect(state.user.base_currency), acc = accountSelect('');
    const go = h('button', { class: 'btn primary' }, 'Preview');
    clear(body).append(h('p', { class: 'muted' }, `${grid.length - 1} rows found. Check the columns:`), h('div', { class: 'fgrid' }, field('Date', cDate), field('Description', cTitle), field('Amount (one column)', cAmt), field('…or Debit (out)', cDeb), field('…or Credit (in)', cCred),
      field('Date format', dayFirst), field('Sign', invert), field('Currency', cur), field('Account', acc)), go);
    go.onclick = async () => {
      const mp = { date: +cDate.value, title: +cTitle.value, amount: +cAmt.value, debit: +cDeb.value, credit: +cCred.value };
      if (mp.amount < 0 && (mp.debit < 0 && mp.credit < 0)) return toast('Choose the amount column (or debit/credit columns).', { kind: 'err' });
      const { rows, skipped } = normalizeRows(grid.slice(1), mp, { dayFirst: dayFirst.value === '1', invert: invert.value === '1' });
      if (!rows.length) return toast('No usable rows with those settings. Try another date format or amount column.', { kind: 'err' });
      go.disabled = true; clear(body).append(spinner(), h('p', { class: 'muted' }, 'Categorising with your history and AI…'));
      const r = await attempt(() => post('/import/preview', { rows: rows.slice(0, 500), currency: cur.value }));
      if (!r) return mapStep(grid); review(r.rows, skipped + Math.max(rows.length - 500, 0), cur.value, acc.value);
    };
  }
  function review(rows, skipped, currency, account_id) {
    const picks = rows.map((r) => ({ ...r, on: !r.duplicate })); const list = h('div', { class: 'list', style: { maxHeight: '50vh', overflow: 'auto' } });
    const count = h('b', {}); const upd = () => { count.textContent = picks.filter((p) => p.on).length; };
    for (const p of picks) {
      const chk = input({ type: 'checkbox', checked: p.on, onchange: () => { p.on = chk.checked; upd(); } }); const cat = categorySelect(p.category, p.kind); cat.style.maxWidth = '150px'; cat.style.flex = '0 0 auto'; cat.onchange = () => { p.category = cat.value; };
      list.append(h('div', { class: 'item' }, chk, h('div', { class: 'grow', style: { minWidth: '90px' } }, h('div', { class: 't' }, p.title), h('div', { class: 's' }, `${p.date}${p.duplicate ? ' · ⚠ looks like a duplicate' : ''}`)), cat, h('div', { class: 'amt ' + (p.kind === 'income' ? 'pos' : '') }, (p.kind === 'income' ? '+' : '') + money(p.amount, currency))));
    }
    upd();
    const imp = h('button', { class: 'btn primary', onclick: async () => {
      const sel = picks.filter((p) => p.on).map(({ date, title, amount, kind, category, duplicate }) => ({ date, title, amount: amount / 100, kind, category, dup_ok: !!duplicate })); if (!sel.length) return toast('Nothing selected.', { kind: 'err' });
      imp.disabled = true; const r = await attempt(() => post('/import/commit', { rows: sel, currency, account_id: account_id || undefined }), null); imp.disabled = false;
      if (r) { toast(`Imported ${r.imported} transactions${r.skipped ? `, ${r.skipped} already recorded were skipped` : ''}`); m.close(); (done || refresh)(); }
    } }, 'Import selected');
    clear(body).append(h('p', { class: 'muted' }, `${picks.length} rows ready${skipped ? `, ${skipped} unreadable skipped` : ''}. Adjust categories if needed.`), list, h('div', { class: 'row between', style: { marginTop: '12px' } }, h('span', {}, count, ' selected'), imp));
  }
}
