const name = 'rolig-avis-3'
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name)
      const response = await fetch('/', { cache: 'no-cache' })
      const html = await response.clone().text()
      const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
      const css = files.find((f) => f.endsWith('.css'))
      const style = css ? await (await fetch(css)).text() : ''
      const fonts = [...style.matchAll(/\/assets\/[\w-]+-latin-[\w-]+\.woff2/g)].map((m) => m[0])
      await cache.addAll([
        ...new Set([
          '/manifest.webmanifest',
          '/trondheim.svg',
          '/icon.svg',
          '/icon-180.png',
          '/icon-192.png',
          '/icon-512.png',
          ...files,
          ...fonts,
        ]),
      ])
      await cache.put('/', response)
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('rolig-avis-') && key !== name) await caches.delete(key)
      await self.clients.claim()
      for (const client of await self.clients.matchAll()) client.postMessage('ready')
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(name)
      const news = url.pathname === '/api/news'
      if (!news && url.pathname.startsWith('/assets/')) {
        const hit = await cache.match(request)
        if (hit) return hit
      }
      try {
        const response = await fetch(request)
        if (response.ok && (news || url.pathname === '/' || url.pathname.startsWith('/assets/')))
          await cache.put(request, response.clone())
        return response
      } catch {
        const hit = await cache.match(request)
        if (!hit) return Response.error()
        if (news)
          return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'X-Offline': '1' } })
        return hit
      }
    })(),
  )
})
