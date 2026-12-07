import { svg, h, money, monthLabel, shortDate, catMeta } from './ui.js';

const nice = (max) => { if (max <= 0) return 1; const p = 10 ** Math.floor(Math.log10(max)); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };

/** Donut with centre label. data: [{label,value,color}] */
export function donut(data, { size = 200, centre = '', sub = '' } = {}) {
  const total = data.reduce((a, d) => a + d.value, 0); const r = size / 2 - 14, c = size / 2, circ = 2 * Math.PI * r;
  const s = svg('svg', { viewBox: `0 0 ${size} ${size}`, class: 'donut', role: 'img', 'aria-label': 'Spending by category' });
  s.append(svg('circle', { cx: c, cy: c, r, fill: 'none', class: 'donut-bg', 'stroke-width': 22 }));
  let off = 0;
  for (const d of data) {
    if (!total) break; const len = (d.value / total) * circ;
    const arc = svg('circle', { cx: c, cy: c, r, fill: 'none', stroke: d.color, 'stroke-width': 22, 'stroke-dasharray': `${Math.max(len - 2, 0.5)} ${circ}`, 'stroke-dashoffset': -off, transform: `rotate(-90 ${c} ${c})`, class: 'arc' }, svg('title', {}, `${d.label}: ${d.text}`));
    s.append(arc); off += len;
  }
  s.append(svg('text', { x: c, y: c - 2, 'text-anchor': 'middle', class: 'donut-t' }, centre), svg('text', { x: c, y: c + 18, 'text-anchor': 'middle', class: 'donut-s' }, sub));
  return s;
}

/** Grouped bars for months: [{month, expense, income}] */
export function monthBars(data, cur) {
  const W = 640, H = 220, pad = { l: 8, r: 8, t: 12, b: 26 };
  const max = nice(Math.max(...data.flatMap((d) => [d.expense, d.income]), 1));
  const bw = (W - pad.l - pad.r) / data.length;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Income and spending by month' });
  for (let i = 0; i <= 3; i++) { const y = pad.t + ((H - pad.t - pad.b) * i) / 3; s.append(svg('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: 'grid' })); }
  data.forEach((d, i) => {
    const x = pad.l + i * bw; const ch = H - pad.t - pad.b;
    const bar = (v, cls, off) => { const hh = (v / max) * ch; return svg('rect', { x: x + bw * (0.12 + off), y: pad.t + ch - hh, width: bw * 0.36, height: Math.max(hh, v ? 2 : 0), rx: 4, class: cls }, svg('title', {}, `${monthLabel(d.month)} ${cls === 'bar-in' ? 'income' : 'spent'}: ${money(v, cur)}`)); };
    s.append(bar(d.income, 'bar-in', 0), bar(d.expense, 'bar-out', 0.4), svg('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle', class: 'ax' }, monthLabel(d.month)));
  });
  return s;
}

/** Area/line chart of daily spend with cumulative option. [{date,total}] */
export function areaChart(data, cur, { cumulative = false } = {}) {
  const W = 640, H = 200, p = { l: 6, r: 6, t: 14, b: 24 };
  let acc = 0; const vals = data.map((d) => (cumulative ? (acc += d.total) : d.total));
  const max = nice(Math.max(...vals, 1)); const n = Math.max(data.length - 1, 1);
  const X = (i) => p.l + (i / n) * (W - p.l - p.r), Y = (v) => p.t + (1 - v / max) * (H - p.t - p.b);
  const pts = vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`);
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Daily spending' });
  for (let i = 0; i <= 3; i++) { const y = p.t + ((H - p.t - p.b) * i) / 3; s.append(svg('line', { x1: p.l, x2: W - p.r, y1: y, y2: y, class: 'grid' })); }
  s.append(svg('polygon', { points: `${X(0)},${H - p.b} ${pts.join(' ')} ${X(data.length - 1)},${H - p.b}`, class: 'area' }), svg('polyline', { points: pts.join(' '), class: 'line', fill: 'none' }));
  const step = Math.ceil(data.length / 6);
  data.forEach((d, i) => { if (i % step === 0) s.append(svg('text', { x: X(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : 'middle', class: 'ax' }, shortDate(d.date))); });
  data.forEach((d, i) => d.total > 0 && s.append(svg('circle', { cx: X(i), cy: Y(vals[i]), r: 3, class: 'dot' }, svg('title', {}, `${shortDate(d.date)}: ${money(d.total, cur)}`))));
  return s;
}

/** Horizontal bars with labels: [{label,value,color,text,sub}] */
export function hbars(data, { max } = {}) {
  const m = max ?? Math.max(...data.map((d) => d.value), 1);
  return h('div', { class: 'hbars' }, data.map((d) => {
    const fill = h('i', { class: 'fill' }); fill.style.width = Math.max((d.value / m) * 100, d.value ? 1.5 : 0) + '%'; fill.style.background = d.color || 'var(--accent)';
    return h('div', { class: 'hb' }, h('div', { class: 'hb-top' }, h('span', { class: 'hb-l' }, d.label), h('span', { class: 'hb-v' }, d.text, d.sub && h('small', { class: 'muted' }, ' ' + d.sub))), h('div', { class: 'track' }, fill));
  }));
}

export function progress(pct, { color = 'var(--accent)', warn = false } = {}) {
  const f = h('i', { class: 'fill' }); f.style.width = Math.min(pct, 100) + '%'; f.style.background = warn ? 'var(--danger)' : color; return h('div', { class: 'track' }, f);
}
export function legend(items) { return h('ul', { class: 'legend' }, items.map((i) => h('li', {}, h('span', { class: 'sw', style: { background: i.color } }), h('span', { class: 'lg-l' }, i.label), h('span', { class: 'lg-v' }, i.text)))); }
export { catMeta };
