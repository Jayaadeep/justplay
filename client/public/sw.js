const CACHE = 'just-play-v2';
const MAX_ENTRIES = 60;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/']))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      ),
  );
  self.clients.claim();
});

async function trimCache(cache) {
  const keys = await cache.keys();
  const now = Date.now();
  const stale = [];
  for (const req of keys) {
    const res = await cache.match(req);
    const cachedAt = Number(res?.headers?.get('x-sw-cached-at') || 0);
    if (cachedAt && now - cachedAt > MAX_AGE_MS) stale.push(req);
  }
  await Promise.all(stale.map((req) => cache.delete(req)));
  const remaining = await cache.keys();
  if (remaining.length > MAX_ENTRIES) {
    await Promise.all(
      remaining.slice(0, remaining.length - MAX_ENTRIES).map((req) => cache.delete(req)),
    );
  }
}

async function putWithTimestamp(cache, request, response) {
  const headers = new Headers(response.headers);
  headers.set('x-sw-cached-at', String(Date.now()));
  const stamped = new Response(await response.clone().arrayBuffer(), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  await cache.put(request, stamped);
  await trimCache(cache);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname.startsWith('/uploads/') ||
    /\.(mp4|webm|mov)$/i.test(url.pathname)
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) {
            const cache = await caches.open(CACHE);
            putWithTimestamp(cache, '/', response).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then(async (response) => {
          const contentType = response.headers.get('content-type') || '';
          if (response.ok && !contentType.startsWith('video/')) {
            const cache = await caches.open(CACHE);
            putWithTimestamp(cache, request, response).catch(() => {});
          }
          return response;
        }),
    ),
  );
});
