/*
 * Avis – service worker.
 * Cache-navn bevisst bumpet til avis-5. Alle stier regnes relativt til
 * SW-scope, slik at samme bygge fungerer både på roten og under /avis/.
 */
const CACHE = 'avis-5'
const SCOPE = self.registration.scope

const isDataPath = (pathname) =>
  pathname.endsWith('/api/news') || pathname.endsWith('/edition.json')

function offlineJson(hit) {
  const headers = new Headers(hit.headers)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('X-Offline', '1')
  return new Response(hit.body, { status: 200, statusText: 'OK', headers })
}

async function cacheDataUrl(cache, url) {
  try {
    const response = await fetch(url, { cache: 'no-cache' })
    if (response.ok) await cache.put(url, response.clone())
  } catch {
    /* Finnes ikke på denne verten (f.eks. /api/news på GitHub Pages). */
  }
}

async function precache(cache) {
  // Kjernefiler: dokument, manifest og ikoner (relative til scope).
  const core = [
    './',
    './index.html',
    './manifest.webmanifest',
    './icon.svg',
    './icon-180.png',
    './icon-192.png',
    './icon-512.png',
  ]
  await Promise.all(
    core.map(async (ref) => {
      try {
        const url = new URL(ref, SCOPE).href
        const response = await fetch(url, { cache: 'no-cache' })
        if (response.ok) await cache.put(url, response.clone())
      } catch {
        /* Enkeltfil kan mangle uten at resten av installasjonen feiler. */
      }
    }),
  )

  // Les bygget index.html og plukk opp alle lokal assets (fungerer med
  // både base './' og base '/').
  try {
    const indexUrl = new URL('./', SCOPE).href
    const indexResponse = await fetch(indexUrl, { cache: 'no-cache' })
    if (indexResponse.ok) {
      const html = await indexResponse.clone().text()
      await cache.put(indexUrl, indexResponse.clone())

      const assetUrls = new Set()
      for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const ref = match[1]
        if (!ref || ref.startsWith('data:') || ref.startsWith('#')) continue
        try {
          const url = new URL(ref, SCOPE)
          if (url.origin === location.origin && url.pathname.includes('/assets/'))
            assetUrls.add(url.href)
        } catch {
          /* Ugyldig URL i HTML – ignorer. */
        }
      }

      // Følg CSS-en og cache også woff2/url()-ressursene den bruker.
      for (const cssUrl of [...assetUrls].filter((url) => url.endsWith('.css'))) {
        try {
          const cssResponse = await fetch(cssUrl, { cache: 'no-cache' })
          if (!cssResponse.ok) continue
          // NB: klon før body konsumeres; selve CSS-filen caches i fellesrunden nedenfor.
          const css = await cssResponse.text()
          for (const fontMatch of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
            const ref = fontMatch[1]
            if (!ref || ref.startsWith('data:')) continue
            const fontUrl = new URL(ref, cssUrl)
            if (fontUrl.origin === location.origin) assetUrls.add(fontUrl.href)
          }
        } catch {
          /* CSS kan være utilgjengelig fra cache – hopp over. */
        }
      }

      await Promise.all(
        [...assetUrls].map(async (url) => {
          try {
            if (await cache.match(url)) return
            const response = await fetch(url, { cache: 'no-cache' })
            if (response.ok) await cache.put(url, response.clone())
          } catch {
            /* Asset lastes ved behov senere. */
          }
        }),
      )
    }
  } catch {
    /* Index kunne ikke leses – kjernefilene over holder. */
  }

  // Nyhetsdata for frakoblet lesing. edition.json er den statiske
  // GitHub Pages-utgaven; api/news finnes når Node-serveren kjører.
  await cacheDataUrl(cache, new URL('./edition.json', SCOPE).href)
  await cacheDataUrl(cache, new URL('./api/news', SCOPE).href)
  await cacheDataUrl(cache, new URL('/api/news', SCOPE).href)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      await precache(cache)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Rydd også alle gamle cache-navn fra tidligere versjoner.
      for (const key of await caches.keys()) {
        if (key !== CACHE) await caches.delete(key)
      }
      await self.clients.claim()
      for (const client of await self.clients.matchAll()) client.postMessage('ready')
    })(),
  )
})

async function networkFirstData(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) {
      await cache.put(request, response.clone())
      return response
    }
    const stale = await cache.match(request, { ignoreSearch: true })
    if (stale) return offlineJson(stale)
    return response
  } catch {
    const hit = await cache.match(request, { ignoreSearch: true })
    if (hit) return offlineJson(hit)
    return Response.error()
  }
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  } catch {
    const indexUrl = new URL('./', SCOPE).href
    const indexHtml = new URL('./index.html', SCOPE).href
    const hit =
      (await cache.match(request)) ||
      (await cache.match(indexUrl)) ||
      (await cache.match(indexHtml))
    return hit || Response.error()
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone())
    return response
  } catch {
    return Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== location.origin) return

  if (isDataPath(url.pathname)) {
    event.respondWith(networkFirstData(request))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request))
    return
  }

  event.respondWith(cacheFirstStatic(request))
})
