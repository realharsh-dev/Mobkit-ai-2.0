// MobKit AI service worker: keeps the study shell available offline.

const CACHE = 'mobkit-shell-v3';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './styles-notes.css',
  './styles-quiz.css',
  './styles-dashboard.css',
  './logo.svg',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './vendor/jspdf.umd.min.js',
  './js/ai-core.js',
  './js/api.js',
  './js/app.js',
  './js/chat.js',
  './js/dashboard.js',
  './js/gemini.js',
  './js/history.js',
  './js/key.js',
  './js/markdown.js',
  './js/notes.js',
  './js/pdf.js',
  './js/profile.js',
  './js/quiz.js',
  './js/store.js',
  './js/ui.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html'))),
    );
    return;
  }

  // Network-first for same-origin files so updates are picked up as soon as
  // the device is online; the cache keeps the study shell usable offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => cached || caches.match('./index.html')),
      ),
  );
});
