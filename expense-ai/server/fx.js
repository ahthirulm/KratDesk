import { fallbackRates, CURRENCIES } from '../shared/currencies.js';
import { now } from './util.js';

const TTL = 12 * 3600 * 1000;
/** USD-based rates (units of currency per 1 USD), cached in D1; falls back to bundled approximations. */
export async function getRates(env) {
  const row = await env.DB.prepare('SELECT fetched_at,rates FROM fx_cache WHERE id=1').first();
  if (row && now() - row.fetched_at < TTL) return { rates: JSON.parse(row.rates), live: true, fetched_at: row.fetched_at };
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const j = await res.json();
      if (j.result === 'success' && j.rates?.USD === 1) {
        const rates = {};
        for (const c of Object.keys(CURRENCIES)) if (typeof j.rates[c] === 'number') rates[c] = j.rates[c];
        await env.DB.prepare('INSERT INTO fx_cache(id,fetched_at,rates) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET fetched_at=excluded.fetched_at,rates=excluded.rates')
          .bind(now(), JSON.stringify(rates)).run();
        return { rates: { ...fallbackRates(), ...rates }, live: true, fetched_at: now() };
      }
    }
  } catch { /* fall through */ }
  if (row) return { rates: { ...fallbackRates(), ...JSON.parse(row.rates) }, live: false, fetched_at: row.fetched_at };
  return { rates: fallbackRates(), live: false, fetched_at: 0 };
}
