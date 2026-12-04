const CACHE_NAME = 'vzladolar-web-v1.2.4';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/apple-touch-icon.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon.svg',
  './src/main.js',
  './src/core/rates.js',
  './src/core/calculator.js',
  './src/core/stdcalc.js',
  './src/core/themes.js',
  './src/core/textSize.js',
  './src/core/profiles.js',
  './src/ui/styles.css'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Peticiones a APIs externas (BCV, Binance/CriptoYa): siempre red sin caché
  if (url.origin !== self.location.origin) {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(
        () =>
          new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          })
      )
    );
    return;
  }

  // Archivos locales de la PWA: red primero con respaldo inmediato en caché offline
  // (así iPhone recibe cambios nuevos automáticamente apenas hay internet y funciona 100% offline)
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
