import { parseFeed } from './parser'
import { extractArticleMeta, isPlaceholderImage } from './articleText'
import { toBokmal } from '../core/bokmal'
import { cleanTitle } from '../core/neutralizer'
import { aiSettings, resolveGeminiModel } from './ai'
import { disk } from './cache'
import type { Article, Feed, Story } from '../core/types'

const aiFeeds: Feed[] = [
  {
    id: 'mit-ai',
    name: 'MIT News',
    url: 'https://news.mit.edu/topic/mitartificial-intelligence2-rss.xml',
    local: false,
  },
  {
    id: 'deepmind',
    name: 'Google DeepMind',
    url: 'https://deepmind.google/blog/rss.xml',
    local: false,
  },
]

const negativePattern =
  /meltdown|danger|threat|warning|fear|risk|ban|lawsuit|sue|scam|deepfake|fraud|weapon|war|military|kill|cyberattack|kritikk|advarsel|frykt|farlig|nedringt|skylden|tilbakestående|legger seg flat|sparken|mister jobben/i

const positivePattern =
  /medisin|kreft|helse|biologi|matematikk|energi|fusjon|klima|forskning|oppdag|hjelper|løser|gjennombrudd|bedre|raskere|nyttig|fusion|magnet|energy|medicine|health|biology|protein|math|discover|breakthrough|cure|cancer|hospital|diagnos|climate|clean|science|safeguard|research|help|improve|unlock/i

const aiTopicPattern =
  /\b(?:ki|kunstig intelligens|ai|artificial intelligence|machine learning|maskinlæring|deepmind|gemini|modell|algoritme|robot)\b/i

const sixHours = 6 * 3600_000

type SpotlightCache = { fetched: number; story?: Story }

async function rewriteSimpleNorwegian(
  article: Article,
  body: string[],
  request = fetch,
): Promise<{ title: string; lead: string; paragraphs: string[] } | undefined> {
  const { key, provider } = aiSettings()
  if (!key) return undefined
  const prompt = `Du skriver en kort, varm og superenkel avissak på rent norsk bokmål for en leser på 70 år om et positivt fremskritt innen kunstig intelligens (KI).
Bruk enkelt, naturlig hverdagsspråk uten engelske fagord eller teknisk sjargong. Hold deg 100 % til fakta i kilden.
Forklar: 1) Hva forskerne eller teknologien har fått til, 2) Hvorfor dette er nyttig og positivt for mennesker og fremtiden.
Svar kun med JSON: {"title":"...","lead":"...","paragraphs":["...","...","..."]}.`
  const input = JSON.stringify({
    source: article.source,
    title: article.title,
    description: article.description,
    body: body.slice(0, 6).join(' ').slice(0, 2600),
  })
  try {
    let raw: string | undefined
    if (provider === 'gemini') {
      const model = await resolveGeminiModel(key, request)
      const call = (name: string) =>
        request(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            signal: AbortSignal.timeout(25000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: prompt }] },
              contents: [{ role: 'user', parts: [{ text: input }] }],
              generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
            }),
          },
        )
      let res = await call(model)
      if (res.status === 503 || res.status === 429) res = await call('gemini-flash-lite-latest')
      if (res.ok) {
        const json = await res.json()
        raw = json?.candidates?.[0]?.content?.parts?.[0]?.text
      }
    } else {
      const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
      const res = await request('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(25000),
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: input },
          ],
          temperature: 0.2,
          response_format: { type: 'json_object' },
        }),
      })
      if (res.ok) {
        const json = await res.json()
        raw = json?.choices?.[0]?.message?.content
      }
    }
    if (!raw) return undefined
    const parsed = JSON.parse(raw)
    if (
      typeof parsed?.title === 'string' &&
      typeof parsed?.lead === 'string' &&
      Array.isArray(parsed?.paragraphs) &&
      parsed.paragraphs.length >= 1
    ) {
      return {
        title: cleanTitle(parsed.title),
        lead: toBokmal(parsed.lead).trim(),
        paragraphs: parsed.paragraphs
          .filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 10)
          .slice(0, 4)
          .map((p: string) => toBokmal(p).trim()),
      }
    }
  } catch {
    return undefined
  }
  return undefined
}

