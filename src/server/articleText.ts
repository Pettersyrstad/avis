import { decode } from 'he'
import { disk } from './cache'
import type { Article } from '../core/types'

const noise =
  /informasjonskapsler|cookies|logg inn|abonner|betalingsmur|del på|les også|publisert:|oppdatert:|journalist|foto:|ntb-foto|alle rettigheter|personvern|schibsted|tips oss|send bilder|bidra\.nrk\.no|siste nytt fra|få siste nytt|sjekk lokalt værvarsel|yr\.no/i
const caption = /^[A-ZÆØÅ0-9 ,–-]{12,}[?:.]\s/
const day = 24 * 3600_000
const timeoutMs = 4500
const maxPerRound = 40
const concurrency = 6
const maxParagraphs = 16
const minParagraphLength = 45
const maxParagraphLength = 900
const maxImageCaptionLength = 180

function cleanParagraph(inner: string) {
  const stripped = inner.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ')
  const decoded = decode(stripped)
  return decoded
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .trim()
}

function clampCaption(text: string) {
  if (text.length <= maxImageCaptionLength) return text
  return (
    text
      .slice(0, maxImageCaptionLength - 1)
      .replace(/\s+\S*$/, '')
      .replace(/[,;:–—-]+$/, '') + '…'
  )
}

function cleanCaptionText(inner: string): string | undefined {
  let text = cleanParagraph(inner)
  if (!text) return undefined
  // Drop a leading or trailing photo credit such as «Foto: Ola Nordmann / NTB.»
  const credit = '(?:foto|bilde|illustrasjon|skjermdump|arkivet|grafikk)'
  text = text
    .replace(new RegExp(`^${credit}\\s*:\\s*[^.]{1,90}\\.\\s*`, 'i'), '')
    .replace(new RegExp(`^${credit}\\s*:\\s*[^.]{1,90}$`, 'i'), '')
    .replace(new RegExp(`\\s*${credit}\\s*:\\s*[^.]{1,90}\\.?$`, 'i'), '')
    .trim()
  if (text.length < 5) return undefined
  if (noise.test(text)) return undefined
  return clampCaption(text)
}

function paragraphsFrom(html: string): string[] {
  const result: string[] = []
  const regex = /<p(?:\s[^>]*)?>([\s\S]*?)<\/p\s*>/gi
  let match: RegExpExecArray | null
  while ((match = regex.exec(html))) {
    const text = cleanParagraph(match[1])
    if (text.length < minParagraphLength || text.length > maxParagraphLength) continue
    if (noise.test(text)) continue
    if (caption.test(text)) continue
    if (result.some((prior) => prior.toLowerCase() === text.toLowerCase())) continue
    result.push(text)
    if (result.length >= maxParagraphs) break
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
      if (paragraphs.length >= maxParagraphs) return paragraphs
    }
  }
  return paragraphs
}

function extractParagraphs(html: string): string[] {
  if (!html) return []
  const article = scoped(html, 'article')
  const main = article.length >= 2 ? article : scoped(html, 'main')
  const list = article.length >= 2 ? article : main.length >= 2 ? main : paragraphsFrom(html)
  const unique: string[] = []
  for (const paragraph of list) {
    if (unique.some((prior) => prior.toLowerCase() === paragraph.toLowerCase())) continue
    unique.push(paragraph)
    if (unique.length >= maxParagraphs) break
  }
  return unique
}

export function extractArticleParagraphs(html: string): string[] {
  return extractParagraphs(html)
}

// ---------------------------------------------------------------------------
// Metadata (og:image / twitter:image / captions)
// ---------------------------------------------------------------------------

function parseTagAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const regex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(tag))) {
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[match[1].toLowerCase()] = decode(value)
  }
  return attrs
}

const placeholderImagePattern =
  /static\.nrk\.no\/|\/common\/img\/default|\/artikkel\/api\/og\/|\/api\/og\/|\/default\.(?:jpe?g|png|webp|svg)|(?:^|[/_-])(?:logo|placeholder|fallback|social-share|og-default|share-image|default-image)(?:[._/-]|$)|favicon|sprite|gfx2?\.nrk\.no\/6rWxze-UEH8NjeyoK-UJdA2vJydrRx-TDe1gvscbaUfw/i

