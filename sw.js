const CACHE_NAME = 'chatspark-editorial-v3.0.0';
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

function fetchWithTimeout(request, timeoutMs = 6000) {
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

  // Network-First for Douyin hotspots JSON so users always see latest scheduled update when online
  if (url.pathname.endsWith('/data/douyin-hot.json')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const fresh = await fetchWithTimeout(event.request, 5000);
          if (fresh && fresh.status === 200) {
            cache.put('./data/douyin-hot.json', fresh.clone());
            return fresh;
          }
        } catch {
          // Fall back to cache
        }
        return (await cache.match('./data/douyin-hot.json')) || Response.error();
      })()
    );
    return;
  }

  // Stale-While-Revalidate for app shell
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      let cached = await cache.match(event.request);
      if (!cached && event.request.mode === 'navigate') {
        cached = (await cache.match('./index.html')) || (await cache.match('./'));
      }

      const networkRefresh = fetchWithTimeout(event.request, 6000)
        .then((response) => {
          if (response && response.status === 200) {
            cache.put(event.request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkRefresh);
        return cached;
      }

      const fresh = await networkRefresh;
      if (fresh) return fresh;

      if (event.request.mode === 'navigate') {
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
      return Response.error();
    })()
  );
});
