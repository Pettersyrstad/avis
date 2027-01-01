import 'dotenv/config'
import { createReadStream, statSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { inTrondheim } from '../core/neutralizer'
import { feedStore } from './feeds'
import { aiSettings, complete, summarizer } from './ai'
import { prepare, story, stripRepeatedImages } from './edition'
import { bodyStore } from './articleText'
import { fetchAiSpotlight } from './aiProgress'
import { fetchOverlooked } from './overlooked'
import { applyHistory } from './history'
import type { Article, Edition, OverlookedItem, Story } from '../core/types'

const args = process.argv.slice(2)
const serveStatic = args.includes('--static') || process.env.SERVE_STATIC === '1' || Boolean(process.env.PORT)
const port = Number(process.env.PORT) || 5177
const host = process.env.PORT ? '0.0.0.0' : '127.0.0.1'

const store = feedStore()
const { key: aiKey, provider } = aiSettings()
const ai = summarizer(aiKey, undefined, complete, provider)
const bodies = bodyStore()
let spotlight: Story | undefined
let overlookedList: OverlookedItem[] = []
const warmSpotlight = () => {
  void fetchAiSpotlight(store.articles)
    .then((s) => {
      if (s) spotlight = s
    })
    .catch(() => {})
  void fetchOverlooked(store.articles)
    .then((items) => {
      if (items.length) overlookedList = items
    })
    .catch(() => {})
}
const withBody = (group: { id: string; articles: Article[]; published?: number; score?: number }) => ({
  ...group,
  articles: group.articles.map((a) => {
    const meta = bodies.lookupMeta(a)
    return { ...a, body: meta?.paragraphs?.length ? meta.paragraphs : a.body }
  }),
})
const warm = () =>
  store
    .refresh()
    .then(() => {
      if (!spotlight) void warmSpotlight()
    })
    .catch(() => console.warn('Kunne ikke lagre RSS lokalt.'))
void warm()
setInterval(warm, 60_000).unref()

const distDir = resolve('dist')
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
}

function resolveStatic(pathname: string): string | undefined {
  let relative: string
  try {
    relative = decodeURIComponent(pathname)
  } catch {
    return undefined
  }
  if (relative === '/' || relative === '') relative = '/index.html'
  if (relative.includes('\0')) return undefined
  const target = resolve(distDir, '.' + relative)
  if (target !== distDir && !target.startsWith(distDir + sep)) return undefined
  try {
    if (!statSync(target).isFile()) return undefined
  } catch {
    // Single-page app: extension-less paths fall back to index.html.
    if (!extname(relative)) {
      const fallback = resolve(distDir, 'index.html')
      try {
        if (statSync(fallback).isFile()) return fallback
      } catch {
        return undefined
      }
    }
    return undefined
  }
  return target
}

function sendStatic(pathname: string, method: string, res: ServerResponse) {
  const file = resolveStatic(pathname)
  if (!file) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Ikke funnet')
  const type = contentTypes[extname(file).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  if (method === 'HEAD') return res.end()
  createReadStream(file).on('error', () => res.end()).pipe(res)
}

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
  const refresh = pathname === '/api/refresh' && req.method === 'POST'
  const news = pathname === '/api/news' && req.method === 'GET'

  if (!refresh && !news) {
    if (serveStatic && (req.method === 'GET' || req.method === 'HEAD')) return sendStatic(pathname, req.method, res)
    return res.writeHead(404).end()
  }

  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.writeHead(403).end()
  try {
    if (refresh) await store.refresh(true)
    else if (store.articles.length) void warm()
    else await warm()
    const groups = prepare(store.articles, searchParams)
    const view = searchParams.get('view')
    const selected =
      view === 'today' || !view
        ? groups
        : groups
            .filter((g) => view !== 'local' || g.articles.some(inTrondheim))
            .sort((a, b) => b.published - a.published)
    void bodies.schedule(groups.slice(0, 48).flatMap((g) => g.articles))
    if (ai.status !== 'error' || refresh)
      void ai.schedule(
        selected
          .slice(0, view === 'all' ? 24 : 8)
          .map(withBody),
      )
    const rawStories = stripRepeatedImages(
      groups.map((g) => story(g, ai, bodies.lookup, bodies.lookupMeta)),
    )
    const stories = applyHistory(rawStories)
    if (!spotlight) void warmSpotlight()
    const feeds = store.status
    const data: Edition = {
      stories,
      feeds,
      updated: Math.max(...feeds.map((f) => f.fetched)),
      refreshing: store.refreshing,
      ai: ai.status,
      ...(spotlight ? { aiSpotlight: spotlight } : {}),
      ...(overlookedList.length ? { overlooked: overlookedList } : {}),
    }
    res.end(JSON.stringify(data))
  } catch {
    res.writeHead(503).end(JSON.stringify({ message: 'Kunne ikke hente nyhetene.' }))
  }
}).listen(port, host, () => console.log(`Rolig Avis API på ${host}:${port}${serveStatic ? ' (statiske filer fra dist/)' : ''}`))
