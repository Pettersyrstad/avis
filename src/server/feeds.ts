import type { Article, Feed } from '../core/types'
import { parseFeed } from './parser'
import { disk } from './cache'

export const feeds: Feed[] = [
  { id: 'nrk', name: 'NRK', url: 'https://www.nrk.no/nyheter/siste.rss', local: false },
  { id: 'topp', name: 'NRK', url: 'https://www.nrk.no/toppsaker.rss', local: false },
  { id: 'norge', name: 'NRK', url: 'https://www.nrk.no/norge/toppsaker.rss', local: false },
  { id: 'urix', name: 'NRK', url: 'https://www.nrk.no/urix/toppsaker.rss', local: false },
  { id: 'viten', name: 'NRK', url: 'https://www.nrk.no/viten/toppsaker.rss', local: false },
  { id: 'kultur', name: 'NRK', url: 'https://www.nrk.no/kultur/toppsaker.rss', local: false },
  { id: 'vg', name: 'VG', url: 'https://www.vg.no/rss/feed?categories=1068', local: false },
  { id: 'tv2', name: 'TV 2', url: 'https://www.tv2.no/rss/nyheter/', local: false },
  { id: 'trondelag', name: 'NRK Trøndelag', url: 'https://www.nrk.no/trondelag.rss', local: true },
  { id: 'adressa', name: 'Adresseavisen', url: 'https://www.adressa.no/rss/', local: true },
]

export const ttl = 15 * 60_000
export async function download(feed: Feed) {
  const response = await fetch(feed.url, { signal: AbortSignal.timeout(8000) })
  if (!response.ok) throw new Error('HTTP ' + response.status)
  const xml = await response.text()
  if (xml.length > 4_000_000) throw new Error('For stor strøm')
  const articles = parseFeed(xml, feed)
    .filter((a) => a.published <= Date.now() + 300_000)
    .sort((a, b) => b.published - a.published)
  if (!articles.length) throw new Error('Ingen gyldige saker')
  return articles
}

type Entry = { fetched: number; checked: number; articles: Article[]; error?: string }
export function feedStore(directory?: string, load = download, list = feeds, now = Date.now) {
  const cache = disk<Record<string, Entry>>('feeds', {}, directory)
  let pending: Promise<void> | undefined
  const due = (feed: Feed) => {
    const row = cache.value[feed.id]
    return !row || now() - row.checked >= (row.error ? 60_000 : ttl)
  }
  function refresh(force = false) {
    if (pending) return pending
    const tasks = list.filter((feed) => force || due(feed))
    if (!tasks.length) return Promise.resolve()
    pending = Promise.all(
      tasks.map(async (feed) => {
        const old = cache.value[feed.id]
        try {
          const articles = await load(feed)
          if (!articles.length || (old?.articles[0]?.published ?? 0) > articles[0].published + ttl)
            throw new Error('Tom eller foreldet strøm')
          cache.value[feed.id] = { articles, fetched: now(), checked: now() }
        } catch (e) {
          cache.value[feed.id] = {
            articles: old?.articles ?? [],
            fetched: old?.fetched ?? 0,
            checked: now(),
            error: e instanceof Error ? e.message : 'Utilgjengelig',
          }
        }
      }),
    )
      .then(() => cache.save())
      .finally(() => {
        pending = undefined
      })
    return pending
  }
  return {
    refresh,
    get refreshing() {
      return !!pending
    },
    get articles() {
      return list.flatMap((feed) => cache.value[feed.id]?.articles ?? [])
    },
    get status() {
      return list.map(({ id, name }) => {
        const row = cache.value[id]
        return { id, name, fetched: row?.fetched ?? 0, count: row?.articles.length ?? 0, error: row?.error }
      })
    },
  }
}
