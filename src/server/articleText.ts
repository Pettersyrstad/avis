import { decode } from 'he'
import { disk } from './cache'
import type { Article } from '../core/types'

const noise =
  /informasjonskapsler|cookies|logg inn|abonner|betalingsmur|del på|les også|publisert:|oppdatert:|journalist|foto:|ntb-foto|alle rettigheter|personvern|schibsted|tips oss|send bilder|bidra\.nrk\.no|siste nytt fra|få siste nytt|sjekk lokalt værvarsel|yr\.no/i
const caption = /^[A-ZÆØÅ0-9 ,–-]{12,}[?:.]\s/
const day = 24 * 3600_000
const timeoutMs = 4500
const maxPerRound = 16
const concurrency = 4

function cleanParagraph(inner: string) {
  const stripped = inner.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ')
  const decoded = decode(stripped)
  return decoded.replace(/\s+/g, ' ').trim()
}

function paragraphsFrom(html: string): string[] {
  const result: string[] = []
  const regex = /<p(?:\s[^>]*)?>([\s\S]*?)<\/p\s*>/gi
  let match: RegExpExecArray | null
  while ((match = regex.exec(html))) {
    const text = cleanParagraph(match[1])
    if (text.length < 50 || text.length > 700) continue
    if (noise.test(text)) continue
    if (caption.test(text)) continue
    if (result.some((prior) => prior.toLowerCase() === text.toLowerCase())) continue
    result.push(text)
    if (result.length >= 6) break
  }
  return result
}

function scoped(html: string, tag: 'article' | 'main') {
  const regex = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'gi')
  const paragraphs: string[] = []
  let match: RegExpExecArray | null
  while ((match = regex.exec(html))) {
    for (const paragraph of paragraphsFrom(match[1])) {
      if (paragraphs.some((prior) => prior.toLowerCase() === paragraph.toLowerCase())) continue
      paragraphs.push(paragraph)
    }
  }
  return paragraphs
}

export function extractArticleParagraphs(html: string): string[] {
  if (!html) return []
  const article = scoped(html, 'article')
  const main = article.length >= 2 ? article : scoped(html, 'main')
  const list = article.length >= 2 ? article : main.length >= 2 ? main : paragraphsFrom(html)
  const unique: string[] = []
  for (const paragraph of list) {
    if (unique.some((prior) => prior.toLowerCase() === paragraph.toLowerCase())) continue
    unique.push(paragraph)
    if (unique.length >= 6) break
  }
  return unique
}

type BodyEntry = { fetched: number; paragraphs: string[] }

const keyOf = (article: Article) => article.url.split(/[?#]/)[0]
const isOpen = (article: Article) => !article.paywall && article.feedId !== 'adressa'

export function bodyStore(directory?: string, fetcher = fetch, now = Date.now) {
  const cache = disk<Record<string, BodyEntry>>('bodies', {}, directory)
  const inFlight = new Set<string>()

  function lookup(article: Article): string[] | undefined {
    if (!isOpen(article)) return undefined
    return cache.value[keyOf(article)]?.paragraphs
  }

  async function load(article: Article, key: string) {
    let paragraphs: string[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
        ;(timer as { unref?: () => void }).unref?.()
      })
      const response = await Promise.race([
        fetcher(article.url, { signal: AbortSignal.timeout(timeoutMs) }),
        timeout,
      ])
      if (!response || response.ok === false) throw new Error('HTTP-feil')
      paragraphs = extractArticleParagraphs(await Promise.race([response.text(), timeout]))
    } catch {
      paragraphs = []
    } finally {
      if (timer) clearTimeout(timer)
      inFlight.delete(key)
    }
    cache.value[key] = { fetched: now(), paragraphs }
  }

  async function schedule(articles: Article[]) {
    try {
      const timestamp = now()
      const batch: { article: Article; key: string }[] = []
      const keys = new Set<string>()
      for (const article of articles) {
        if (!isOpen(article)) continue
        const key = keyOf(article)
        if (keys.has(key) || inFlight.has(key)) continue
        const entry = cache.value[key]
        if (entry && timestamp - entry.fetched < day) continue
        keys.add(key)
        batch.push({ article, key })
        if (batch.length >= maxPerRound) break
      }
      if (!batch.length) return
      for (const { key } of batch) inFlight.add(key)
      let cursor = 0
      const worker = async () => {
        while (cursor < batch.length) {
          const item = batch[cursor++]
          await load(item.article, item.key)
        }
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, batch.length) }, worker))
      try {
        cache.save()
      } catch {
        /* Diskcache er ikke kritisk for visning. */
      }
    } catch {
      /* Bakgrunnshenting skal aldri krasje serveren. */
    }
  }

  return { lookup, schedule }
}
