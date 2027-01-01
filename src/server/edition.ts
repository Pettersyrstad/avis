import { clusterArticles, isNoise } from '../core/newsCurator'
import { combineUpdates } from '../core/updates'
import { classify, cleanTitle, inTrondheim, localSummary } from '../core/neutralizer'
import { storyKey, type Group, type summarizer } from './ai'
import { isPlaceholderImage } from './articleText'
import type { Article, Story } from '../core/types'

const hour = 3600_000
// Alle kilder er alltid med, og sport holdes alltid utenfor dagsavisen.
// Parameteren beholdes som valgfri for bakoverkompatibilitet.
export function prepare(articles: Article[], _params?: URLSearchParams, now = Date.now()) {
  const eligible = [...articles]
    .sort((a, b) => Number(b.local) - Number(a.local))
    .filter(
      (a) =>
        now - a.published < 72 * hour &&
        cleanTitle(a.title) &&
        !isNoise(a) &&
        (a.feedId !== 'adressa' ||
          inTrondheim(a) ||
          /trøndelag|stjørdal|malvik|orkland|fosen/i.test(a.category + ' ' + a.title)),
    )
  const quality = (a: Article) =>
    Math.min(200, a.description.length) / 100 +
    (a.feedId === 'nrk' ? 1 : 0) -
    (a.paywall || a.feedId === 'adressa' ? 1 : 0) -
    (/…$/.test(a.description) ? 1 : 0)
  const ranked = combineUpdates(clusterArticles(eligible))
    .filter((items) =>
      items.some((a) => a.description.length > 15 && !/^saken oppdateres\.?$/i.test(a.description)),
    )
    .map((items) => {
      const latest = Math.max(...items.map((a) => a.published))
      const recent = items.filter((a) => latest - a.published <= 1.5 * hour)
      const best = recent.sort((a, b) => quality(b) - quality(a) || b.published - a.published)[0]
      const ordered = [best, ...items.filter((a) => a !== best).sort((a, b) => b.published - a.published)]
      const breadth = new Set(items.map((a) => a.source.replace(' Trøndelag', ''))).size
      const practical =
        /trafikk|stengt|åpen igjen|tog |rente|strøm|helse|skole|kommune|regjering|forskning|våpenhvile|våpenkvile|kollektiv|farevarsel|fyrverkeri/i.test(
          best.title + ' ' + best.category,
        )
      const score =
        latest / hour +
        (/åpen igjen|open att|togtrafikk|kollektiv|farevarsel/i.test(best.title) ? 6 : 0) +
        Math.min(2, breadth - 1) * 3 +
        (practical ? 5 : 0) +
        (classify(best) === 'Viktig for deg' && latest >= now - 24 * hour ? 8 : 0) +
        (best.local && !items.some(inTrondheim) ? 3 : 0) -
        (/…$/.test(best.description) ? 3 : 0) +
        (items.some(inTrondheim) ? 3 : 0) +
        (best.description.length >= 100 ? 1 : 0) -
        (/drept|døde|angrep|eksplosjon|død |vold|skutt|drap|skadet|skred/i.test(best.title) ? 3 : 0)
      return { id: storyKey(best), articles: ordered, score, published: latest }
    })
    .sort((a, b) => b.score - a.score)
  // Give local and national coverage space during busy international news cycles.
  const front: typeof ranked = []
  const remaining: typeof ranked = []
  let world = 0
  for (const group of ranked) {
    const foreign = classify(group.articles[0]) === 'Verden' && !group.articles.some(inTrondheim)
    if (front.length < 8 && group.published >= now - 24 * hour && (!foreign || world < 3)) {
      front.push(group)
      if (foreign) world++
    } else remaining.push(group)
  }
  return [...front, ...remaining]
}

type BodyMeta = { paragraphs: string[]; image?: string; imageCaption?: string }

function safeImageUrl(raw: string | undefined): string | undefined {
  if (!raw || isPlaceholderImage(raw)) return undefined
  try {
    const url = new URL(raw.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

type Picture = { image: string; caption?: string; rank: number; index: number }

function pickPicture(
  items: { article: Article; meta?: BodyMeta; index: number }[],
): { image?: string; imageCaption?: string } {
  const pictures: Picture[] = []
  const add = (raw: string | undefined, caption: string | undefined, open: boolean, fromMeta: boolean, index: number) => {
    const image = safeImageUrl(raw)
    if (!image) return
    // Prefer high-resolution og:image from open sources, then their RSS image,
    // and only use the Adresseavisen RSS image when nothing else exists.
    const rank = (open ? 0 : 2) + (fromMeta ? 0 : 1)
    const text = caption?.replace(/\s+/g, ' ').trim()
    pictures.push({ image, ...(text ? { caption: text.slice(0, 200) } : {}), rank, index })
  }
  for (const { article, meta, index } of items) {
    const open = article.feedId !== 'adressa' && !article.paywall
    if (meta?.image) add(meta.image, meta.imageCaption ?? article.imageCaption, open, true, index)
    if (article.image) add(article.image, article.imageCaption ?? meta?.imageCaption, open, false, index)
  }
  if (!pictures.length) return {}
  pictures.sort((a, b) => a.rank - b.rank || a.index - b.index)
  const best = pictures[0]
  const caption = best.caption ?? pictures.find((picture) => picture.caption)?.caption
  return { image: best.image, ...(caption ? { imageCaption: caption } : {}) }
}

/**
 * Universell beskyttelse mot standard-/logobilder: hvis samme bilde-URL brukes
 * på to eller flere ulike saker i samme utgave, er det et generisk plassholder-
 * eller logobilde og fjernes fra alle sakene som deler det.
 */
export function stripRepeatedImages(stories: Story[]): Story[] {
  const counts = new Map<string, number>()
  for (const s of stories) {
    if (!s.image) continue
    const key = s.image.split('?')[0]
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return stories.map((s) => {
    if (!s.image) return s
    const key = s.image.split('?')[0]
    if ((counts.get(key) ?? 0) >= 2) {
      const { image: _img, imageCaption: _cap, ...rest } = s
      return rest
    }
    return s
  })
}

export function story(
  group: Group & { published: number },
  ai: ReturnType<typeof summarizer>,
  bodyLookup?: (article: Article) => string[] | undefined,
  bodyMetaLookup?: (article: Article) => BodyMeta | undefined,
): Story {
  const { id, articles, published } = group
  const summary = ai.lookup(group)
  const pairs = articles.map((article, index) => {
    const meta = bodyMetaLookup?.(article)
    const fetched = meta?.paragraphs?.length ? meta.paragraphs : bodyLookup?.(article)
    const enriched = { ...article, body: fetched?.length ? fetched : (article.body ?? fetched) }
    return { article: enriched, meta, index }
  })
  const enriched = pairs.map((pair) => pair.article)
  const picture = pickPicture(pairs)
  const links: Story['links'] = []
  for (const { source, url, paywall, feedId } of articles) {
    if (!links.some((link) => link.source === source)) links.push({ source, url, paywall, feedId })
  }
  return {
    ...(summary ?? localSummary(enriched)),
    id,
    published,
    links,
    local: articles.some(inTrondheim),
    ai: !!summary,
    ...picture,
  }
}
