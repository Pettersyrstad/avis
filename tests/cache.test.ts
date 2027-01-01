import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { feeds, feedStore, ttl } from '../src/server/feeds'
import { aiSettings, complete, detectProvider, summarizer, storyKey } from '../src/server/ai'
import type { Feed, Summary } from '../src/core/types'

beforeEach(() => {
  // Testene skal ikke avhenge av API-nøkler som måtte ligge i utviklerens miljø.
  vi.stubEnv('GEMINI_API_KEY', '')
  vi.stubEnv('GOOGLE_API_KEY', '')
  vi.stubEnv('DEEPSEEK_API_KEY', '')
  vi.stubEnv('GEMINI_MODEL', '')
  vi.stubEnv('DEEPSEEK_MODEL', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
})

const dir = () => mkdtempSync(join(tmpdir(), 'rolig-avis-'))
const first = feeds.slice(0, 2)
const item = (f: Feed) => ({
  title: 'Ny bro åpnet',
  description: 'Broen ble åpnet i dag.',
  source: f.name,
  category: '',
  feedId: f.id,
  local: false,
  url: f.url,
  published: 100,
  paywall: false,
})
const create = () => {
  let time = 1
  const load = vi.fn(async (f: Feed) => [item(f)])
  const path = dir()
  const open = () => feedStore(path, load, first, () => time)
  return { load, store: open(), open, path, advance: (n: number) => (time += n) }
}
it('har alle ti RSS-kildene, inkludert NRK Norge, Urix, Viten og Kultur', () => {
  expect(feeds).toHaveLength(10)
  expect(feeds.map((f) => f.id)).toEqual([
    'nrk',
    'topp',
    'norge',
    'urix',
    'viten',
    'kultur',
    'vg',
    'tv2',
    'trondelag',
    'adressa',
  ])
  expect(feeds.find((f) => f.id === 'norge')?.url).toBe('https://www.nrk.no/norge/toppsaker.rss')
  expect(feeds.find((f) => f.id === 'urix')?.url).toBe('https://www.nrk.no/urix/toppsaker.rss')
  expect(feeds.filter((f) => f.local).map((f) => f.id)).toEqual(['trondelag', 'adressa'])
  expect(feeds.every((f) => /^https:\/\//.test(f.url))).toBe(true)
  expect(new Set(feeds.map((f) => f.id)).size).toBe(feeds.length)
})
it('leser to kilder parallelt', async () => {
  const { store } = create()
  await store.refresh()
  expect(store.articles.map((a) => a.feedId)).toEqual(['nrk', 'topp'])
})
it('bruker 15 minutters TTL og fornyer ved utløp', async () => {
  const { store, load, advance } = create()
  await store.refresh()
  advance(ttl - 1)
  await store.refresh()
  expect(load).toHaveBeenCalledTimes(2)
  advance(1)
  await store.refresh()
  expect(load).toHaveBeenCalledTimes(4)
})
it('manuell oppdatering omgår TTL', async () => {
  const { store, load } = create()
  await store.refresh()
  await store.refresh(true)
  expect(load).toHaveBeenCalledTimes(4)
})
it('samtidige kall deler samme henting', async () => {
  const { store, load } = create()
  await Promise.all([store.refresh(), store.refresh(true), store.refresh()])
  expect(load).toHaveBeenCalledTimes(2)
  expect(store.refreshing).toBe(false)
})
it('leser fra disk etter omstart', async () => {
  const { store, open, load } = create()
  await store.refresh()
  const next = open()
  expect(next.articles).toEqual(store.articles)
  await next.refresh()
  expect(load).toHaveBeenCalledTimes(2)
})
it('ødelagt hurtiglager blokkerer ikke innlasting', async () => {
  const { path, open } = create()
  writeFileSync(join(path, 'feeds.json'), '{')
  const store = open()
  await store.refresh()
  expect(store.articles).toHaveLength(2)
})
it('én nede påvirker ikke andre kilder', async () => {
  const { store, load } = create()
  load.mockRejectedValueOnce(new Error('HTTP 503'))
  await store.refresh()
  expect(store.status[0].error).toContain('503')
  expect(store.articles[0].feedId).toBe('topp')
})
it('bevarer siste gode kopi ved tomt svar', async () => {
  const { store, load, advance } = create()
  await store.refresh()
  advance(100)
  load.mockResolvedValueOnce([])
  await store.refresh(true)
  expect(store.articles).toHaveLength(2)
  expect(store.status.map((s) => s.fetched)).toEqual([1, 101])
})
it('prøver kun feilede kilder på nytt etter et minutt', async () => {
  const { store, load, advance } = create()
  load.mockRejectedValueOnce(new Error('timeout'))
  await store.refresh()
  advance(60_000)
  await store.refresh()
  expect(load).toHaveBeenCalledTimes(3)
  expect(store.status[0].error).toBeUndefined()
})
const group = { id: 'a', articles: [item(first[0])] }
const summary: Summary = {
  title: 'Bro åpnet',
  lead: 'Broen ble åpnet i dag.',
  paragraphs: ['Broen er åpen for trafikk.', 'Arbeidet tok to år.'],
  section: 'Norge',
}
const run = () => vi.fn(async () => new Map([['a', summary]]))
it('sender ingenting uten nøkkel', async () => {
  const call = run()
  const ai = summarizer('', dir(), call)
  await ai.schedule([group])
  expect(call).not.toHaveBeenCalled()
  expect(ai.status).toBe('off')
})
it('unngår ny betaling ved omstart og ekstra kilder', async () => {
  const call = run(),
    path = dir()
  const ai = summarizer('test', path, call)
  await Promise.all([ai.schedule([group]), ai.schedule([group])])
  const next = summarizer('test', path, call)
  await next.schedule([{ ...group, articles: [item(first[1]), ...group.articles] }])
  expect(call).toHaveBeenCalledTimes(1)
  expect(next.lookup(group)).toEqual(summary)
})
it('reserverer før forespørsel ved ukjent betalingsstatus', async () => {
  const call = run().mockRejectedValue(new Error('timeout'))
  const ai = summarizer('test', dir(), call)
  await ai.schedule([group])
  await ai.schedule([group])
  expect(ai.status).toBe('error')
  expect(call).toHaveBeenCalledTimes(1)
})
it('sporing i lenker endrer ikke betalingsnøkkelen', () => {
  const a = item(first[0])
  expect(storyKey(a)).toBe(storyKey({ ...a, url: a.url + '?utm_medium=rss' }))
})
it('bytter til flash ved ukjent modell og validerer JSON', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response('model unavailable', { status: 404 }))
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: JSON.stringify({ stories: [{ id: 'a', ...summary }] }) } }],
      }),
    )
  vi.stubEnv('DEEPSEEK_MODEL', 'deepseek-chat')
  try {
    expect((await complete([group], 'test', request)).get('a')).toEqual(summary)
    expect(JSON.parse(request.mock.calls[1][1].body).model).toBe('deepseek-flash')
  } finally {
    vi.unstubAllEnvs()
  }
})
it('frigjør reservasjon når API-et avviser nøkkelen før kjøring', async () => {
  const path = dir()
  const rejected = vi.fn().mockResolvedValue(new Response('Unauthorized', { status: 401 }))
  const ai = summarizer('test', path, (groups, key) => complete(groups, key, rejected))
  await ai.schedule([group])
  expect(ai.status).toBe('error')
  const call = run()
  await summarizer('test', path, call).schedule([group])
  expect(call).toHaveBeenCalledOnce()
})
it('sender maks åtte saker i én batch', async () => {
  const call = vi.fn(async (groups: (typeof group)[]) => new Map(groups.map((g) => [g.id, summary])))
  const ai = summarizer('test', dir(), call)
  await ai.schedule(
    Array.from({ length: 10 }, (_, i) => ({
      id: String(i),
      articles: [{ ...item(first[0]), url: 'https://nrk.no/' + i }],
    })),
  )
  expect(call).toHaveBeenCalledOnce()
  expect(call.mock.calls[0][0]).toHaveLength(8)
})
it('husker en ny kilde etter at den første forsvinner fra RSS', async () => {
  const call = run(),
    path = dir()
  const ai = summarizer('test', path, call)
  const later = { id: 'b', articles: [item(first[1])] }
  await ai.schedule([group])
  await ai.schedule([{ ...later, articles: [...later.articles, ...group.articles] }])
  const next = summarizer('test', path, call)
  await next.schedule([later])
  expect(next.lookup(later)).toEqual(summary)
  expect(call).toHaveBeenCalledOnce()
})
it('sender med inntil 16 brødtekstavsnitt og maks 4500 tegn til modellen', async () => {
  const long = 'Dette er et langt brødtekstavsnitt som beskriver saken i detalj. '.repeat(30)
  const body = [
    'Første avsnitt om broen.',
    'Andre avsnitt om broen.',
    'Tredje avsnitt.',
    'Fjerde avsnitt.',
    'Femte avsnitt.',
    ...Array.from({ length: 10 }, (_, i) => `Avsnitt nummer ${i + 6} om broen og trafikken.`),
    'Sekstende avsnitt.',
    long,
  ]
  const withBody = {
    id: 'a',
    articles: [
      {
        ...item(first[0]),
        description: 'Ingress om broen. '.repeat(80),
        body,
      },
    ],
  }
  const request = vi.fn().mockResolvedValue(
    Response.json({
      choices: [{ message: { content: JSON.stringify({ stories: [{ id: 'a', ...summary }] }) } }],
    }),
  )
  await complete([withBody], 'test', request)
  const payload = JSON.parse(request.mock.calls[0][1].body)
  const sources = JSON.parse(payload.messages[1].content)
  const sentBody: string = sources[0].sources[0].body
  expect(sentBody).toContain('Første avsnitt om broen.')
  expect(sentBody).toContain('Sekstende avsnitt.')
  expect(sentBody.length).toBeLessThanOrEqual(4500)
  expect(sources[0].sources[0].ingress.length).toBeLessThanOrEqual(850)
})
it('sender inntil fire kilder per sak til modellen', async () => {
  const many = {
    id: 'a',
    articles: Array.from({ length: 6 }, (_, i) => ({
      ...item(first[0]),
      title: `Bro åpnet ${i}`,
      url: `https://nrk.no/bro-${i}`,
      description: `Kilde nummer ${i} om broen.`,
    })),
  }
  const request = vi.fn().mockResolvedValue(
    Response.json({
      choices: [{ message: { content: JSON.stringify({ stories: [{ id: 'a', ...summary }] }) } }],
    }),
  )
  await complete([many], 'test', request)
  const payload = JSON.parse(request.mock.calls[0][1].body)
  const sources = JSON.parse(payload.messages[1].content)
  expect(sources[0].sources).toHaveLength(4)
  expect(sources[0].sources.map((s: { title: string }) => s.title)).toEqual([
    'Bro åpnet 0',
    'Bro åpnet 1',
    'Bro åpnet 2',
    'Bro åpnet 3',
  ])
})
it('tar vare på arguments fra modellen i hurtiglageret', async () => {
  const withArgs: Summary = {
    ...summary,
    arguments: {
      for: 'Broen gjør hverdagen enklere for innbyggerne og gir kortere reisevei til jobb og skole.',
      against:
        'Broen ble dyrere enn planlagt for kommunen og kostet over 200 millioner kroner mer enn budsjettert.',
    },
  }
  const request = vi.fn().mockResolvedValue(
    Response.json({
      choices: [{ message: { content: JSON.stringify({ stories: [{ id: 'a', ...withArgs }] }) } }],
    }),
  )
  const ai = summarizer('test', dir(), (groups, key) => complete(groups, key, request))
  await ai.schedule([group])
  expect(ai.lookup(group)).toEqual(withArgs)
})
it('sender tom body når artikkelen mangler brødtekst', async () => {
  const request = vi.fn().mockResolvedValue(
    Response.json({
      choices: [{ message: { content: JSON.stringify({ stories: [{ id: 'a', ...summary }] }) } }],
    }),
  )
  await complete([group], 'test', request)
  const payload = JSON.parse(request.mock.calls[0][1].body)
  const sources = JSON.parse(payload.messages[1].content)
  expect(sources[0].sources[0].body).toBe('')
})

