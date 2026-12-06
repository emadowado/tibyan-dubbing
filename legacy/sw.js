// App shell only. Never touches /api/*, non-GET, or cross-origin (CDNs, Google Translate).
const CACHE = 'tibyan-shell-v2';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/assets/icons/icon.svg',
  '/assets/icons/icon-192.png', '/assets/icons/icon-512.png',
  '/assets/images/media_1788728833365.png', '/assets/images/media_1788728815287.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => {
      if (r.ok && (url.pathname === '/' || url.pathname === '/index.html')) { const c = r.clone(); caches.open(CACHE).then((x) => x.put('/index.html', c)); }
      return r;
    }).catch(() => caches.match('/index.html')));
    return;
  }
  if (SHELL.includes(url.pathname)) e.respondWith(caches.match(req).then((m) => m || fetch(req)));
});
