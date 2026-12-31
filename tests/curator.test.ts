import { expect, it } from 'vitest'
import { clusterArticles, isNoise } from '../src/core/newsCurator'
import type { Article } from '../src/core/types'
const article = (title: string, source = 'NRK', category = 'Nyheter'): Article => ({
  title,
  source,
  category,
  url: 'https://example.no/' + source,
  feedId: source,
  description: '',
  published: 1,
  local: false,
  paywall: false,
})
it.each([
  'Derfor må du sjekke mobilen',
  'Sjokk-beskjed fra klubben',
  'Raser mot kommunen',
  'Kjendis viser frem hjemmet',
  'Reality-profil røper nytt forhold',
  'Nytt fra Love Island',
  'Test av vinterdekk',
  'Best i test denne måneden',
  'Betalt innhold fra banken',
  'Vi har testet de nyeste skoene',
  'Kronikk: Skolepolitikken i Oslo',
  'Se videoen fra turen',
  'Du vil aldri tro hva som skjedde',
  'Maskorama er tilbake',
  'Rosenborg vant 2-1',
  'Finalen i Premier League',
  'Dagens fotballresultater',
])('fjerner %s', (title) => expect(isNoise(article(title))).toBe(true))
it.each([
  'Ny skole i Trondheim',
  'Politiet etterforsker brann',
  'Strømprisene går ned',
  'Regjeringen foreslår nye regler',
  'Nye tester på sykehuset',
  'Kraftig vind i Trøndelag',
])('beholder %s', (title) => expect(isNoise(article(title))).toBe(false))
it('sport er valgfritt', () => {
  const a = article('Vant finalen', 'VG', 'Sport')
  expect(isNoise(a)).toBe(true)
  expect(isNoise(a, true)).toBe(false)
  expect(isNoise(article('Annonse: Fotball'), true)).toBe(true)
})
it('samler tre ulike overskrifter fra NRK, VG og TV 2', () => {
  const groups = clusterArticles([
    article('Ny bro åpnet i Trondheim sentrum'),
    article('Åpnet ny bro i Trondheim sentrum', 'VG'),
    article('Trondheim sentrum fikk ny bro – åpnet i dag', 'TV 2'),
  ])
  expect(groups).toHaveLength(1)
  expect(groups[0].map((a) => a.source)).toEqual(['NRK', 'VG', 'TV 2'])
})
it('skiller steder', () =>
  expect(clusterArticles([article('Brann i Bergen'), article('Brann i Trondheim', 'VG')])).toHaveLength(2))
it('skiller tidspunkt', () =>
  expect(
    clusterArticles([
      article('Brann i Bergen'),
      { ...article('Brann i Bergen', 'VG'), published: 2 * 86400_000 },
    ]),
  ).toHaveLength(2))
it('fjerner doble lenker', () =>
  expect(clusterArticles([article('Sak A'), article('Sak B')]).flat()).toHaveLength(1))
it('tomt utvalg gir tom liste', () => expect(clusterArticles([])).toEqual([]))
it('beholder trafikkmeldinger selv om de omtaler en fotballtur', () => {
  expect(isNoise(article('Glatte veier for folk på fotballtur', 'NRK', 'Trafikk'))).toBe(false)
})