// ---------------------------------------------------------------------------
// Google Gemini API
// ---------------------------------------------------------------------------

const geminiResponse = (content: unknown) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(content) }] } }] })

it('velger Gemini først når GEMINI_API_KEY eller GOOGLE_API_KEY er satt', () => {
  expect(aiSettings({ GEMINI_API_KEY: 'g-key' })).toEqual({ key: 'g-key', provider: 'gemini' })
  expect(aiSettings({ GOOGLE_API_KEY: ' google-key ' })).toEqual({ key: 'google-key', provider: 'gemini' })
  expect(aiSettings({ GEMINI_API_KEY: 'g', GOOGLE_API_KEY: 'g2', DEEPSEEK_API_KEY: 'd' })).toEqual({
    key: 'g',
    provider: 'gemini',
  })
  expect(aiSettings({ GEMINI_API_KEY: '   ', DEEPSEEK_API_KEY: 'd' })).toEqual({
    key: 'd',
    provider: 'deepseek',
  })
  expect(aiSettings({ DEEPSEEK_API_KEY: 'd' })).toEqual({ key: 'd', provider: 'deepseek' })
  expect(aiSettings({})).toEqual({ key: '', provider: 'deepseek' })
})

it('kaller Google Gemini API med gemini-flash-lite-latest, systeminstruks og JSON-modus', async () => {
  const request = vi.fn().mockResolvedValue(geminiResponse({ stories: [{ id: 'a', ...summary }] }))
  vi.stubEnv('GEMINI_API_KEY', 'gem-key')
  vi.stubEnv('GEMINI_MODEL', '')
  try {
    expect(detectProvider()).toBe('gemini')
    const result = await complete([group], 'gem-key', request)
    expect(result.get('a')).toEqual(summary)
    expect(request).toHaveBeenCalledOnce()
    const [url, init] = request.mock.calls[0]
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent?key=gem-key',
    )
    expect(init.method).toBe('POST')
    expect(init.headers['Content-Type']).toBe('application/json')
    const payload = JSON.parse(init.body)
    expect(payload.systemInstruction.parts[0].text).toContain('norsk avisredaktør')
    expect(payload.contents[0].role).toBe('user')
    expect(payload.generationConfig).toMatchObject({ temperature: 0, responseMimeType: 'application/json' })
    const sources = JSON.parse(payload.contents[0].parts[0].text)
    expect(sources[0].id).toBe('a')
    expect(sources[0].sources[0].title).toBe('Ny bro åpnet')
    expect(sources[0].sources[0].body).toBe('')
  } finally {
    vi.unstubAllEnvs()
  }
})

