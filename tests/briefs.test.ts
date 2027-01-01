import { expect, it } from 'vitest'
import { parseBriefs } from '../src/server/overlooked'

const renten = {
  title: 'Norges Bank holder styringsrenten uendret',
  url: 'https://example.no/renten',
  source: 'NRK',
  description: 'Sentralbanken beholder renten på fire prosent.',
}

const utleie = {
  title: 'Regjeringen foreslår nye regler for utleie',
  url: 'https://example.no/utleie',
  source: 'VG',
  description: 'Forslaget skal gjøre leiemarkedet mer forutsigbart.',
}

it('beholder riktig URL når briefene kommer i omvendt rekkefølge', () => {
  const raw = JSON.stringify({
    items: [
      {
        id: 1,
        title: 'Regjeringen vil stramme inn utleiemarkedet',
        points: ['Nye regler skal gjøre det tryggere for leietakere.'],
      },
      {
        id: 0,
        title: 'Norges Bank lar styringsrenten stå',
        points: ['Renten holdes uendret på fire prosent.'],
      },
    ],
  })
  const result = parseBriefs(raw, [renten, utleie])
  expect(result).toHaveLength(2)
  expect(Object.fromEntries(result.map((r) => [r.title, r.url]))).toEqual({
    'Regjeringen vil stramme inn utleiemarkedet': 'https://example.no/utleie',
    'Norges Bank lar styringsrenten stå': 'https://example.no/renten',
  })
})

it('gir ingen notis ved ugyldig id', () => {
  const raw = JSON.stringify({
    items: [{ id: 2, title: 'Norsk tittel', points: ['Dette er en konkret norsk setning.'] }],
  })
  expect(parseBriefs(raw, [renten, utleie])).toEqual([])
})

it('gir ingen notis ved ugyldig json', () => {
  expect(parseBriefs('{"items": [', [renten])).toEqual([])
})

it('gir ingen notis når briefen mangler punkter', () => {
  const uten = JSON.stringify({ items: [{ id: 0, title: 'Norsk tittel' }] })
  const tomme = JSON.stringify({ items: [{ id: 0, title: 'Norsk tittel', points: [] }] })
  expect(parseBriefs(uten, [renten])).toEqual([])
  expect(parseBriefs(tomme, [renten])).toEqual([])
})

it('gir ingen notis når tittelen er identisk med den engelske originalen', () => {
  const original = {
    title: 'Norway sets new climate target for 2035',
    url: 'https://example.no/klima',
    source: 'Reuters',
    description: 'The government promises deeper emission cuts.',
  }
  const raw = JSON.stringify({
    items: [
      {
        id: 0,
        title: 'Norway sets new climate target for 2035',
        points: ['Regjeringen lover lavere utslipp innen 2035.'],
      },
    ],
  })
  expect(parseBriefs(raw, [original])).toEqual([])
})

it('gir ingen notis når eneste punkt er fyllpunktet', () => {
  const raw = JSON.stringify({
    items: [
      {
        id: 0,
        title: 'Norsk tittel',
        points: ['Internasjonal nyhet fra et nyhetsbyrå som ikke er på norske forsider.'],
      },
    ],
  })
  expect(parseBriefs(raw, [renten])).toEqual([])
})
