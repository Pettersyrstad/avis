import { it, expect } from 'vitest'
import { prepare, story } from '../src/server/edition'
import { summarizer } from '../src/server/ai'
import { inTrondheim } from '../src/core/neutralizer'
import type { Article } from '../src/core/types'
const now = Date.now()
const article: Article = {
  title: 'Biblioteket åpner igjen',
  description: 'Det nye bygget ligger i Midtbyen i Trondheim.',
  source: 'NRK',
  published: now,
  url: 'https://nrk.no/a',
  category: 'Kultur',
  local: false,
  feedId: 'topp',
  paywall: false,
}
const params = new URLSearchParams()
it('ignorerer off-parameteren for NRK toppsaker', () => {
  expect(prepare([article], new URLSearchParams('off=nrk'))).toHaveLength(1)
})
it('ignorerer off-parameteren for alle lokale strømmer', () => {
  const local = [
    {
      ...article,
      title: 'Ny skole åpner på Byåsen',
      description: 'Skolen ligger på Byåsen i Trondheim.',
      feedId: 'adressa',
      local: true,
      url: 'https://adressa.no/a',
    },
    {
      ...article,
      title: 'Nytt sykehus åpner på Lade',
      description: 'Sykehuset ligger på Lade i Trondheim.',
      feedId: 'trondelag',
      local: true,
      url: 'https://nrk.no/trondelag',
    },
  ]
  expect(prepare(local, new URLSearchParams('off=local'))).toHaveLength(2)
  expect(prepare(local, new URLSearchParams('off=adressa,trondelag'))).toHaveLength(2)
})
it('ignorerer off-parameteren også når den lister alle kilder', () => {
  const items = [
    { ...article, title: 'Ny skole i Oslo', description: 'Skolen åpner mandag i Oslo.', feedId: 'nrk', local: false, url: 'https://nrk.no/1' },
    { ...article, title: 'Ny skole i Bergen', description: 'Skolen åpner mandag i Bergen.', feedId: 'vg', local: false, url: 'https://vg.no/2', source: 'VG' },
    { ...article, title: 'Ny skole i Tromsø', description: 'Skolen åpner mandag i Tromsø.', feedId: 'tv2', local: false, url: 'https://tv2.no/3', source: 'TV 2' },
  ]
  expect(prepare(items, new URLSearchParams('off=nrk,vg,tv2,local'))).toHaveLength(3)
})
it('beholder alle kilder selv om sport-parameteren står på', () => {
  const items = [
    article,
    { ...article, title: 'Ny skole i Oslo', description: 'Skolen åpner mandag i Oslo.', feedId: 'vg', source: 'VG', url: 'https://vg.no/1' },
  ]
  expect(prepare(items, new URLSearchParams('sport=1'))).toHaveLength(2)
})
it('skjuler sport selv når sport-parameteren er satt', () => {
  const sport = { ...article, title: 'Rosenborg vant 2-1', description: 'Kampen ble spilt søndag kveld.', category: 'Sport' }
  expect(prepare([sport], new URLSearchParams('sport=1'))).toHaveLength(0)
  expect(prepare([sport])).toHaveLength(0)
})
it('kan kalles uten params for bakoverkompatibilitet', () => {
  expect(prepare([article])).toHaveLength(1)
})
it('viser også lokalsaker omtalt i nasjonale kilder', () => {
  expect(story(prepare([article], params)[0], summarizer()).local).toBe(true)
})
it('skiller Trøndelag fra Trondheim', () => {
  expect(inTrondheim({ ...article, local: true, description: 'Hendelsen skjedde i Namsos.' })).toBe(false)
})
it('utelater saker over tre døgn', () => {
  expect(prepare([{ ...article, published: now - 73 * 3600_000 }], params, now)).toHaveLength(0)
})
it('viser bare én lenke per kilde i et kluster', () => {
  const stories = prepare(
    [
      article,
      { ...article, url: 'https://nrk.no/b' },
      { ...article, source: 'VG', feedId: 'vg', url: 'https://vg.no/c' },
    ],
    params,
  )
  expect(stories).toHaveLength(1)
  expect(story(stories[0], summarizer()).links.map((l) => l.source)).toEqual(['NRK', 'VG'])
})
it('samler driftsmeldinger og velger den nyeste statusen', () => {
  const items = [
    { ...article, title: 'Bergensbanen stengt', description: 'Trafikken står mellom Voss og Bergen.' },
    {
      ...article,
      title: 'Bergensbana open att',
      description: 'Feilen på bana ved Bergen er retta.',
      url: 'https://nrk.no/ny',
      published: now + 2 * 3600_000,
    },
  ]
  const groups = prepare(items, params, now + 2 * 3600_000)
  expect(groups).toHaveLength(1)
  expect(groups[0].articles[0].title).toContain('open att')
})
it('kobler et nødvarsel til brann på samme sted', () => {
  const items = [
    {
      ...article,
      title: 'Bilbrann ved en butikk',
      description: 'Flere biler tok fyr på Flatåsen i Trondheim.',
    },
    {
      ...article,
      title: 'Nødvarsel i Trondheim',
      description: 'Det brant i flere biler på Flatåsen.',
      url: 'https://vg.no/a',
    },
  ]
  expect(prepare(items, params)).toHaveLength(1)
})
it('gir ferske norske saker plass i topp åtte uten å fjerne utenrikssaker', () => {
  const input = [
    'Tyrkia',
    'Japan',
    'Italia',
    'Sverige',
    'Kina',
    'India',
    'Oslo',
    'Drammen',
    'Bergen',
    'Tromsø',
    'Voss',
  ].map((place, i) => ({
    ...article,
    title: 'Hendelse i ' + place,
    description: 'Lokale myndigheter undersøker saken i ' + place + '.',
    url: 'https://nrk.no/' + i,
    published: now - i * 60_000,
  }))
  const sorted = prepare(input, params, now)
  expect(sorted).toHaveLength(11)
  expect(sorted.slice(0, 8).filter((g) => g.articles[0].published > now - 6 * 60_000)).toHaveLength(3)
  expect(prepare(input.slice(0, 6), params, now)).toHaveLength(6)
})
it('fletter inn hentet brødtekst før localSummary', () => {
  const item = {
    ...article,
    title: 'Ny skole åpner i Trondheim',
    description: 'Den nye skolen åpner mandag.',
  }
  const body = [
    'Skolen ligger i Midtbyen og har plass til 400 elever fra høsten av.',
    'Rektoren sier at undervisningen starter klokken åtte mandag morgen.',
  ]
  const groups = prepare([item], params)
  const withBody = story(groups[0], summarizer(), (a) => (a.url === item.url ? body : undefined))
  expect(withBody.lead).toBe('Den nye skolen åpner mandag.')
  expect(withBody.paragraphs.join(' ')).toContain('400 elever')
  expect(withBody.paragraphs.join(' ')).toContain('Rektoren')
  expect(withBody.ai).toBe(false)
})
it('bruker brødtekst som allerede ligger på artikkelen når bodyLookup ikke gir noe', () => {
  const item = {
    ...article,
    title: 'Ny skole åpner i Trondheim',
    description: 'Den nye skolen åpner mandag.',
    body: ['Skolen ligger i Midtbyen og har plass til 400 elever fra høsten av.'],
  }
  const groups = prepare([item], params)
  const storyWithoutLookup = story(groups[0], summarizer())
  expect(storyWithoutLookup.paragraphs.join(' ')).toContain('400 elever')
  const storyWithEmptyLookup = story(groups[0], summarizer(), () => undefined)
  expect(storyWithEmptyLookup.paragraphs.join(' ')).toContain('400 elever')
})
it('foretrekker AI-sammendrag når det finnes', () => {
  const summary = {
    title: 'Ny skole åpner',
    lead: 'Den nye skolen slår opp dørene mandag.',
    paragraphs: ['Skolen har plass til 400 elever.'],
    section: 'Trondheim' as const,
  }
  const fakeAi = {
    lookup: () => summary,
    schedule: async () => {},
    status: 'active' as const,
  }
  const groups = prepare([article], params)
  const result = story(groups[0], fakeAi as unknown as ReturnType<typeof summarizer>, () => ['Ubrukt brødtekst.'])
  expect(result.title).toBe('Ny skole åpner')
  expect(result.lead).toBe('Den nye skolen slår opp dørene mandag.')
  expect(result.ai).toBe(true)
})
