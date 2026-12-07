// Offline-capable app shell. Pre-caching is tolerant: one missing file must never kill the install. PRIVACY: only static files are cached; /api/* is never stored or intercepted.
const CACHE = 'sw-shell-v4';
const SHELL = ['/', '/styles.css', '/js/main.js', '/icon.svg', '/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return; // network only
  // hashed code chunks never change: serve from cache instantly, fetch once
  if (/^\/js\/c-[A-Za-z0-9_-]+\.js$/.test(u.pathname)) { e.respondWith(caches.match(r).then((m) => m || fetch(r).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)); } return res; }))); return; }
  // everything else: network-first so updates arrive immediately; cache is the offline fallback
  e.respondWith(fetch(r).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r).then((m) => m || (r.mode === 'navigate' ? caches.match('/') : Response.error()))));
});

self.addEventListener('notificationclick', (e) => { e.notification.close(); const u = (e.notification.data && e.notification.data.url) || '/#/bills'; e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => { const c = cs[0]; return c ? (c.navigate(u), c.focus()) : self.clients.openWindow(u); })); });

// Web Push: payload is JSON {title, body, url, tag}. Always show something (userVisibleOnly).
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { /* plain text */ }
  e.waitUntil(self.registration.showNotification(String(d.title || 'SpendWise').slice(0, 100), { body: String(d.body || '').slice(0, 300), icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag || 'spendwise', data: { url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/#/inbox' } }));
});
