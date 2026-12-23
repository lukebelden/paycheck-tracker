// Offline support: serve the app from cache when there is no connection,
// but always try the network first so updates show up right away.
const CACHE = 'paycheck-v22';
const FILES = ['./', 'index.html', 'style.css?v=21', 'app.js?v=21', 'manifest.webmanifest', 'icon.svg', 'cash.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // never touch GitHub API calls
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache' }) // always check GitHub for a newer copy, so pages and scripts never mismatch
      .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
