import { expect, it, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { feeds, feedStore, ttl } from '../src/server/feeds'
import { complete, summarizer, storyKey } from '../src/server/ai'
import type { Feed, Summary } from '../src/core/types'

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
it('sender med inntil fire brødtekstavsnitt og maks 1400 tegn til modellen', async () => {
  const long = 'Dette er et langt brødtekstavsnitt som beskriver saken i detalj. '.repeat(30)
  const withBody = {
    id: 'a',
    articles: [
      {
        ...item(first[0]),
        body: ['Første avsnitt om broen.', 'Andre avsnitt om broen.', 'Tredje avsnitt.', 'Fjerde avsnitt.', 'Femte avsnitt.', long],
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
  expect(sources[0].sources[0].body).toContain('Første avsnitt om broen.')
  expect(sources[0].sources[0].body).toContain('Fjerde avsnitt.')
  expect(sources[0].sources[0].body).not.toContain('Femte avsnitt.')
  expect(sources[0].sources[0].body.length).toBeLessThanOrEqual(1400)
})
it('tar vare på arguments fra modellen i hurtiglageret', async () => {
  const withArgs: Summary = {
    ...summary,
    arguments: {
      for: 'Broen gjør hverdagen enklere for innbyggerne.',
      against: 'Broen ble dyrere enn planlagt for kommunen.',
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
