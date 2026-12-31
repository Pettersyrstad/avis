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
it('skjuler også NRK toppsaker med NRK-bryteren', () => {
  expect(prepare([article], new URLSearchParams('off=nrk'))).toHaveLength(0)
})
it('slår av begge lokale strømmer uavhengig av NRK', () => {
  const local = ['adressa', 'trondelag'].map((feedId) => ({ ...article, feedId, local: true }))
  expect(prepare(local, new URLSearchParams('off=local'))).toHaveLength(0)
  expect(prepare(local, new URLSearchParams('off=nrk'))).toHaveLength(1)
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
