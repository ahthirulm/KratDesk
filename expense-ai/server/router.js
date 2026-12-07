import { HttpError, json, bad } from './util.js';
import { currentUser } from './auth.js';
import { authRoutes, adminRoutes, peopleRoutes, miscRoutes, accountRoutes, goalRoutes, reportRoutes } from './routes/core.js';
import { expenseRoutes } from './routes/expenses.js';
import { groupRoutes } from './routes/groups.js';
import { loanRoutes } from './routes/loans.js';
import { billRoutes } from './routes/bills.js';
import { smartRoutes } from './routes/smart.js';
import { extraRoutes } from './routes/extras.js';

const PUBLIC = new Set(['GET /session', 'POST /login', 'POST /setup']);
const ADMIN_ONLY = (k) => k.includes(' /admin/');
const table = [];
for (const set of [authRoutes, adminRoutes, peopleRoutes, miscRoutes, accountRoutes, goalRoutes, reportRoutes, expenseRoutes, groupRoutes, loanRoutes, billRoutes, smartRoutes, extraRoutes])
  for (const [k, fn] of Object.entries(set)) {
    const [method, path] = k.split(' ');
    table.push({ key: k, method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });
  }

export async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '') || '/';
  const method = request.method;
  try {
    if (!env.DB) throw new HttpError(500, 'Database is not configured');
    if (!env.APP_SECRET || env.APP_SECRET.length < 24) throw new HttpError(500, 'Server secret APP_SECRET is missing or too short (use 32+ random characters)');
    const route = table.map((r) => (r.method === method ? { r, m: r.re.exec(path) } : null)).find((x) => x && x.m);
    if (!route) throw new HttpError(404, 'Not found');
    const key = route.r.key;
    // CSRF: cookies are SameSite=Strict, and we additionally require a same-origin Origin + custom header on writes.
    if (method !== 'GET') {
      const origin = request.headers.get('origin');
      if (origin && origin !== url.origin) throw new HttpError(403, 'Cross-origin request blocked');
      if (request.headers.get('x-requested-with') !== 'spendwise') throw new HttpError(403, 'Missing request header');
    }
    let body = {};
    if (method !== 'GET' && method !== 'DELETE') {
      const text = await request.text();
      if (text.length > (key === 'POST /ai/receipt' ? 1_500_000 : key === 'POST /import/commit' || key === 'POST /import/preview' ? 256 * 1024 : 64 * 1024)) throw new HttpError(413, 'Request too large');
      if (text) { try { body = JSON.parse(text); } catch { throw bad('Invalid JSON'); } }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw bad('Invalid body');
    }
    const ip = request.headers.get('cf-connecting-ip') || '0.0.0.0';
    let user = null;
    if (!PUBLIC.has(key)) {
      user = await currentUser(env, request, url);
      if (!user) throw new HttpError(401, 'Please sign in');
      if (user.must_change && key !== 'POST /password' && key !== 'POST /logout' && key !== 'GET /session') throw new HttpError(403, 'You must set a new password first');
      if (ADMIN_ONLY(key) && user.role !== 'admin') throw new HttpError(403, 'Admins only');
    } else if (key === 'GET /session') user = await currentUser(env, request, url);
    return await route.r.fn({ env, req: request, url, user, body, params: route.m.groups || {}, ip });
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error('server error', e?.stack || e);
    return json({ error: 'Something went wrong' }, 500);
  }
}
