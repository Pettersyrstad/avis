import 'dotenv/config'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { download, feeds } from './feeds'
import { aiSettings, complete, summarizer } from './ai'
import { prepare, story } from './edition'
import { bodyStore } from './articleText'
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

  // Fetch full text + image metadata for the 48 leading articles. One round
  // fetches at most 40, so a second call picks up the remaining eight.
  const topArticles: Article[] = []
  const seen = new Set<string>()
  outer: for (const group of groups) {
    for (const article of group.articles) {
      const key = article.url.split(/[?#]/)[0]
      if (seen.has(key)) continue
      seen.add(key)
      topArticles.push(article)
      if (topArticles.length >= 65) break outer
    }
  }
  await bodies.schedule(topArticles)
  await bodies.schedule(topArticles)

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
    const aiGroups = groups.slice(0, 48).map(withBody)
    const rounds = Math.ceil(aiGroups.length / 8)
    for (let round = 0; round <= rounds; round++) {
      if (ai.status === 'error') break
      await ai.schedule(aiGroups)
    }
  }

  const stories = groups.map((group) => story(group, ai, bodies.lookup, bodies.lookupMeta))
  const edition: Edition = {
    stories,
    feeds: status,
    updated,
    ai: ai.status,
    refreshing: false,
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
        `Dagsavis skrevet: ${edition.stories.length} saker, ${ok}/${edition.feeds.length} kilder, AI: ${edition.ai}`,
      )
    })
    .catch((error) => {
      console.error(error)
      process.exitCode = 1
    })
}
