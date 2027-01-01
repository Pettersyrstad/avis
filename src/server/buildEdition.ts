import 'dotenv/config'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { download, feeds } from './feeds'
import { aiSettings, complete, summarizer } from './ai'
import { prepare, story, stripRepeatedImages } from './edition'
import { bodyStore } from './articleText'
import { fetchAiSpotlight } from './aiProgress'
import { fetchOverlooked } from './overlooked'
import { applyHistory } from './history'
import type { Article, Edition, Feed } from '../core/types'

export type BuildOptions = {
  /** Override the feed downloader (used by tests). */
  loadFeed?: (feed: Feed) => Promise<Article[]>
  now?: () => number
  /** Cache directory for bodies/summaries. Defaults to .cache. */
  directory?: string
  /** Project root that dist/ or public/ is resolved against. */
  root?: string
  log?: (message: string) => void
  /** Set to false to skip AI even when a key is configured. */
  ai?: boolean
}

export function writeEditionFile(edition: Edition, root = process.cwd()): string {
  const dist = join(root, 'dist')
  // Write into the built site when it exists; otherwise keep the edition ready
  // in public/ so a later build can pick it up.
  const target = existsSync(dist) ? join(dist, 'edition.json') : join(root, 'public', 'edition.json')
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, JSON.stringify(edition))
  return target
}

export async function buildEdition(options: BuildOptions = {}): Promise<Edition> {
  const loadFeed = options.loadFeed ?? download
  const now = options.now ?? Date.now
  const root = options.root ?? process.cwd()
  const directory = options.directory
  const log = options.log ?? ((message: string) => console.log(message))
  const started = now()

  const settled = await Promise.allSettled(feeds.map((feed) => loadFeed(feed)))
  const status: Edition['feeds'] = []
  const articles: Article[] = []
  let updated = 0
  settled.forEach((result, index) => {
    const feed = feeds[index]
    if (result.status === 'fulfilled') {
      const fetched = now()
      updated = Math.max(updated, fetched)
      articles.push(...result.value)
      status.push({ id: feed.id, name: feed.name, count: result.value.length, fetched })
    } else {
      const message = result.reason instanceof Error ? result.reason.message : 'Utilgjengelig'
      status.push({ id: feed.id, name: feed.name, count: 0, fetched: 0, error: message })
      log(`Kilde sviktet (${feed.name}): ${message}`)
    }
  })
  if (!updated) updated = now()

  const groups = prepare(articles, undefined, started)
  const bodies = bodyStore(directory)

  // Fetch full text + image metadata for up to 80 open articles across all
  // sections (two rounds of 40) so every story in the newspaper has real depth.
  const topArticles: Article[] = []
  const seen = new Set<string>()
  const addOpen = (group: (typeof groups)[number]) => {
    for (const article of group.articles) {
      if (article.paywall || article.feedId === 'adressa') continue
      const key = article.url.split(/[?#]/)[0]
      if (seen.has(key)) continue
      seen.add(key)
      topArticles.push(article)
      if (topArticles.length >= 100) return true
    }
    return false
  }
  // Ensure local Trondheim stories always get full text first, then the rest in ranked order.
  for (const group of groups) {
    if (group.articles.some((a) => a.local) && addOpen(group)) break
  }
  for (const group of groups) {
    if (addOpen(group)) break
  }
  await bodies.schedule(topArticles)
  await bodies.schedule(topArticles)
  await bodies.schedule(topArticles)

  const aiSpotlight = options.loadFeed ? undefined : await fetchAiSpotlight(articles, directory)
  const overlooked = options.loadFeed ? undefined : await fetchOverlooked(articles, directory)

  const { key, provider } = aiSettings()
  const useAi = options.ai !== false && Boolean(key)
  const ai = summarizer(useAi ? key : undefined, directory, complete, provider)
  const withBody = (group: (typeof groups)[number]) => ({
    ...group,
    articles: group.articles.map((article) => {
      const meta = bodies.lookupMeta(article)
      return { ...article, body: meta?.paragraphs?.length ? meta.paragraphs : article.body }
    }),
  })
  if (useAi) {
    // Kjør i små, raske batcher på 4 saker (topp 16 saker) så Gemini aldri timer ut.
    const aiGroups = groups.slice(0, 16).map(withBody)
    for (let i = 0; i < aiGroups.length; i += 4) {
      if (ai.status === 'error') break
      await ai.schedule(aiGroups.slice(i, i + 4))
    }
  }

  const rawStories = stripRepeatedImages(
    groups.map((group) => story(group, ai, bodies.lookup, bodies.lookupMeta)),
  )
  const stories = applyHistory(rawStories, directory, started)
  const edition: Edition = {
    stories,
    feeds: status,
    updated,
    ai: ai.status,
    refreshing: false,
    ...(aiSpotlight ? { aiSpotlight } : {}),
    ...(overlooked?.length ? { overlooked } : {}),
  }
  writeEditionFile(edition, root)
  return edition
}

const isMain = process.argv[1] ? resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false
if (isMain) {
  buildEdition()
    .then((edition) => {
      const ok = edition.feeds.filter((feed) => !feed.error).length
      console.log(
        `Dagsavis skrevet: ${edition.stories.length} saker, ${ok}/${edition.feeds.length} kilder, KI-artikler: ${edition.stories.filter(s=>s.ai).length}, notiser: ${edition.overlooked?.length??0}, AI: ${edition.ai}`,
      )
    })
    .catch((error) => {
      console.error(error)
      process.exitCode = 1
    })
}
