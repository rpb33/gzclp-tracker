const scope = new URL(self.registration.scope)
const prefix = 'gzclp-tracker:' + scope.pathname + ':'
const cacheName = prefix + '__CACHE_VERSION__'
const urls = ['__APP_SHELL__'].map(path => new URL(path, scope).href)

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    urls.map(url => new Request(url, { cache: 'reload' })),
  )))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  if (event.request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(scope.href) ?? fetch(event.request)))
  } else if (urls.includes(url.href)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url.href) ?? fetch(event.request)))
  }
})
