// Service Worker for Shnayim Mikra PWA
const CACHE_NAME = 'shnayim-mikra-cache-v28';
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
    // purge the stale dateless calendars response cached by older versions;
    // it froze the weekly parasha on the week it was first fetched
    caches.open('sm-api-cache-v1')
      .then((cache) => cache.keys().then((reqs) => Promise.all(
        reqs.filter((r) => r.url.includes('/api/calendars')).map((r) => cache.delete(r)))))
      .catch(() => {})
      .then(() => caches.keys()).then((keyList) => Promise.all(
      keyList.map((key) => {
        // keep the Sefaria API offline cache; drop old app caches
        if (key !== CACHE_NAME && key !== 'sm-api-cache-v1') return caches.delete(key);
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

  // Calendars API (weekly parasha): network only, never cache —
  // a cached response freezes the parasha on an old week
  if (url.pathname.includes('/api/calendars')) {
    event.respondWith(fetch(request));
    return;
  }

  // Sefaria texts: the page caches a slim copy (verses only) itself.
  // Caching the full response here too stored huge unused metadata.
  if (url.hostname.endsWith('sefaria.org')) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
    return;
  }

  // Other cross-origin (fonts/SDK): cache first, then network
  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response && response.ok) {
        const clone = response.clone();
        caches.open('sm-api-cache-v1').then((cache) => cache.put(request, clone));
      }
      return response;
    }))
  );
});