function simpleNorwegianFallback(article: Article, isNorwegian: boolean, body: string[]): {
  title: string
  lead: string
  paragraphs: string[]
} {
  if (isNorwegian) {
    const title = cleanTitle(article.title)
    const lead = toBokmal(article.description || body[0] || '').trim()
    const paragraphs = body
      .map((p) => toBokmal(p).trim())
      .filter((p) => p.length > 30 && p !== lead)
      .slice(0, 3)
    return {
      title,
      lead: lead || 'Forskere viser hvordan ny teknologi kan komme mennesker til gode.',
      paragraphs: paragraphs.length
        ? paragraphs
        : ['Artikkelen forteller om ny fremgang innen forskning og teknologi som kan gi praktisk nytte i hverdagen.'],
    }
  }

  // Enkel, faktabasert norsk oppsummering for internasjonale gjennombrudd (MIT / DeepMind) når AI-nøkkel mangler.
  const text = `${article.title} ${article.description}`.toLowerCase()
  let title = 'Ny fremgang innen kunstig intelligens'
  let lead = `Forskere ved ${article.source} har presentert et nytt fremskritt der kunstig intelligens brukes til å løse krevende oppgaver raskere enn før.`
  let detail =
    'Slike verktøy hjelper fagfolk med å teste nye ideer og finne bedre løsninger på kort tid, uten at mennesker mister styringen.'

  if (/fusion|magnet|energy|climate|clean/.test(text)) {
    title = 'Kunstig intelligens hjelper med fremtidens rene energi'
    lead = `Forskere ved ${article.source} bruker nå kunstig intelligens for å utvikle sterkere og mer effektive løsninger for ren energi.`
    detail =
      'Ved å la datamaskiner regne ut tusenvis av muligheter på forhånd kan forskere finne frem til nye materialer og løsninger mye raskere enn tidligere.'
  } else if (/medicine|health|cancer|protein|biology|hospital|diagnos|drug/.test(text)) {
    title = 'Kunstig intelligens gir ny fart til medisinsk forskning'
    lead = `Forskere ved ${article.source} viser hvordan kunstig intelligens kan hjelpe leger og biologer med å forstå sykdom og finne nye behandlinger.`
    detail =
      'Teknologien klarer å se mønstre i store mengder medisinske data på minutter, noe som tidligere tok forskere flere år å gå gjennom.'
  } else if (/math|proof|theorem|algorithm/.test(text)) {
    title = 'Kunstig intelligens løser avanserte matematikkproblemer'
    lead = `Forskere ved ${article.source} har tatt i bruk kunstig intelligens som støtte til å løse krevende oppgaver innen matematikk og naturvitenskap.`
    detail =
      'Verktøyet fungerer som en dyktig medhjelper for forskerne og kan åpne døren for nye oppdagelser i både vitenskap og hverdagsteknologi.'
  } else if (/safeguard|security|crypt|safe/.test(text)) {
    title = 'Ny sikkerhet gjør kunstig intelligens tryggere i bruk'
    lead = `Forskere ved ${article.source} har laget nye sikkerhetstiltak som gjør kunstig intelligens mer pålitelig og trygg for vanlige brukere.`
    detail =
      'Bedre sikkerhet og kontroll er viktig for at teknologien kan brukes til nytte i skole, helsevesen og arbeidsliv.'
  }

  return {
    title,
    lead,
    paragraphs: [
      detail,
      'Målet med forskningen er å skape praktiske hjelpemidler som sparer tid og gir bedre løsninger for både samfunnet og den enkelte.',
    ],
  }
}

export async function fetchAiSpotlight(
  localArticles: Article[],
  directory?: string,
  request = fetch,
  now = Date.now,
): Promise<Story | undefined> {
  const cache = disk<SpotlightCache>('ai-spotlight', { fetched: 0 }, directory)
  if (cache.value.story && now() - cache.value.fetched < sixHours) {
    return cache.value.story
  }

  // 1) Se etter positive norske KI-saker først (NRK Viten / NRK / TV 2).
  const norwegianCandidates = localArticles
    .filter(
      (a) =>
        !a.paywall &&
        a.feedId !== 'adressa' &&
        aiTopicPattern.test(a.title + ' ' + a.description) &&
        positivePattern.test(a.title + ' ' + a.description) &&
        !negativePattern.test(a.title + ' ' + a.description),
    )
    .sort((a, b) => b.published - a.published)

  // 2) Hent ferske internasjonale gjennombrudd fra MIT News og Google DeepMind.
  const intlCandidates: Article[] = []
  const settled = await Promise.allSettled(
    aiFeeds.map(async (feed) => {
      const res = await request(feed.url, { signal: AbortSignal.timeout(6000) })
      if (!res.ok) return []
      return parseFeed(await res.text(), feed)
    }),
  )
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue
    for (const a of res.value) {
      if (negativePattern.test(a.title + ' ' + a.description)) continue
      if (positivePattern.test(a.title + ' ' + a.description)) intlCandidates.push(a)
    }
  }
  intlCandidates.sort((a, b) => b.published - a.published)

  const chosen = norwegianCandidates[0] ?? intlCandidates[0]
  if (!chosen) return cache.value.story

  const isNorwegian = chosen.feedId !== 'mit-ai' && chosen.feedId !== 'deepmind'
  let body = chosen.body ?? []
  let image = chosen.image && !isPlaceholderImage(chosen.image) ? chosen.image : undefined
  let imageCaption = chosen.imageCaption

  if (!body.length) {
    try {
      const res = await request(chosen.url, { signal: AbortSignal.timeout(5000) })
      if (res.ok) {
        const meta = extractArticleMeta(await res.text())
        body = meta.paragraphs
        if (!image && meta.image && !isPlaceholderImage(meta.image)) image = meta.image
        if (!imageCaption && meta.imageCaption) imageCaption = meta.imageCaption
      }
    } catch {
      /* Bruk RSS-utdraget hvis artikkelsiden ikke svarer. */
    }
  }

  const aiWritten = await rewriteSimpleNorwegian(chosen, body, request)
  const content = aiWritten ?? simpleNorwegianFallback(chosen, isNorwegian, body)

  const spotlight: Story = {
    id: 'ki-fremskritt',
    title: content.title,
    lead: content.lead,
    paragraphs: content.paragraphs,
    section: 'Norge',
    published: chosen.published,
    links: [{ source: chosen.source, url: chosen.url, paywall: false, feedId: chosen.feedId }],
    local: false,
    ai: Boolean(aiWritten),
    ...(image ? { image } : {}),
    ...(imageCaption && isNorwegian ? { imageCaption: toBokmal(imageCaption) } : {}),
  }

  cache.value = { fetched: now(), story: spotlight }
  try {
    cache.save()
  } catch {
    /* Diskcache er ikke kritisk. */
  }
  return spotlight
}
