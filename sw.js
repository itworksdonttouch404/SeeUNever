// Offline support: cache the app shell on install, serve cache first, then network.
const CACHE = 'seeunever-v11';
const SHELL = [
  './',
  './index.html',
  './theme.css',
  './seeunever.js',
  './logic.js',
  './storage.js',
  './icons.js',
  './manifest.json',
  './icon.svg',
  './fonts/newsreader-normal-400.woff2',
  './fonts/newsreader-italic-400.woff2',
  './fonts/schibsted-grotesk-normal-400.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && new URL(e.request.url).origin === self.location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