it('bruker GOOGLE_API_KEY og respekterer GEMINI_MODEL', async () => {
  const request = vi.fn().mockResolvedValue(geminiResponse({ stories: [{ id: 'a', ...summary }] }))
  vi.stubEnv('GEMINI_API_KEY', '')
  vi.stubEnv('GOOGLE_API_KEY', 'google-key')
  vi.stubEnv('DEEPSEEK_API_KEY', '')
  vi.stubEnv('GEMINI_MODEL', 'gemini-2.5-flash-lite')
  try {
    expect(aiSettings()).toEqual({ key: 'google-key', provider: 'gemini' })
    expect(detectProvider()).toBe('gemini')
    const result = await complete([group], 'google-key', request)
    expect(result.get('a')).toEqual(summary)
    expect(request.mock.calls[0][0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=google-key',
    )
  } finally {
    vi.unstubAllEnvs()
  }
})

it('Gemini returnerer tomt Map for ugyldig eller tomt modelsvar', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: 'ikke json' }] } }] }))
    .mockResolvedValueOnce(Response.json({ candidates: [] }))
  expect((await complete([group], 'gem-key', request, 'gemini')).size).toBe(0)
  expect((await complete([group], 'gem-key', request, 'gemini')).size).toBe(0)
})

it('Gemini-kall lagrer svaret i hurtiglageret', async () => {
  const request = vi.fn().mockResolvedValue(geminiResponse({ stories: [{ id: 'a', ...summary }] }))
  const ai = summarizer('gem-key', dir(), (groups, key) => complete(groups, key, request, 'gemini'))
  await ai.schedule([group])
  expect(ai.lookup(group)).toEqual(summary)
  expect(ai.status).toBe('active')
  expect(request).toHaveBeenCalledOnce()
})

