// sw.js - DocSafe v4.5.4 (medbasha)
const CACHE_NAME = 'docsafe-v4-5-4';
const SHARE_CACHE = 'docsafe-share';

const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.json',
    './icon.svg',
    './icon-192.png',
    './icon-512.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return Promise.allSettled(
                ASSETS_TO_CACHE.map((url) => cache.add(url))
            );
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames
                    .filter((name) => name !== CACHE_NAME && name !== SHARE_CACHE)
                    .map((name) => caches.delete(name))
            );
        })
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);

    // Captura de Web Share Target (archivos, texto o URL enviados desde otra app)
    if (
        url.origin === self.location.origin &&
        request.method === 'POST' &&
        (url.pathname.endsWith('/index.html') || url.searchParams.has('share-target'))
    ) {
        event.respondWith(handleShareTarget(request));
        return;
    }

    // Solo interceptar peticiones GET del mismo origen para caché de la app
    if (request.method !== 'GET' || url.origin !== self.location.origin) {
        return;
    }

    // Navegación / HTML: Network-first con fallback a caché offline
    if (request.mode === 'navigate' || url.pathname.endsWith('.html')) {
        event.respondWith(
            fetch(request)
                .then((networkResponse) => {
                    if (networkResponse && networkResponse.ok) {
                        const copy = networkResponse.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
                    }
                    return networkResponse;
                })
                .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./')))
        );
        return;
    }

    // Recursos estáticos locales (manifest, iconos, etc.): Cache-first con respaldo de red
    event.respondWith(
        caches.match(request).then((cachedResponse) => {
            if (cachedResponse) {
                return cachedResponse;
            }
            return fetch(request).then((networkResponse) => {
                if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
                    const copy = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                }
                return networkResponse;
            });
        })
    );
});

async function handleShareTarget(request) {
    const scopeUrl = (self.registration && self.registration.scope) || './';
    const targetRedirect = new URL('./?shared=1', scopeUrl).href;
    const fallbackRedirect = new URL('./', scopeUrl).href;

    try {
        const formData = await request.formData();
        const sharedFile = formData.get('file') || formData.get('files') || formData.get('media');
        const title = (formData.get('title') || '').toString().trim();
        const text = (formData.get('text') || '').toString().trim();
        const sharedUrl = (formData.get('url') || '').toString().trim();

        const shareCache = await caches.open(SHARE_CACHE);

        if (sharedFile && typeof sharedFile === 'object' && typeof sharedFile.arrayBuffer === 'function' && sharedFile.size > 0) {
            const safeName = encodeURIComponent(sharedFile.name || 'Archivo_Compartido');
            const buffer = await sharedFile.arrayBuffer();
            const responseToStore = new Response(buffer, {
                status: 200,
                headers: {
                    'Content-Type': sharedFile.type || 'application/octet-stream',
                    'X-File-Name': safeName
                }
            });
            await shareCache.put('/shared-file', responseToStore);
        } else if (title || text || sharedUrl) {
            const contenidoTexto = [title, text, sharedUrl].filter(Boolean).join('\n');
            const baseName = encodeURIComponent((title || 'Nota_Compartida') + '.txt');
            const responseToStore = new Response(contenidoTexto, {
                status: 200,
                headers: {
                    'Content-Type': 'text/plain;charset=utf-8',
                    'X-File-Name': baseName
                }
            });
            await shareCache.put('/shared-file', responseToStore);
        }

        return Response.redirect(targetRedirect, 303);
    } catch (err) {
        console.error('Error en handleShareTarget:', err);
        return Response.redirect(fallbackRedirect, 303);
    }
}
