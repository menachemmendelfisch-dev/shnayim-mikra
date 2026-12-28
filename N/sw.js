// Service Worker for Shnayim Mikra PWA
const CACHE_NAME = 'shnayim-mikra-cache-v62';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/fonts.css?v=5',
  '/manifest.json',
  '/robots.txt',
  '/sitemap.xml',
  '/%D7%9C%D7%95%D7%92%D7%95%20%D7%A9%D7%A0%D7%99%D7%9D%20%D7%9E%D7%A7%D7%A8%D7%90.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .catch((err) => console.error('core cache failed', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keyList) => Promise.all(
      keyList.map((key) => {
        // keep the bundled-texts offline cache; drop old app/API caches
        if (key !== CACHE_NAME && key !== 'sm-texts-v1') return caches.delete(key);
      })
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Navigation: network first, fall back to cached app shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }).catch(async () =>
        (await caches.match(request)) ||
        (await caches.match('/index.html')) ||
        (await caches.match('/')))
    );
    return;
  }

  // Manifest: network only, never cache — a stale cached manifest froze
  // the installed PWA start_url on a deleted page (404 on launch)
  if (url.origin === self.location.origin && url.pathname === '/manifest.json') {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Bundled texts: the page manages its own dedicated cache (sm-texts-v1);
  // don't duplicate them into the app cache
  if (url.origin === self.location.origin && url.pathname.startsWith('/texts/')) return;

  // Same-origin assets (incl. fonts.css): stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request).then((response) => {
          if (response && response.ok) cache.put(request, response.clone());
          return response;
        }).catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  // Other cross-origin (fonts/SDK): cache first, then network
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response && response.ok) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
      }
      return response;
    }))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate(url); return c.focus(); } }
    return clients.openWindow(url);
  }));
});
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'weekly-reminder') {
    // No push server: the page checks progress/reminder settings on open;
    // this only wakes an open client if one exists.
    event.waitUntil(clients.matchAll({ type: 'window' }).then((list) => {
      list.forEach((c) => c.postMessage({ type: 'check-reminder' }));
    }));
  }
});
