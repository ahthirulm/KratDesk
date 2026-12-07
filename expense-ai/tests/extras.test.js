import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, b64u, unb64u } from '../server/push.js';
import { parseCsv, detectColumns, normalizeRows, parseAmount, parseDate } from '../public/js/csv.js';

const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const te = new TextEncoder();
async function hkdf(salt, ikm, info, len) { const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8)); }

test('web push payload decrypts as the browser would (RFC 8291)', async () => {
  const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)); const auth = crypto.getRandomValues(new Uint8Array(16));
  const body = await encryptPayload({ p256dh: b64u(uaPub), auth: b64u(auth) }, JSON.stringify({ title: 'Hi ✓' }));
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  assert.equal(idlen, 65); assert.equal(new DataView(body.buffer, body.byteOffset).getUint32(16), 4096);
  const as = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: as }, ua.privateKey, 256));
  const prk = await hkdf(auth, secret, cat(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, prk, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(salt, prk, te.encode('Content-Encoding: nonce\0'), 12) }, key, ct));
  assert.equal(pt.at(-1), 2); assert.equal(JSON.parse(new TextDecoder().decode(pt.slice(0, -1))).title, 'Hi ✓');
});
test('b64u round trip', () => assert.deepEqual([...unb64u(b64u(new Uint8Array([251, 255, 0, 1])))], [251, 255, 0, 1]));

test('csv: quoted fields, delimiters, amounts, dates', () => {
  const rows = parseCsv('Date;Details;Debit;Credit\n05/12/2026;"Keells; Super";1,250.50;\n06/12/2026;Salary;;150000.00\n');
  assert.equal(rows[1][1], 'Keells; Super');
  const map = detectColumns(rows[0]); assert.deepEqual([map.date, map.title, map.debit, map.credit, map.amount], [0, 1, 2, 3, -1]);
  const { rows: n, skipped } = normalizeRows(rows.slice(1), map);
  assert.equal(skipped, 0); assert.deepEqual(n.map((r) => [r.date, r.amount, r.kind]), [['2026-12-05', 1250.5, 'expense'], ['2026-12-06', 150000, 'income']]);
  assert.equal(parseAmount('(1,200.00)'), -1200); assert.equal(parseAmount('1.234,50'), 1234.5); assert.equal(parseDate('12/31/2026', false), '2026-12-31'); assert.equal(parseDate('31/12/2026'), '2026-12-31');
});
test('csv: single signed amount column + invert', () => {
  const rows = parseCsv('Posting Date,Description,Amount\n2026-12-01,Coffee,-4.50\n2026-12-02,Refund,10');
  const map = detectColumns(rows[0]); assert.equal(map.amount, 2);
  assert.deepEqual(normalizeRows(rows.slice(1), map).rows.map((r) => r.kind), ['expense', 'income']);
  assert.deepEqual(normalizeRows(rows.slice(1), map, { invert: true }).rows.map((r) => r.kind), ['income', 'expense']);
});