it('frigjør reservasjonen når Gemini avviser nøkkelen', async () => {
  const path = dir()
  const rejected = vi.fn().mockResolvedValue(new Response('API key not valid', { status: 400 }))
  const ai = summarizer('gem-key', path, (groups, key) => complete(groups, key, rejected, 'gemini'))
  await ai.schedule([group])
  expect(ai.status).toBe('error')
  expect(ai.lookup(group)).toBeUndefined()
  const call = run()
  await summarizer('gem-key', path, call).schedule([group])
  expect(call).toHaveBeenCalledOnce()
})

it('beholder reservasjonen når Gemini feiler med serverfeil', async () => {
  const request = vi.fn().mockResolvedValue(new Response('Internal error', { status: 500 }))
  const path = dir()
  const ai = summarizer('gem-key', path, (groups, key) => complete(groups, key, request, 'gemini'))
  await ai.schedule([group])
  await ai.schedule([group])
  expect(ai.status).toBe('error')
  expect(request).toHaveBeenCalledOnce()
})

it('kobler Gemini-svar i flere deler til riktig sak med lang id', async () => {
  const input = [
    { ...group, id: '0123456789abcdef' },
    { ...group, id: 'fedcba9876543210' },
  ]
  const text = JSON.stringify({ stories: [{ id: 'b', ...summary }] })
  const request = vi.fn().mockResolvedValue(
    Response.json({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: 'irrelevant' },
              { text: text.slice(0, 15) },
              { text: text.slice(15) },
            ],
          },
        },
      ],
    }),
  )
  const result = await complete(input, 'test', request, 'gemini')
  expect(result.get(input[1].id)).toEqual(summary)
  expect(result.has(input[0].id)).toBe(false)
})

it('prøver enkelt JSON-format når modellen avviser skjemaet', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response('', { status: 400 }))
    .mockResolvedValueOnce(geminiResponse({ stories: [{ id: 'a', ...summary }] }))
  vi.stubEnv('GEMINI_MODEL', '')
  try {
    expect((await complete([group], 'test', request, 'gemini')).get('a')).toEqual(summary)
    expect(JSON.parse(request.mock.calls[1][1].body).generationConfig.responseSchema).toBeUndefined()
  } finally {
    vi.unstubAllEnvs()
  }
})
