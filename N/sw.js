// Service Worker for Shnayim Mikra PWA
const CACHE_NAME = 'shnayim-mikra-cache-v106';
const SW_VERSION = 106; // keep in sync with SITE_VERSION in index.html AND N/version.json
const TEXTS_CACHE = 'sm-texts-v1';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/fonts.css?v=6',
  '/manifest.json',
  '/robots.txt',
  '/sitemap.xml',
  '/%D7%9C%D7%95%D7%92%D7%95%20%D7%A9%D7%A0%D7%99%D7%9D%20%D7%9E%D7%A7%D7%A8%D7%90.png'
];

async function precacheCore() {
  const cache = await caches.open(CACHE_NAME);
  // Cache each asset independently: one failure must not lose the shell.
  await Promise.allSettled(CORE_ASSETS.map(async (asset) => {
    const response = await fetch(asset, { cache: 'no-cache', credentials: 'same-origin' });
    if (response && response.ok) await cache.put(asset, response);
  }));
}

self.addEventListener('install', (event) => {
  // skipWaiting only after precaching, so activation never deletes the
  // previous shell before the new one is safely stored.
  event.waitUntil(precacheCore().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keyList = await caches.keys();
    await Promise.all(keyList.map((key) => {
      // keep the bundled-texts offline cache; drop old app/API caches
      if (key !== CACHE_NAME && key !== TEXTS_CACHE) return caches.delete(key);
    }));
    await self.clients.claim();
    const list = await self.clients.matchAll({ type: 'window' });
    list.forEach((c) => c.postMessage({ type: 'sw-activated', version: SW_VERSION }));
  })());
});

// Page asks which version this worker is, so it only offers an update
// when this worker is genuinely newer than the page now running.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ type: 'sw-version', version: SW_VERSION });
  }
});

function offlineFallback() {
  return new Response('<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>שנים מקרא</title><body style="font-family:sans-serif;text-align:center;padding:40px"><h1>שנים מקרא ואחד תרגום</h1><p>אין חיבור לאינטרנט והאתר עדיין לא נשמר במכשיר. פתחו את האתר פעם אחת עם אינטרנט, ואז הוא יעבוד גם באופליין.</p></body></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Navigation: network first, fall back to cached app shell offline.
  // Successful navigations refresh the cached shell, so it self-heals
  // even if precaching was interrupted.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        // Time-bound the network: a stalled connection on refresh must
        // fall back to the cached shell, not load forever.
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 8000);
        let response;
        try {
          response = await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin', signal: ctl.signal });
        } finally { clearTimeout(timer); }
        if (response && response.ok && url.origin === self.location.origin) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put('/index.html', response.clone());
          await cache.put('/', response.clone());
        }
        return response;
      } catch (err) {
        return (await caches.match(request, { ignoreSearch: true })) ||
          (await caches.match('/index.html')) ||
          (await caches.match('/')) ||
          offlineFallback();
      }
    })());
    return;
  }

  // Manifest: network first, cached copy offline (never reject)
  if (url.origin === self.location.origin && url.pathname === '/manifest.json') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(async () =>
        (await caches.match('/manifest.json')) ||
        new Response('{}', { headers: { 'Content-Type': 'application/json' } }))
    );
    return;
  }

  // Version file: never cache — the page polls it to detect updates.
  if (url.origin === self.location.origin && url.pathname === '/version.json') return;

  // Bundled texts: the page manages its own dedicated cache (sm-texts-v1);
  // don't duplicate them into the app cache
  if (url.origin === self.location.origin && url.pathname.startsWith('/texts/')) return;

  // Same-origin assets (incl. fonts.css): stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      const network = fetch(request).then(async (response) => {
        if (response && response.ok) await cache.put(request, response.clone());
        return response;
      }).catch(() => cached || new Response('', { status: 504, statusText: 'Offline' }));
      return cached || network;
    })());
    return;
  }

  // Other cross-origin (fonts/SDK): cache first, then network
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (err) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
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
