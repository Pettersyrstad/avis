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

const skipPattern =
  /\b(?:watch|listen|podcast|quiz|in pictures|live updates|nfl|nba|mlb|nhl|soccer|football|tennis|golf|cricket|box office|oscar|grammy|suns|knicks|thunder|heat|nets|kings|lakers|celtics|warriors|nuggets|timberwolves|bucks|bulls|clippers|spurs|mavs|rockets|scoring|scores \d+|straight win|playoffs|touchdown|quarterback|revenge vs|senate election results|celebrity|actor|actress|album|movie|concert)\b/i

function wordsOf(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/[a-zæøå]{4,}/gi) ?? []).filter((w) => !stop.has(w)),
  )
}

function stripAgencySuffix(title: string): string {
  return title
    .replace(/\s*[-–—]\s*(?:Reuters|AP News|Associated Press|1News|Deccan Chronicle|[A-Z0-9][A-Za-z0-9 .]{1,28})\s*$/, '')
    .trim()
}

function polishNorwegianTranslation(text: string): string {
  return toBokmal(text)
    .replace(/\bAI\b/g, 'KI')
    .replace(/\bAI-/g, 'KI-')
    .replace(/\braser mot våpen\b/gi, 'prøver raskt å utnytte')
    .replace(/\bvaktmestersjef\b/gi, 'midlertidig leder')
    .replace(/\bpå KI-boom\b/gi, 'drevet av kraftig KI-vekst')
    .replace(/\ber det beste året på\b/gi, 'når sitt høyeste nivå på')
    .replace(/\bforblir fastlåst\b/gi, 'ikke blir enige')
    .replace(/\b(?:sier|melder)\s+forskere\b/gi, 'ifølge forskere')
    .replace(/\s+/g, ' ')
    .trim()
}

async function translateFree(text: string, request = fetch): Promise<string> {
  try {
    const res = await request(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=no&dt=t&q=${encodeURIComponent(text)}`,
      { signal: AbortSignal.timeout(5000) },
    )
    if (!res.ok) return text
    const json = (await res.json()) as unknown
    if (!Array.isArray(json) || !Array.isArray(json[0])) return text
    const joined = (json[0] as unknown[])
      .map((part) => (Array.isArray(part) && typeof part[0] === 'string' ? part[0] : ''))
      .join('')
      .trim()
    return joined ? polishNorwegianTranslation(joined) : text
  } catch {
    return text
  }
}

function shortContextFor(titleEn: string): string {
  const t = titleEn.toLowerCase()
  if (/bankrupt|court|ruling|judge|lawsuit|antitrust|fine|eu\b|regulator/.test(t))
    return 'Viktig retts- eller økonomiavgjørelse som får følger internasjonalt.'
  if (/export|economy|inflation|rate|trade|tariff|bank|market|oil|gas|energy/.test(t))
    return 'Utvikling i verdensøkonomien, handel eller energi.'
  if (/cyber|hack|vulnerab|security|data|privacy|ai\b|chip|semiconductor|tech/.test(t))
    return 'Sikkerhets- eller teknologinyhet med internasjonal betydning.'
  if (/border|migra|asylum|visa|election|parliament|government|minister|policy|protest/.test(t))
    return 'Politisk beslutning eller utvikling som får lite plass i norske medier.'
  if (/fire|quake|flood|storm|crash|disaster|emergency/.test(t))
    return 'Alvorlig internasjonal hendelse utenfor norske hovedoppslag.'
  return 'Internasjonal nyhet fra nyhetsbyrå som ikke er på norske forsider i dag.'
}

async function translateAndSummarize(
  items: { title: string; description: string; source: string; url: string }[],
  request = fetch,
): Promise<OverlookedItem[]> {
  if (!items.length) return []
  const { key, provider } = aiSettings()
  if (key) {
    const prompt = `Du oversetter internasjonale nyheter fra Reuters/AP til rent, enkelt norsk bokmål for en dagsavis.
For hver sak: lag en kort, nøktern norsk overskrift (title) og én superkort setning på maks 115 tegn (summary) som forklarer kjernen i saken enkelt.
Svar kun med JSON: {"items":[{"title":"...","summary":"..."}]}.`
    const input = JSON.stringify(items.map((i) => ({ title: i.title, lead: i.description.slice(0, 220) })))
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
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed?.items) && parsed.items.length === items.length) {
          return items.map((item, i) => ({
            title:
              typeof parsed.items[i]?.title === 'string' && parsed.items[i].title.trim()
                ? toBokmal(parsed.items[i].title.trim())
                : item.title,
            summary:
              typeof parsed.items[i]?.summary === 'string' && parsed.items[i].summary.trim()
                ? toBokmal(parsed.items[i].summary.trim()).slice(0, 140)
                : shortContextFor(item.title),
            source: item.source,
            url: item.url,
          }))
        }
      }
    } catch {
      /* Fall tilbake til gratis oversettelse under. */
    }
  }

  // Gratis, nøkkelfri norsk oversettelse som alltid fungerer i GitHub Actions og lokalt.
  return Promise.all(
    items.map(async (item) => ({
      title: await translateFree(item.title, request),
      summary: shortContextFor(item.title),
      source: item.source,
      url: item.url,
    })),
  )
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

  const ignored: { title: string; description: string; source: string; url: string }[] = []
  const seen = new Set<string>()
  for (const a of pool) {
    const clean = stripAgencySuffix(a.title)
    if (!clean || skipPattern.test(clean)) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const tokens = [...wordsOf(clean)]
    if (tokens.length < 2) continue
    // Unngå også duplikater innbyrdes i listen (f.eks. to saker om samme sveitsiske barbrann).
    if (ignored.some((prev) => tokens.filter((t) => prev.title.toLowerCase().includes(t)).length >= 2))
      continue
    const hits = tokens.filter((t) => coveredText.includes(t)).length
    if (hits >= 2) continue
    ignored.push({ title: clean, description: a.description, source: a.source, url: a.url })
    if (ignored.length >= 6) break
  }

  const translated = await translateAndSummarize(ignored, request)
  cache.value = { fetched: now(), items: translated }
  try {
    cache.save()
  } catch {
    /* Diskcache er ikke kritisk. */
  }
  return translated
}
