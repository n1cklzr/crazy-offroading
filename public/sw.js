// Lets the installed game open without a connection. Online, the newest version always wins.
const CACHE = 'offroad-beasts';
const FILES = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'favicon-48.png'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok) e.waitUntil(cache.put(e.request, fresh.clone()));
      return fresh;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
