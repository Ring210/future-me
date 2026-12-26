const CACHE = 'future-me-v7';
const ASSETS = ['./', './index.html', './hourglass.js', './jan.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './illustrations/studying.svg', './illustrations/learning.svg', './illustrations/exams.svg', './illustrations/book-lover.svg', './illustrations/thesis.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('future-me-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;

  // HTML and scripts: network first so both update together, cache fallback offline.
  const isPage = e.request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/');
  if (isPage || url.pathname.endsWith('.js')) {
    const key = isPage ? './index.html' : e.request;
    e.respondWith(
      fetch(e.request)
        .then((r) => {
          if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
          return r;
        })
        .catch(() => caches.match(key))
    );
    return;
  }

  // Other same-origin assets: stale-while-revalidate.
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
          return r;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
