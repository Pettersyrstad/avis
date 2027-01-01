import { parseFeed } from './parser'
import { aiSettings } from './ai'
import { disk } from './cache'
import { toBokmal } from '../core/bokmal'
import type { Article, Feed, OverlookedItem } from '../core/types'

// Nøytrale, faktafokuserte internasjonale nyhetsbyråer (Reuters + Associated Press),
// ikke politisk vinklede redaksjonskanaler.
const agencyFeeds: Feed[] = [
  {
    id: 'reuters',
    name: 'Reuters',
    url: 'https://news.google.com/rss/search?q=when:24h+source:Reuters&hl=en-US&gl=US&ceid=US:en',
    local: false,
  },
  {
    id: 'ap',
    name: 'AP News',
    url: 'https://news.google.com/rss/search?q=when:24h+source:Associated_Press&hl=en-US&gl=US&ceid=US:en',
    local: false,
  },
]

const fourHours = 4 * 3600_000
type OverlookedCache = { fetched: number; items: OverlookedItem[] }

const stop = new Set(
  'after over with from that this into says said amid more than about will have been their they were when what could would should world news live watch video reuters associated press'.split(
    ' ',
  ),
)

function wordsOf(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-zæøå]{4,}/gi) ?? []).filter((w) => !stop.has(w)),
  )
}

function stripAgencySuffix(title: string): string {
  return title.replace(/\s*[-–—]\s*(?:Reuters|AP News|Associated Press)\s*$/i, '').trim()
}

async function translateHeadlines(
  items: OverlookedItem[],
  request = fetch,
): Promise<OverlookedItem[]> {
  const { key, provider } = aiSettings()
  if (!key || !items.length) return items
  const prompt = `Oversett disse internasjonale nyhetsoverskriftene fra Reuters/AP til korte, nøkterne og lettleselige norske bokmål-overskrifter uten klikkagn. Svar kun med JSON: {"titles":["..."]}.`
  const input = JSON.stringify(items.map((i) => i.title))
  try {
    let raw: string | undefined
    if (provider === 'gemini') {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      const res = await request(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          signal: AbortSignal.timeout(18000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: prompt }] },
            contents: [{ role: 'user', parts: [{ text: input }] }],
            generationConfig: { temperature: 0, responseMimeType: 'application/json' },
          }),
        },
      )
      if (res.ok) raw = (await res.json())?.candidates?.[0]?.content?.parts?.[0]?.text
    } else {
      const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
      const res = await request('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(18000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: input },
          ],
          temperature: 0,
          response_format: { type: 'json_object' },
        }),
      })
      if (res.ok) raw = (await res.json())?.choices?.[0]?.message?.content
    }
    if (!raw) return items
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed?.titles) && parsed.titles.length === items.length) {
      return items.map((item, i) => ({
        ...item,
        title:
          typeof parsed.titles[i] === 'string' && parsed.titles[i].trim()
            ? toBokmal(parsed.titles[i].trim())
            : item.title,
      }))
    }
  } catch {
    return items
  }
  return items
}

export async function fetchOverlooked(
  norwegianArticles: Article[],
  directory?: string,
  request = fetch,
  now = Date.now,
): Promise<OverlookedItem[]> {
  const cache = disk<OverlookedCache>('overlooked', { fetched: 0, items: [] }, directory)
  if (cache.value.items.length && now() - cache.value.fetched < fourHours) {
    return cache.value.items
  }

  const coveredText = norwegianArticles
    .map((a) => a.title + ' ' + a.description.slice(0, 140))
    .join(' ')
    .toLowerCase()

  const pool: Article[] = []
  const settled = await Promise.allSettled(
    agencyFeeds.map(async (feed) => {
      const res = await request(feed.url, { signal: AbortSignal.timeout(6000) })
      if (!res.ok) return []
      return parseFeed(await res.text(), feed)
    }),
  )
  for (const res of settled) {
    if (res.status === 'fulfilled') pool.push(...res.value)
  }
  pool.sort((a, b) => b.published - a.published)

  const ignored: OverlookedItem[] = []
  const seen = new Set<string>()
  for (const a of pool) {
    const clean = stripAgencySuffix(a.title)
    if (
      !clean ||
      /\b(?:watch|listen|podcast|quiz|in pictures|live updates|nfl|nba|mlb|nhl|soccer|football|tennis|golf|cricket|box office|oscar|grammy|suns|knicks|thunder|heat|nets|kings|lakers|celtics|warriors|scoring|straight win|playoffs|touchdown|quarterback|senate election results)\b/i.test(
        clean,
      )
    )
      continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const tokens = [...wordsOf(clean)]
    if (tokens.length < 2) continue
    const hits = tokens.filter((t) => coveredText.includes(t)).length
    if (hits >= 2) continue
    ignored.push({ title: clean, source: a.source, url: a.url })
    if (ignored.length >= 6) break
  }

  const translated = await translateHeadlines(ignored, request)
  cache.value = { fetched: now(), items: translated }
  try {
    cache.save()
  } catch {
    /* Diskcache er ikke kritisk. */
  }
  return translated
}
