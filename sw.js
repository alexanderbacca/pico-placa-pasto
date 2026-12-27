// Service worker de Pico&Placa Pasto.
// Nombre de caché nuevo por versión: al cambiar el calendario se cambia el nombre.
const APP_CACHE_PREFIX = 'pico-placa-pasto-';
const CACHE_NAME = 'pico-placa-pasto-2026-12-v2-1';

const PRECACHE_URLS = [
  './',
  './index.html',
  './info.html',
  './styles.css',
  './engine.js',
  './calendar.js',
  './app.js',
  './manifest.json',
  './icons/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        PRECACHE_URLS.map((url) => cache.add(new Request(url, { cache: 'reload' })))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((name) => name.startsWith(APP_CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request, { ignoreSearch: request.mode === 'navigate' }).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }

        return fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => (request.mode === 'navigate' ? cache.match('./index.html') : Response.error()));
      })
    )
  );
});
