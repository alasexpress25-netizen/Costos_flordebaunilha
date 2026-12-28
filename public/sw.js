/* Flor de Baunilha — Service Worker (static assets only) */
const CACHE_NAME = 'flor-calculadora-static-v1';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

const STATIC_EXT_PATTERN = /\.(?:js|mjs|css|png|jpg|jpeg|svg|webp|ico|woff|woff2|webmanifest)$/i;

function shouldBypassCache(url, request) {
  if (request.method !== 'GET') return true;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;

  // Never cache Supabase calls (auth, REST, functions, storage, realtime)
  const host = url.hostname.toLowerCase();
  if (
    host.includes('supabase.co') ||
    host.includes('supabase.in') ||
    host.includes('supabase.net')
  ) {
    return true;
  }

  // Never cache API/auth/data endpoints
  const path = url.pathname.toLowerCase();
  if (
    path.includes('/auth/') ||
    path.includes('/rest/') ||
    path.includes('/functions/') ||
    path.includes('/storage/') ||
    path.includes('/realtime/') ||
    path.includes('/api/')
  ) {
    return true;
  }

  // Never cache cross-origin responses (only this app's own static files)
  if (url.origin !== self.location.origin) {
    return true;
  }

  return false;
}

self.addEventListener('install', (event) => {
  // Do NOT call skipWaiting() automatically — wait for user confirmation in the UI
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .catch(() => {
        // Silently ignore individual precache misses during install
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('flor-calculadora-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (shouldBypassCache(url, request)) {
    return;
  }

  const accept = request.headers.get('accept') || '';
  const isHtmlRequest = request.mode === 'navigate' || accept.includes('text/html');

  // Network-first for HTML so users never get stuck on an outdated version
  if (isHtmlRequest) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./')))
    );
    return;
  }

  // Only cache static files belonging to the app itself
  if (!STATIC_EXT_PATTERN.test(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
