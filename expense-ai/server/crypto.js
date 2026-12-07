const enc = new TextEncoder();
const b64 = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64url = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Cloudflare Workers caps PBKDF2 at 100k iterations. We HMAC the password with a
// server-side secret ("pepper") first, so a stolen database alone can't be brute-forced.
export const PBKDF2_ITER = 100000;
async function derive(password, salt, secret, iter) {
  const hk = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', hk, enc.encode(password));
  const pk = await crypto.subtle.importKey('raw', mac, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, pk, 256));
}
export async function hashPassword(password, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, secret, PBKDF2_ITER);
  return { pass_hash: b64(hash), pass_salt: b64(salt), pass_iter: PBKDF2_ITER };
}
export async function verifyPassword(password, rec, secret) {
  const hash = await derive(password, unb64(rec.pass_salt), secret, rec.pass_iter);
  const want = unb64(rec.pass_hash);
  if (want.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ want[i];
  return diff === 0;
}
// Unambiguous alphabet, rejection sampling => no modulo bias.
export function randomPassword(len = 14) {
  const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const lim = 256 - (256 % A.length);
  let out = '';
  while (out.length < len) for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) { if (b < lim && out.length < len) out += A[b % A.length]; }
  return out;
}
export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string' || pw.length < 10) return 'Password must be at least 10 characters';
  if (pw.length > 128) return 'Password is too long';
  if (username && pw.toLowerCase().includes(username.toLowerCase())) return 'Password must not contain your username';
  if (!(/[a-z]/i.test(pw) && /[0-9]/.test(pw)) && pw.length < 16) return 'Use letters and numbers (or a 16+ character passphrase)';
  return null;
}
