const CACHE = 'khandan-v3';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'data/vocab.js', 'data/verbs.js', 'data/starters.js', 'data/shers.js',
  'icons/icon-192.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (e.request.method !== 'GET' || u.pathname.includes('/api/') || (u.origin !== location.origin && !isFont)) return;
  const save = r => {
    if (r.ok || r.type === 'opaque') {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return r;
  };
  e.respondWith(
    isFont
      ? caches.match(e.request).then(hit => hit || fetch(e.request).then(save))
      : fetch(e.request).then(save).catch(() => caches.match(e.request))
  );
});
