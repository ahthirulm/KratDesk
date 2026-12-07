import { randomToken, sha256Hex, verifyPassword, hashPassword } from './crypto.js';
import { HttpError, now } from './util.js';

const SESSION_MS = 14 * 24 * 3600 * 1000;
export const cookieName = (url) => (url.protocol === 'https:' ? '__Host-sid' : 'sid');

export function readCookie(req, name) {
  const h = req.headers.get('cookie') || '';
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
  return null;
}
export const sessionCookie = (url, token, maxAge) =>
  `${cookieName(url)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${url.protocol === 'https:' ? '; Secure' : ''}`;

export async function createSession(env, url, userId, ua) {
  const token = randomToken(32);
  const t = now();
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,created_at,expires_at,ua) VALUES(?,?,?,?,?)')
    .bind(await sha256Hex(token), userId, t, t + SESSION_MS, (ua || '').slice(0, 120)).run();
  // opportunistic cleanup keeps the table tiny
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t).run();
  return sessionCookie(url, token, SESSION_MS / 1000);
}

export async function currentUser(env, req, url) {
  const token = readCookie(req, cookieName(url));
  if (!token || token.length > 100) return null;
  const h = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id,u.username,u.display_name,u.role,u.must_change,u.disabled,u.base_currency,u.email,u.digest_monthly,u.notify_push,s.expires_at,s.token_hash
       FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).bind(h).first();
  if (!row || row.expires_at < now() || row.disabled) return null;
  return row;
}
export const destroySession = async (env, req, url) => {
  const t = readCookie(req, cookieName(url));
  if (t) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256Hex(t)).run();
};
export const killAllSessions = (env, userId) => env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(userId).run();

// ---- brute-force protection: per-username and per-IP, exponential lockout.
const LIMIT = 5;
async function lockedFor(env, key) {
  const r = await env.DB.prepare('SELECT locked_until FROM login_attempts WHERE key=?').bind(key).first();
  return r && r.locked_until > now() ? r.locked_until - now() : 0;
}
async function recordFail(env, key) {
  const t = now();
  const r = await env.DB.prepare('SELECT fails,updated_at FROM login_attempts WHERE key=?').bind(key).first();
  const fails = (r && t - r.updated_at < 24 * 3600 * 1000 ? r.fails : 0) + 1;
  const lock = fails >= LIMIT ? Math.min(2 ** (fails - LIMIT) * 60_000, 3600_000) : 0;
  await env.DB.prepare('INSERT INTO login_attempts(key,fails,locked_until,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET fails=?,locked_until=?,updated_at=?')
    .bind(key, fails, t + lock, t, fails, t + lock, t).run();
}
export const clearFails = (env, key) => env.DB.prepare('DELETE FROM login_attempts WHERE key=?').bind(key).run();

// A fixed dummy record so unknown usernames cost the same time as real ones.
const DUMMY = { pass_hash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', pass_salt: 'AAAAAAAAAAAAAAAAAAAAAA==', pass_iter: 100000 };

export async function login(env, username, password, ip) {
  const ukey = 'u:' + username.toLowerCase(), ikey = 'ip:' + ip;
  const wait = Math.max(await lockedFor(env, ukey), await lockedFor(env, ikey));
  if (wait) throw new HttpError(429, `Too many attempts. Try again in ${Math.ceil(wait / 60000)} min.`);
  const u = await env.DB.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
  const ok = await verifyPassword(password, u || DUMMY, env.APP_SECRET);
  if (!u || !ok || u.disabled) {
    await recordFail(env, ukey); await recordFail(env, ikey);
    throw new HttpError(401, 'Wrong username or password');
  }
  await clearFails(env, ukey);
  await env.DB.prepare('UPDATE users SET last_login=? WHERE id=?').bind(now(), u.id).run();
  return u;
}

export const setPassword = async (env, userId, password, mustChange) => {
  const h = await hashPassword(password, env.APP_SECRET);
  await env.DB.prepare('UPDATE users SET pass_hash=?,pass_salt=?,pass_iter=?,must_change=? WHERE id=?')
    .bind(h.pass_hash, h.pass_salt, h.pass_iter, mustChange ? 1 : 0, userId).run();
};
export const audit = (env, actor, action, target, detail) =>
  env.DB.prepare('INSERT INTO audit_log(at,actor_id,action,target_id,detail) VALUES(?,?,?,?,?)').bind(now(), actor, action, target || null, detail || null).run();
