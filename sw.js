// Офлайн-работа: сначала берём свежие файлы с сервера, а если сети/сервера нет — из кеша.
const CACHE = 'lernhelfer-v3';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // перевод и Gemini — только через сеть
  const heavy = /\/vendor\/|\/data\/nouns\.json$/.test(url.pathname); // большие библиотеки не меняются — из кеша
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    if (heavy) {
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req); if (res.ok) cache.put(req, res.clone()); return res;
    }
    try {
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req);
      if (hit) return hit;
      throw err;
    }
  }));
});
