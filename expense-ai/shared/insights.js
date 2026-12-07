// Deterministic, always-available insights computed from a report object.
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
export function ruleInsights(r, fmt) {
  const b = [];
  const t = r.totals;
  const dp = pct(t.expense, r.prev.expense);
  let headline = `You spent ${fmt(t.expense)} and earned ${fmt(t.income)} in this period.`;
  if (dp != null) b.push(dp > 0 ? `Spending is up ${dp}% compared with the previous period (${fmt(r.prev.expense)}).` : dp < 0 ? `Spending is down ${-dp}% compared with the previous period — nice.` : 'Spending is flat compared with the previous period.');
  const top = r.by_category[0];
  if (top) b.push(`${top.category} is your biggest category: ${fmt(top.total)} (${Math.round((top.total / Math.max(t.expense, 1)) * 100)}% of spending).`);
  const jump = [...r.by_category].filter((c) => c.prev > 0 && c.total > c.prev * 1.3 && c.total - c.prev > t.expense * 0.03).sort((a, c) => (c.total - c.prev) - (a.total - a.prev))[0];
  if (jump) b.push(`${jump.category} jumped ${pct(jump.total, jump.prev)}% versus the previous period.`);
  if (t.income > 0) b.push(t.savings_rate >= 20 ? `Savings rate is ${t.savings_rate}% — above the common 20% target.` : t.savings_rate >= 0 ? `Savings rate is ${t.savings_rate}%. Aim for 20%: that is ${fmt(Math.max(0, t.income * 0.2 - (t.income - t.expense)))} more per period.` : `You spent ${fmt(t.expense - t.income)} more than you earned.`);
  if (r.forecast) b.push(`At this pace you will spend about ${fmt(r.forecast.projected)} by month end.`);
  const busy = r.by_weekday.reduce((m, d) => (d.total > m.total ? d : m), { total: -1 });
  if (busy.total > 0) b.push(`${busy.name} is your most expensive weekday.`);
  if (r.largest[0]) b.push(`Largest single purchase: ${r.largest[0].title} (${fmt(r.largest[0].amount)}).`);
  if (!t.count) headline = 'No transactions in this period yet.';
  return { headline, bullets: b.slice(0, 6) };
}
