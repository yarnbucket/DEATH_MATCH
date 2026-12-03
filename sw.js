const CACHE_PREFIX = 'death-trails-';
const CACHE_NAME = 'death-trails-v4-pwa-010-cache-isolation1';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-32.png',
  './icons/apple-touch-icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './audio/welcome.mp3',
  './audio/zombie-groan.mp3',
  './audio/undertaker-bell-sound-effect.mp3'
];

const SCOPE = new URL(self.registration.scope);
const INDEX_URL = new URL('./index.html', SCOPE).href;
function inAppScope(url) {
  return url.origin === SCOPE.origin && url.pathname.startsWith(SCOPE.pathname);
}
function matchOwn(request, options) {
  return caches.open(CACHE_NAME).then(cache => cache.match(request, options));
}
function storeOwn(event, request, response) {
  const copy = response.clone();
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)).catch(() => {}));
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache => cache.addAll(APP_SHELL))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

const FONT_ORIGINS = new Set(['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (inAppScope(url)) {
    if (request.mode === 'navigate') {
      event.respondWith(fetch(request).then(response => {
        if (response.ok) storeOwn(event, request, response);
        return response;
      }).catch(async () => (await matchOwn(request)) || (await matchOwn(INDEX_URL)) || Response.error()));
    } else {
      event.respondWith(matchOwn(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) storeOwn(event, request, response);
        return response;
      })).catch(() => Response.error()));
    }
    return;
  }
  // Retain stale-while-revalidate for the Google Fonts resources used by this app,
  // but never intercept sibling PWAs, other external URLs, or external navigation.
  if (request.mode === 'navigate' || !FONT_ORIGINS.has(url.origin)) return;
  event.respondWith(matchOwn(request).then(cached => {
    const network = fetch(request).then(response => {
      if (response && (response.ok || response.type === 'opaque')) storeOwn(event, request, response);
      return response;
    }).catch(() => cached || Response.error());
    event.waitUntil(network.then(() => {}));
    return cached || network;
  }));
});