export function isPlaceholderImage(raw: string): boolean {
  return placeholderImagePattern.test(raw)
}

function toHttpsUrl(raw: string): string | undefined {
  const decoded = decode(raw).trim()
  if (!decoded || isPlaceholderImage(decoded)) return undefined
  try {
    const url = new URL(decoded)
    return url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

function extractImageMeta(html: string): { image?: string; imageCaption?: string } {
  const ogImages: string[] = []
  const twitterImages: string[] = []
  const alts: string[] = []

  const metaRegex = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi
  let match: RegExpExecArray | null
  while ((match = metaRegex.exec(html))) {
    const attrs = parseTagAttributes(match[0])
    const key = (attrs.property || attrs.name || attrs.itemprop || '').trim().toLowerCase()
    const content = attrs.content
    if (!content) continue
    if (key === 'og:image' || key === 'og:image:secure_url' || key === 'og:image:url') {
      const url = toHttpsUrl(content)
      if (url) ogImages.push(url)
    } else if (key === 'twitter:image' || key === 'twitter:image:src') {
      const url = toHttpsUrl(content)
      if (url) twitterImages.push(url)
    } else if (key === 'og:image:alt' || key === 'twitter:image:alt') {
      const alt = cleanCaptionText(content)
      if (alt) alts.push(alt)
    }
  }

  const captions: string[] = []
  const figRegex = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption\s*>/gi
  while ((match = figRegex.exec(html))) {
    const text = cleanCaptionText(match[1])
    if (text) captions.push(text)
  }

  const image = ogImages[0] ?? twitterImages[0]
  const imageCaption = captions[0] ?? alts[0]
  return {
    ...(image ? { image } : {}),
    ...(imageCaption ? { imageCaption } : {}),
  }
}

export function extractArticleMeta(html: string): {
  paragraphs: string[]
  image?: string
  imageCaption?: string
} {
  if (!html) return { paragraphs: [] }
  return { paragraphs: extractParagraphs(html), ...extractImageMeta(html) }
}

type BodyEntry = { fetched: number; paragraphs: string[]; image?: string; imageCaption?: string }

const keyOf = (article: Article) => article.url.split(/[?#]/)[0]
const isOpen = (article: Article) => !article.paywall && article.feedId !== 'adressa'

export function bodyStore(directory?: string, fetcher = fetch, now = Date.now) {
  const cache = disk<Record<string, BodyEntry>>('bodies', {}, directory)
  const inFlight = new Set<string>()

  function entryFor(article: Article): BodyEntry | undefined {
    if (!isOpen(article)) return undefined
    return cache.value[keyOf(article)]
  }

  function lookup(article: Article): string[] | undefined {
    return entryFor(article)?.paragraphs
  }

  function lookupMeta(
    article: Article,
  ): { paragraphs: string[]; image?: string; imageCaption?: string } | undefined {
    const entry = entryFor(article)
    if (!entry) return undefined
    return {
      paragraphs: entry.paragraphs ?? [],
      ...(entry.image ? { image: entry.image } : {}),
      ...(entry.imageCaption ? { imageCaption: entry.imageCaption } : {}),
    }
  }

  async function load(article: Article, key: string) {
    let meta: { paragraphs: string[]; image?: string; imageCaption?: string } = { paragraphs: [] }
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
      meta = extractArticleMeta(await Promise.race([response.text(), timeout]))
    } catch {
      meta = { paragraphs: [] }
    } finally {
      if (timer) clearTimeout(timer)
      inFlight.delete(key)
    }
    cache.value[key] = {
      fetched: now(),
      paragraphs: meta.paragraphs,
      ...(meta.image ? { image: meta.image } : {}),
      ...(meta.imageCaption ? { imageCaption: meta.imageCaption } : {}),
    }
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

  return { lookup, lookupMeta, schedule }
}
