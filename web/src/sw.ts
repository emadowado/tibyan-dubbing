/// <reference lib="webworker" />
// Tibyan service worker (prompt §2.1). Design decision on "never caches /api/*":
//  - this worker has NO route for /api/* at all: every API call (incl. /api/maajem, /api/admin, any POST) goes to the network untouched;
//  - lecture metadata, «الزبدة», transcripts and captions are written to Cache Storage `tibyan-offline-v1` only by the app, when the
//    user taps "save for offline" (lib/offline.ts), and read back by the app (getJson → savedResponse), not by this worker;
//  - this worker precaches the app shell, serves saved audio/poster from that cache with HTTP Range support, and runtime-caches
//    only static same-origin assets (fonts, brand, example media posters) stale-while-revalidate.
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { StaleWhileRevalidate } from 'workbox-strategies'
import { createPartialResponse } from 'workbox-range-requests'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision: string | null }> }

const SAVED = 'tibyan-offline-v1'

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// App shell for every page navigation; files with an extension and /api are never rewritten.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//, /\/[^/?]+\.[a-z0-9]+$/i] }))

// Saved lecture audio / poster: serve from the saved cache (with Range) when present, otherwise the network.
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.origin === self.location.origin && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/assets/'),
  async ({ request }) => {
    const cache = await caches.open(SAVED)
    const hit = await cache.match(request.url)
    if (hit) return request.headers.has('range') ? createPartialResponse(request, hit) : hit
    return fetch(request)
  },
)

// Fonts / brand / images: stale-while-revalidate.
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.origin === self.location.origin && !url.pathname.startsWith('/api/') && /\.(woff2?|png|svg|jpe?g|webp|avif)$/i.test(url.pathname),
  new StaleWhileRevalidate({ cacheName: 'tibyan-static-v1' }),
)

self.addEventListener('message', (e) => { if (e.data?.type === 'SKIP_WAITING') void self.skipWaiting() })
