// Single-file Pages worker: API + embedded static assets (no separate asset upload needed).
import { handle } from './router.js';
import ASSETS from './assets.gen.js';

const SEC = {
  'x-robots-tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate',
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'cache-control': 'no-cache',
};

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) return handle(request, env);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const a = ASSETS[pathname === '/' ? '/index.html' : pathname];
    if (!a) return new Response('Not found', { status: 404, headers: { ...SEC, 'content-type': 'text/plain' } });
    return new Response(request.method === 'HEAD' ? null : a.b64 ? Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0)) : a.body, { headers: { ...SEC, 'content-type': a.type, ...(/^\/js\/c-[A-Za-z0-9_-]+\.js$/.test(pathname) ? { 'cache-control': 'public, max-age=31536000, immutable' } : {}) } });
  },
};
