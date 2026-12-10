// Service worker: makes the app work offline and load instantly.
const VERSION = 'hibi-v4';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/store.js',
  'js/gamify.js',
  'js/ui.js',
  'js/db.js',
  'js/lessons.js',
  'js/data/kana.js',
  'js/views/home.js',
  'js/views/kana.js',
  'js/views/practice.js',
  'js/views/materials.js',
  'js/views/progress.js',
  'js/views/settings.js',
  'js/cards.js',
  'js/overlay.js',
  'js/garden.js',
  'js/quests.js',
  'js/homework.js',
  'js/sync.js',
  'js/strokes.js',
  'js/data/vocab.js',
  'js/data/kanji.js',
  'js/data/reading.js',
  'js/views/study.js',
  'js/views/vocab.js',
  'js/views/kanji.js',
  'js/views/reading.js',
  'js/views/speak.js',
  'js/views/speed.js',
  'js/views/homework.js',
  'css/features/vocab.css',
  'css/features/kanji.css',
  'css/features/reading.css',
  'css/features/speak.css',
  'css/features/speed.css',
  'css/features/homework.css',
  'css/features/quests.css',
  'css/features/garden.css',
  'css/features/sync.css',
  'css/features/strokes.css',
  'css/features/kanaguide.css',
  'js/kanaguide.js',
  'js/kanawords.js',
  'js/data/kana-extras-h.js',
  'js/data/kana-extras-k.js',
  'css/features/pdfcards.css',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', e => {
  // cache:'reload' bypasses the HTTP cache so a fresh deploy never precaches stale module versions.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'hibi-cdn').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Fonts, PDF viewer and stroke-order data (KanjiVG) from CDNs: versioned URLs, so cache-first is safe.
  if (/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/.test(url.host)) {
    e.respondWith(caches.open('hibi-cdn').then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;

  // Teacher materials synced via the repo: prefer fresh, fall back to cache offline.
  if (url.pathname.includes('/materials/')) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) caches.open(VERSION).then(c => c.put(req, res.clone()));
      return res;
    }).catch(() => caches.match(req)));
    return;
  }

  // App files: serve from cache instantly, refresh the cache in the background.
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    // Revalidate with the server so the background refresh cannot re-store an HTTP-cached old copy.
    const fresh = fetch(req.mode === 'navigate' ? req : new Request(req, { cache: 'no-cache' })).then(res => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(fresh); return hit; }
    const res = await fresh;
    return res || (req.mode === 'navigate' ? c.match('index.html') : Response.error());
  }));
});
