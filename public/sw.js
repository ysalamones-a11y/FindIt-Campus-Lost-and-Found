
/* ==========================================
   FINDIT - SERVICE WORKER
   Network-first caching
   Offline image caching
   Automatic cache cleanup
   Offline support and background sync
========================================== */

importScripts('/queue.js');

// ==========================================
// CACHE CONFIGURATION
// ==========================================

const CACHE = 'findit-v5';
const IMAGE_CACHE = 'findit-images-v2';
const MAX_IMAGES = 100;

// Allow only this project's Supabase host.
// Verify this against your actual SUPABASE_URL.

const SUPABASE_HOST =
    'ielrzlrgvczbduskykft.supabase.co';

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
                        key !== CACHE &&
                        key !== IMAGE_CACHE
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
// CHECK PUBLIC SUPABASE IMAGES
// ==========================================

function isPublicStorageImage(request, url) {
    return (
        request.destination === 'image' &&
        url.protocol === 'https:' &&
        url.hostname === SUPABASE_HOST &&
        url.pathname.startsWith(
            '/storage/v1/object/public/'
        ) &&
        !url.searchParams.has('token')
    );
}

// ==========================================
// LIMIT IMAGE CACHE SIZE
// ==========================================

async function trimImageCache(cache) {
    const keys = await cache.keys();

    const excess = keys.length - MAX_IMAGES;

    if (excess <= 0) return;

    await Promise.all(
        keys
            .slice(0, excess)
            .map(key => cache.delete(key))
    );
}

// ==========================================
// OFFLINE IMAGE PLACEHOLDER
// ==========================================

function imagePlaceholder() {
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg"
             width="400"
             height="280"
             viewBox="0 0 400 280">

            <rect width="400"
                  height="280"
                  fill="#eef3f0"/>

            <rect x="165"
                  y="65"
                  width="70"
                  height="55"
                  rx="8"
                  fill="none"
                  stroke="#174f43"
                  stroke-width="3"/>

            <circle cx="185"
                    cy="82"
                    r="6"
                    fill="#174f43"/>

            <path d="M170 112 L190 93 L205 106
                     L218 92 L230 112"
                  fill="none"
                  stroke="#174f43"
                  stroke-width="3"/>

            <text x="200"
                  y="155"
                  text-anchor="middle"
                  font-family="Arial, sans-serif"
                  font-size="16"
                  fill="#174f43">
                Photo unavailable
            </text>

            <text x="200"
                  y="180"
                  text-anchor="middle"
                  font-family="Arial, sans-serif"
                  font-size="12"
                  fill="#64748b">
                Connect to the internet to view
            </text>

        </svg>
    `;

    return new Response(svg, {
        status: 200,
        headers: {
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'no-store'
        }
    });
}

// ==========================================
// OFFLINE IMAGE CACHE STRATEGY
// ==========================================

async function imageNetworkFirst(request) {
    let cache;

    try {
        cache = await caches.open(IMAGE_CACHE);

    } catch (error) {
        console.warn(
            '[FindIt] Image cache unavailable:',
            error
        );
    }

    try {
        let response;

        // Try a readable CORS response first.

        try {
            response = await fetch(request.url, {
                mode: 'cors',
                credentials: 'omit',
                cache: 'reload',
                redirect: 'error'
            });

        } catch (error) {
            console.warn(
                '[FindIt] CORS image fetch failed:',
                error
            );

            // Fall back to the original image request.

            response = await fetch(request, {
                cache: 'reload',
                credentials: 'omit'
            });
        }

        console.info(
            '[FindIt] Image response:',
            response.type,
            response.status
        );

        const contentType =
            response.headers.get('Content-Type') || '';

        // Cache only verified successful image responses.

        if (
            response.ok &&
            contentType.startsWith('image/')
        ) {
            if (cache) {
                try {
                    await cache.put(
                        request,
                        response.clone()
                    );

                    await trimImageCache(cache);

                    console.info(
                        '[FindIt] Image cached:',
                        request.url
                    );

                } catch (error) {
                    console.warn(
                        '[FindIt] Image caching failed:',
                        error
                    );
                }
            }

            return response;
        }

        // An opaque response cannot be checked for HTTP errors.
        // Display it online, but do not persist unverified content.

        if (response.type === 'opaque') {
            console.warn(
                '[FindIt] Opaque image displayed without caching'
            );

            return response;
        }

        // Do not keep serving deleted or inaccessible photos.

        if (
            [401, 403, 404, 410].includes(response.status)
        ) {
            if (cache) {
                await cache.delete(request).catch(() => {});
            }

            return imagePlaceholder();
        }

    } catch (error) {
        console.warn(
            '[FindIt] Image network unavailable:',
            error
        );
    }

    // Network unavailable.
    // Attempt to retrieve the previously cached image.

    if (cache) {
        try {
            const cached = await cache.match(request);

            if (cached) {
                console.info(
                    '[FindIt] Offline image cache hit:',
                    request.url
                );

                return cached;
            }

        } catch (error) {
            console.warn(
                '[FindIt] Saved image unavailable:',
                error
            );
        }
    }

    // No saved image exists.

    return imagePlaceholder();
}

// ==========================================
// HANDLE NETWORK REQUESTS
// ==========================================

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    // Never cache POST, PATCH or DELETE requests.

    if (request.method !== 'GET') {
        return;
    }

    // ======================================
    // SUPABASE PUBLIC ITEM PHOTOS
    // ======================================

    if (isPublicStorageImage(request, url)) {
        event.respondWith(
            imageNetworkFirst(request)
        );

        return;
    }

    // Ignore other external requests.

    if (url.origin !== self.location.origin) {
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

    // Do not cache authentication or other APIs.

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
