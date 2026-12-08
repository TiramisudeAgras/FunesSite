// Keeps a copy of the site's own files, so it opens without internet.
// The network always comes first, so a new version shows up on the next visit.
// Packets and games are not here: they live in the browser's database.

const CACHE = 'funes-files';
const FILES = [
  './', 'index.html', 'style.css', 'icon.svg',
  'js/app.js', 'js/ui.js', 'js/db.js', 'js/data.js', 'js/game.js', 'js/text.js', 'js/answer.js',
  'js/views/about.js', 'js/views/archive.js', 'js/views/audience.js', 'js/views/editor.js', 'js/views/game.js', 'js/views/guide.js',
  'js/views/packet.js', 'js/views/practice.js', 'js/views/scoring.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(request, { ignoreSearch: true });
    try {
      // With a saved copy at hand, don't wait long on a bad connection.
      const fresh = await fetch(request.url, { cache: 'no-cache', signal: saved ? AbortSignal.timeout(4000) : undefined });
      if (fresh.ok) e.waitUntil(cache.put(request, fresh.clone()));
      return fresh.ok || !saved ? fresh : saved;
    } catch (error) {
      if (saved) return saved;
      throw error;
    }
  })());
});
