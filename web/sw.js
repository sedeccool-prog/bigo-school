/* Bigo School — service worker du site web des écoles */
const CACHE = 'bigo-web-v1';
const PRECACHE = [
  '/web/',
  '/web/index.html',
  '/web/styles.css',
  '/web/app.js',
  '/web/manifest.webmanifest',
  '/web/assets/icon-192.png',
  '/web/assets/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/web/api/')) return;
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const fetchIt = fetch(e.request).then((res) => {
        if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
        }
        return res;
      }).catch(() => hit);
      return hit || fetchIt;
    })
  );
});
