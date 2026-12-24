const CACHE_NAME = 'poetic-china-assets-v1';

function isCacheableAssetUrl(url) {
  if (url.origin !== self.location.origin) return false;
  return url.pathname.includes('/audio/') || url.pathname.includes('/images/scenes/');
}

async function createRangeResponse(cachedResponse, rangeHeader) {
  const match = /bytes=(\d*)-(\d*)/i.exec(rangeHeader);
  if (!match) return cachedResponse;

  const buffer = await cachedResponse.arrayBuffer();
  const total = buffer.byteLength;
  let start = match[1] ? parseInt(match[1], 10) : 0;
  let end = match[2] ? parseInt(match[2], 10) : total - 1;

  if (Number.isNaN(start)) start = 0;
  if (Number.isNaN(end) || end >= total) end = total - 1;

  if (start > end || start >= total) {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${total}`,
      },
    });
  }

  const sliced = buffer.slice(start, end + 1);
  const headers = new Headers(cachedResponse.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
  headers.set('Content-Length', String(sliced.byteLength));
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'audio/mpeg');
  }

  return new Response(sliced, {
    status: 206,
    statusText: 'Partial Content',
    headers,
  });
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('poetic-china-assets-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (!isCacheableAssetUrl(url)) return;

  const rangeHeader = req.headers.get('range');
  const cacheKey = url.href;

  event.respondWith(
    (async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(cacheKey);
        if (cached) {
          if (rangeHeader) {
            return await createRangeResponse(cached, rangeHeader);
          }
          return cached;
        }

        const networkResponse = await fetch(req);
        if (!rangeHeader && networkResponse && networkResponse.status === 200) {
          cache.put(cacheKey, networkResponse.clone()).catch(() => {});
        }
        return networkResponse;
      } catch {
        return fetch(req);
      }
    })(),
  );
});
