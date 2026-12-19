// CACHE and SHELL are injected from the production build.
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key => key.startsWith('wrkt-') && key !== CACHE).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || /^\/__(?:\/|$)/.test(url.pathname)) return
  const cachedPath = SHELL.includes(url.pathname) ? url.pathname : request.mode === 'navigate' ? '/index.html' : null
  if (cachedPath) event.respondWith(caches.open(CACHE).then(async cache => await cache.match(cachedPath) ?? fetch(request)))
})
