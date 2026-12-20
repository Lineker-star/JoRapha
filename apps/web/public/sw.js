// JoRapha service worker. It caches ONLY public, identical-for-everyone files: the built JavaScript and CSS
// (/_next/static), icons, images, iPhone startup images and the two offline pages. It never caches pages, API
// answers or anything from Supabase, because those can hold personal or health data (CLAUDE.md). When a page cannot
// be reached offline, the offline page of the same language is shown instead.
const VERSION = 'jorapha-shell-v4';
const OFFLINE_PAGES = ['/fr/offline', '/en/offline'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      // Without cookies: the copy kept on the phone must be the same for everyone, with no roles and no counts.
      .then((cache) =>
        cache.addAll(
          OFFLINE_PAGES.map((p) => new Request(p, { credentials: 'omit', cache: 'reload' })),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isPublicAsset(url) {
  return (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/_next/static/') ||
      url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/images/') ||
      url.pathname.startsWith('/splash/'))
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    // Pages always come from the network (they may be personal); offline, the offline page in the same language.
    event.respondWith(
      fetch(request).catch(async () => {
        const page = url.pathname.startsWith('/en') ? '/en/offline' : '/fr/offline';
        return (await caches.match(page)) ?? Response.error();
      }),
    );
    return;
  }

  if (isPublicAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
  // Everything else (pages' data, Supabase, other sites) goes straight to the network, never to the cache.
});
