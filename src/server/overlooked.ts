import { parseFeed } from './parser'
import { aiSettings, resolveGeminiModel } from './ai'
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
    .replace(/\s*[-–—]\s*(?:Reuters|AP News|Associated Press|1News|Deccan Chronicle|[A-Z0-9][A-Za-z0-9 .()]{1,34})\s*$/, '')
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

function cleanLeadSnippet(description: string, titleEn: string): string {
  const cleaned = description
    .replace(/\s*[-–—]\s*(?:Reuters|AP News|Associated Press|1News|Deccan Chronicle)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned || cleaned.toLowerCase().startsWith(titleEn.toLowerCase().slice(0, 28))) return ''
  return cleaned.slice(0, 180)
}

async function translateAndSummarize(
  items: { title: string; description: string; source: string; url: string }[],
  request = fetch,
): Promise<OverlookedItem[]> {
  if (!items.length) return []
  const { key, provider } = aiSettings()
  if (key) {
    const prompt = `Du oversetter internasjonale nyheter fra Reuters/AP til rent, naturlig og lettleselig norsk bokmål for en vanlig dagsavis.
For hver sak:
- title: kort, naturlig og nøktern norsk overskrift (uten direkteoversatt engelsk syntaks).
- points: 1 til 2 superkorte, konkrete punkter (maks 115 tegn per punkt) på enkelt norsk som faktisk forklarer hva saken handler om og hvorfor den har betydning for verden.
ALDRI skriv tomme standardsetninger som «Internasjonal nyhet fra nyhetsbyrå» eller «ikke på norske forsider».
Svar kun med JSON: {"items":[{"title":"...","points":["...","..."]}]}.`
    const input = JSON.stringify(items.map((i) => ({ title: i.title, lead: i.description.slice(0, 220) })))
    try {
      let raw: string | undefined
      if (provider === 'gemini') {
        const model = await resolveGeminiModel(key, request)
        const call = (name: string) =>
          request(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: 'POST',
              signal: AbortSignal.timeout(30000),
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: prompt }] },
                contents: [{ role: 'user', parts: [{ text: input }] }],
                generationConfig: { temperature: 0, responseMimeType: 'application/json' },
              }),
            },
          )
        let res = await call(model)
        if (res.status === 503 || res.status === 429) res = await call('gemini-flash-lite-latest')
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
        const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '')
        const parsed = JSON.parse(cleaned)
        if (Array.isArray(parsed?.items) && parsed.items.length === items.length) {
          return items.map((item, i) => {
            const rawPoints = Array.isArray(parsed.items[i]?.points)
              ? (parsed.items[i].points as unknown[])
                  .filter((p): p is string => typeof p === 'string' && p.trim().length > 12)
                  .slice(0, 2)
                  .map((p) => toBokmal(p.trim()).slice(0, 140))
              : []
            return {
              title:
                typeof parsed.items[i]?.title === 'string' && parsed.items[i].title.trim()
                  ? toBokmal(parsed.items[i].title.trim())
                  : item.title,
              ...(rawPoints.length ? { points: rawPoints } : {}),
              source: item.source,
              url: item.url,
            }
          })
        }
      }
    } catch {
      /* Fall tilbake til gratis oversettelse under. */
    }
  }

  // Gratis, nøkkelfri norsk oversettelse av både overskrift og konkret utdrag (ingen tomme standardsetninger).
  return Promise.all(
    items.map(async (item) => {
      const title = await translateFree(item.title, request)
      const snippet = cleanLeadSnippet(item.description, item.title)
      const summary = snippet ? await translateFree(snippet, request) : undefined
      return {
        title,
        ...(summary && summary.toLowerCase() !== title.toLowerCase() ? { summary } : {}),
        source: item.source,
        url: item.url,
      }
    }),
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
