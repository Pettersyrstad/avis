import 'dotenv/config'
import { createServer } from 'node:http'
import { inTrondheim } from '../core/neutralizer'
import { feedStore } from './feeds'
import { summarizer } from './ai'
import { prepare, story } from './edition'
import { bodyStore } from './articleText'
import type { Article, Edition } from '../core/types'

const store = feedStore()
const ai = summarizer(process.env.DEEPSEEK_API_KEY?.trim())
const bodies = bodyStore()
const withBody = (group: { id: string; articles: Article[]; published?: number; score?: number }) => ({
  ...group,
  articles: group.articles.map((a) => {
    const fetched = bodies.lookup(a)
    return { ...a, body: fetched?.length ? fetched : a.body }
  }),
})
const warm = () => store.refresh().catch(() => console.warn('Kunne ikke lagre RSS lokalt.'))
void warm()
setInterval(warm, 60_000).unref()

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
  const refresh = pathname === '/api/refresh' && req.method === 'POST'
  if (!refresh && !(pathname === '/api/news' && req.method === 'GET')) return res.writeHead(404).end()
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
    void bodies.schedule(groups.slice(0, 18).flatMap((g) => g.articles))
    if (ai.status !== 'error' || refresh)
      void ai.schedule(
        selected
          .slice(0, view === 'all' ? 24 : 8)
          .map(withBody),
      )
    const stories = groups.map((g) => story(g, ai, bodies.lookup))
    const feeds = store.status
    const data: Edition = {
      stories,
      feeds,
      updated: Math.max(...feeds.map((f) => f.fetched)),
      refreshing: store.refreshing,
      ai: ai.status,
    }
    res.end(JSON.stringify(data))
  } catch {
    res.writeHead(503).end(JSON.stringify({ message: 'Kunne ikke hente nyhetene.' }))
  }
}).listen(5177, '127.0.0.1', () => console.log('Rolig Avis API på 127.0.0.1:5177'))
