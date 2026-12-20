
/* ==========================================
   FINDIT - SERVICE WORKER
   Network-first caching
   Automatic cache cleanup
   Offline support and background sync
========================================== */

importScripts('/queue.js');

const CACHE = 'findit-v2';

const STATIC = [
    '/',
    '/index.html',
    '/style.css',
    '/app.js',
    '/api.js',
    '/queue.js',
    '/modules/browse.js',
    '/modules/post.js',
    '/manifest.webmanifest',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/maskable-512.png'
];

// ==========================================
// INSTALL SERVICE WORKER
// ==========================================

self.addEventListener('install', event => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(CACHE);

            await cache.addAll(
                STATIC.map(path =>
                    new Request(path, {
                        cache: 'reload'
                    })
                )
            );

            await self.skipWaiting();
        })()
    );
});

// ==========================================
// ACTIVATE AND REMOVE OLD CACHES
// ==========================================

self.addEventListener('activate', event => {
    event.waitUntil(
        (async () => {
            const keys = await caches.keys();

            await Promise.all(
                keys
                    .filter(key =>
                        key.startsWith('findit-') &&
                        key !== CACHE
                    )
                    .map(key => caches.delete(key))
            );

            await self.clients.claim();
        })()
    );
});

// ==========================================
// NETWORK-FIRST CACHE STRATEGY
// ==========================================

async function networkFirst(request, fallback = null) {
    const cache = await caches.open(CACHE);

    try {
        const response = await fetch(request, {
            cache: 'no-cache'
        });

        if (response.ok) {
            try {
                await cache.put(
                    request,
                    response.clone()
                );
            } catch (error) {
                console.warn(
                    'FindIt cache update failed:',
                    error
                );
            }
        }

        return response;

    } catch (error) {
        const cached = await cache.match(request);

        if (cached) {
            return cached;
        }

        if (fallback) {
            const saved = await cache.match(fallback);

            if (saved) {
                return saved;
            }
        }

        throw error;
    }
}

// ==========================================
// HANDLE NETWORK REQUESTS
// ==========================================

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    // Ignore external requests and non-GET requests

    if (
        url.origin !== self.location.origin ||
        request.method !== 'GET'
    ) {
        return;
    }

    // ======================================
    // ITEMS API - OFFLINE LIST SUPPORT
    // ======================================

    const isItemsRequest =
        url.pathname === '/api/index' &&
        url.searchParams.get('action') === 'items';

    if (isItemsRequest) {
        event.respondWith(
            (async () => {
                try {
                    return await networkFirst(request);

                } catch {
                    return new Response(
                        JSON.stringify({
                            error: 'No saved item list yet.'
                        }),
                        {
                            status: 503,
                            headers: {
                                'Content-Type':
                                    'application/json'
                            }
                        }
                    );
                }
            })()
        );

        return;
    }

    // Do not cache other API requests

    if (url.pathname.startsWith('/api/')) {
        return;
    }

    // ======================================
    // HTML NAVIGATION
    // ======================================

    if (request.mode === 'navigate') {
        event.respondWith(
            networkFirst(request, '/')
        );

        return;
    }

    // ======================================
    // JAVASCRIPT, CSS AND STATIC FILES
    // ======================================

    if (STATIC.includes(url.pathname)) {
        event.respondWith(
            networkFirst(request, url.pathname)
        );
    }
});

// ==========================================
// OFFLINE POST SYNCHRONIZATION
// ==========================================

async function sync() {
    try {
        await self.FindItQueue.flush();

    } finally {
        const clients = await self.clients.matchAll({
            type: 'window',
            includeUncontrolled: true
        });

        clients.forEach(client => {
            client.postMessage({
                type: 'queue-updated'
            });
        });
    }
}

// ==========================================
// BACKGROUND SYNC
// ==========================================

self.addEventListener('sync', event => {
    if (event.tag === 'findit-posts') {
        event.waitUntil(sync());
    }
});

// ==========================================
// SERVICE WORKER MESSAGES
// ==========================================

self.addEventListener('message', event => {
    if (event.data?.type === 'flush') {
        event.waitUntil(
            sync().catch(() => {})
        );
    }

    if (event.data?.type === 'SKIP_WAITING') {
        event.waitUntil(
            self.skipWaiting()
        );
    }
});
