const scope = new URL(self.registration.scope)
const prefix = 'gzclp-tracker:' + scope.pathname + ':'
const cacheName = prefix + '__CACHE_VERSION__'
const urls = ['__APP_SHELL__'].map(path => new URL(path, scope).href)
const localPreview = ['127.0.0.1', 'localhost', '[::1]'].includes(scope.hostname)

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })))
    if (localPreview) await self.skipWaiting()
  })())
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
  const appPage = event.request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')
  if (!appPage && !urls.includes(url.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const key = appPage ? scope.href : url.href
    if (!localPreview) return await cache.match(key) ?? fetch(event.request)
    // Preview the current build online and keep the installed shell for offline testing.
    try {
      const response = await fetch(event.request, { cache: 'no-cache' })
      return response.ok ? response : await cache.match(key) ?? response
    } catch (error) {
      const cached = await cache.match(key)
      if (cached) return cached
      throw error
    }
  })())
})
