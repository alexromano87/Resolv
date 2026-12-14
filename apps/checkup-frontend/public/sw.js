/* Service worker Resolv (checkup).
 * Obiettivo: installabilità come app + apertura veloce + pagina offline.
 * NON mette mai in cache le chiamate API né contenuti autenticati: i dati
 * arrivano sempre dalla rete. In cache solo gli asset statici con hash. */
const PREFIX = 'resolv-checkup-';
const VERSION = 'resolv-checkup-v1';
const ASSETS = VERSION + '-assets';
const OFFLINE_URL = '/checkup/offline.html';
const PRECACHE = [OFFLINE_URL, '/checkup/pwa-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api')) return; // mai cache sull'API

  // Navigazioni: sempre rete; se offline, pagina di cortesia.
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Asset con hash (immutabili): cache-first.
  if (url.pathname.startsWith('/checkup/assets/')) {
    event.respondWith(
      caches.open(ASSETS).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
  }
});
