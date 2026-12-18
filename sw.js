// Офлайн-работа: сначала берём свежие файлы с сервера, а если сети/сервера нет — из кеша.
const CACHE = 'lernhelfer-v5';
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

// Напоминания: показать уведомление и открыть учёбу по нажатию
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Lernhelfer', {
    body: d.body || 'Пора повторить слова',
    icon: './icons/icon-192.png', badge: './icons/icon-192.png',
    tag: 'lernhelfer-daily', renotify: true, data: { url: d.url || './#study' }
  }));
  if (self.navigator && 'setAppBadge' in self.navigator && d.badge) self.navigator.setAppBadge(d.badge).catch(() => {});
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './#study', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.focus(); return c.navigate ? c.navigate(url) : null; }
    return self.clients.openWindow(url);
  }));
});
