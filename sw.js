const CACHE_NAME = 'chatspark-editorial-v3.2.0';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/editorial.css',
  './js/storage.js',
  './js/local-intel.js',
  './js/prompts.js',
  './js/llm.js',
  './js/app.js',
  './data/douyin-hot.json',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

function fetchWithTimeout(request, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only handle same-origin GET requests; never touch external LLM/weather/POI APIs
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Cache-first for static PNG icons
  if (url.pathname.endsWith('.png')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const fresh = await fetchWithTimeout(event.request, 5000).catch(() => null);
        if (fresh && fresh.status === 200) cache.put(event.request, fresh.clone());
        return fresh || Response.error();
      })()
    );
    return;
  }

  // Network-First for HTML, CSS, JS, JSON so updates appear immediately online, with instant offline fallback
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const fresh = await fetchWithTimeout(event.request, 3500);
        if (fresh && fresh.status === 200) {
          cache.put(event.request, fresh.clone());
          return fresh;
        }
      } catch {
        // Offline or slow timeout -> fall back to cache
      }
      let cached = await cache.match(event.request);
      if (!cached && event.request.mode === 'navigate') {
        cached = (await cache.match('./index.html')) || (await cache.match('./'));
      }
      return cached || Response.error();
    })()
  );
});
