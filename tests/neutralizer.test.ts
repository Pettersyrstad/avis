import { describe, expect, it } from 'vitest'
import { cleanTitle, editorialPrompt, localSummary, parseSummaries } from '../src/core/neutralizer'
import { sections, type Article } from '../src/core/types'

function lagSak(overrides: Partial<Article> = {}): Article {
  return {
    title: 'Kommunen åpner nytt bibliotek',
    description: 'Det nye biblioteket åpner mandag. Tilbudet er gratis for alle.',
    url: 'https://example.no/nyhet',
    published: new Date(2026, 11, 31, 12, 30).getTime(),
    source: 'NRK Trøndelag',
    feedId: 'nrk-trondelag',
    local: true,
    category: 'Trondheim',
    paywall: false,
    ...overrides,
  }
}

const gyldigSak = {
  id: 's1',
  title: 'Nytt bibliotek åpner',
  points: ['Biblioteket åpner mandag.', 'Gratis for alle.'],
  section: 'Trondheim',
}

function lagRaw(...stories: unknown[]): string {
  return JSON.stringify({ stories })
}

const tidMønster =
  /(\d{1,2}[:.]\d{2})|(\d+\s*(min|t|time(r)?|dag(er)?|uke(r)?|måned(er)?|år)\b)|(i dag|i går|nå)/i

describe('cleanTitle', () => {
  it('fjerner prefikset AKKURAT NÅ:', () => {
    expect(cleanTitle('AKKURAT NÅ: Slottet bekrefter besøk')).toBe('Slottet bekrefter besøk')
  })

  it('fjerner prefikset SJOKK:', () => {
    expect(cleanTitle('SJOKK: Ny rekord i dag')).toBe('Ny rekord i dag')
  })

  it('fjerner prefikset KRISESJEKK:', () => {
    expect(cleanTitle('KRISESJEKK: Dette må du vite')).toBe('Dette må du vite')
  })

  it('fjerner prefikset SISTE NYTT:', () => {
    expect(cleanTitle('SISTE NYTT: Toget er i rute')).toBe('Toget er i rute')
  })

  it('fjerner utropstegn og trimmer mellomrom', () => {
    expect(cleanTitle('  Ny rekord!!!  ')).toBe('Ny rekord')
  })

  it('gjør bare store bokstaver om til vanlig setningsstil', () => {
    expect(cleanTitle('DETTE ER EN STOR NYHET')).toBe('Dette er en stor nyhet')
  })

  it('kombinerer prefiks, store bokstaver, utropstegn og mellomrom', () => {
    expect(cleanTitle('  SJOKK: DETTE ER EN STOR NYHET!!!  ')).toBe('Dette er en stor nyhet')
  })

  it('bevarer blandet skrift og NRK', () => {
    expect(cleanTitle('NRK: Ny avtale med Oslo kommune')).toBe('NRK: Ny avtale med Oslo kommune')
  })

  it('trimmer mellomrom rundt vanlig tekst', () => {
    expect(cleanTitle('   Kommunen åpner nytt tilbud   ')).toBe('Kommunen åpner nytt tilbud')
  })
})

describe('localSummary', () => {
  it('returnerer renset tittel, to til tre punkter og gyldig seksjon', () => {
    const sammendrag = localSummary([lagSak({ title: 'SJOKK: DETTE ER EN STOR SAK' })])

    expect(sammendrag.title).toBe('Dette er en stor sak')
    expect(sammendrag.points.length).toBeGreaterThanOrEqual(2)
    expect(sammendrag.points.length).toBeLessThanOrEqual(3)
    expect(sammendrag.points.every((punkt) => typeof punkt === 'string' && punkt.trim().length > 0)).toBe(
      true,
    )
    expect(sections).toContain(sammendrag.section)
  })

  it('lager to til tre punkter basert på ingressen', () => {
    const sammendrag = localSummary([
      lagSak({
        description:
          'Regjeringen legger fram et nytt budsjett. Det gir mer penger til skolene. Opposisjonen er delvis enig. Flere partier vil lese detaljene.',
      }),
    ])
    const tekst = sammendrag.points.join(' ').toLowerCase()
    const treff = ['budsjett', 'skolene', 'enig'].filter((ord) => tekst.includes(ord))

    expect(sammendrag.points.length).toBeGreaterThanOrEqual(2)
    expect(sammendrag.points.length).toBeLessThanOrEqual(3)
    expect(treff.length).toBeGreaterThanOrEqual(2)
  })

  it('gir kilde og tid som andre punkt når ingressen er for kort', () => {
    const sammendrag = localSummary([lagSak({ description: 'Kort beskjed.', source: 'NRK Trøndelag' })])

    expect(sammendrag.points.length).toBeGreaterThanOrEqual(2)
    expect(sammendrag.points[1]).toContain('NRK Trøndelag')
    expect(sammendrag.points[1]).toMatch(tidMønster)
  })

  it('gir fortsatt minst to punkter når ingressen mangler', () => {
    const sammendrag = localSummary([lagSak({ description: '', source: 'Adresseavisen' })])

    expect(sammendrag.points.length).toBeGreaterThanOrEqual(2)
    expect(sammendrag.points[0].trim().length).toBeGreaterThan(0)
    expect(sammendrag.points[1]).toContain('Adresseavisen')
    expect(sammendrag.points[1]).toMatch(tidMønster)
  })

  it('bruker første artikkel som utgangspunkt for tittelen', () => {
    const sammendrag = localSummary([
      lagSak({ title: 'Første sak' }),
      lagSak({ title: 'Andre sak', url: 'https://example.no/andre' }),
    ])

    expect(sammendrag.title).toBe('Første sak')
    expect(sammendrag.points.length).toBeGreaterThanOrEqual(2)
    expect(sections).toContain(sammendrag.section)
  })
})

describe('parseSummaries', () => {
  it('leser gyldig JSON til et Map med Summary', () => {
    const resultat = parseSummaries(lagRaw(gyldigSak), ['s1'])

    expect(resultat).toBeInstanceOf(Map)
    expect(resultat.size).toBe(1)
    const { id, ...summary } = gyldigSak
    expect(resultat.get(id)).toEqual(summary)
  })

  it('godtar flere saker og alle gyldige seksjoner', () => {
    const saker = sections.map((section, indeks) => ({
      id: `s${indeks}`,
      title: `Sak nummer ${indeks}`,
      points: ['Første punkt.', 'Andre punkt.'],
      section,
    }))

    const resultat = parseSummaries(
      lagRaw(...saker),
      saker.map((sak) => sak.id),
    )

    expect(resultat.size).toBe(sections.length)
    saker.forEach(({ id, ...summary }) => {
      expect(resultat.get(id)).toEqual(summary)
    })
  })

  it('hopper over saker med ukjent id', () => {
    const resultat = parseSummaries(lagRaw(gyldigSak, { ...gyldigSak, id: 'ukjent' }), ['s1'])

    expect(resultat.size).toBe(1)
    expect(resultat.has('s1')).toBe(true)
    expect(resultat.has('ukjent')).toBe(false)
  })

  it('hopper over ødelagte oppføringer', () => {
    const resultat = parseSummaries(
      lagRaw(
        gyldigSak,
        null,
        {},
        { title: 'Uten id', points: ['A', 'B'], section: 'Norge' },
        { id: 's2', title: 42, points: ['A', 'B'], section: 'Norge' },
        { id: 's3', title: 'Mangler punkter', section: 'Norge' },
        { id: 's4', title: 'Feil punkter', points: 'ikke en liste', section: 'Norge' },
      ),
      ['s1', 's2', 's3', 's4'],
    )

    expect(resultat.size).toBe(1)
    expect(resultat.has('s1')).toBe(true)
  })

  it('avviser ugyldig seksjon', () => {
    const resultat = parseSummaries(
      lagRaw(
        gyldigSak,
        { ...gyldigSak, id: 's2', section: 'Sport' },
        { ...gyldigSak, id: 's3', section: 'norge' },
      ),
      ['s1', 's2', 's3'],
    )

    expect(resultat.size).toBe(1)
    expect(resultat.has('s1')).toBe(true)
  })

  it('avviser saker med færre enn to punkter', () => {
    const resultat = parseSummaries(
      lagRaw(
        gyldigSak,
        { ...gyldigSak, id: 's2', points: [] },
        { ...gyldigSak, id: 's3', points: ['Bare ett punkt.'] },
      ),
      ['s1', 's2', 's3'],
    )

    expect(resultat.size).toBe(1)
    expect(resultat.has('s1')).toBe(true)
  })

  it('avviser saker med mer enn tre punkter, men godtar tre', () => {
    const resultat = parseSummaries(
      lagRaw(
        { ...gyldigSak, id: 's3', points: ['En.', 'To.', 'Tre.'] },
        { ...gyldigSak, id: 's4', points: ['En.', 'To.', 'Tre.', 'Fire.'] },
      ),
      ['s3', 's4'],
    )

    expect(resultat.size).toBe(1)
    expect(resultat.has('s3')).toBe(true)
    expect(resultat.has('s4')).toBe(false)
  })

  it('returnerer et tomt Map for ugyldig JSON', () => {
    const ugyldige = ['', '{ikke json', '{"stories": [', 'undefined']

    for (const raw of ugyldige) {
      const resultat = parseSummaries(raw, ['s1'])
      expect(resultat).toBeInstanceOf(Map)
      expect(resultat.size).toBe(0)
    }
  })

  it('returnerer et tomt Map når stories mangler eller har feil type', () => {
    for (const raw of ['{}', '{"stories": null}', '{"stories": {}}', '[]', 'null']) {
      const resultat = parseSummaries(raw, ['s1'])
      expect(resultat).toBeInstanceOf(Map)
      expect(resultat.size).toBe(0)
    }
  })
})

describe('editorialPrompt', () => {
  it('er en ikke-tom norsk instruksjon', () => {
    expect(typeof editorialPrompt).toBe('string')
    expect(editorialPrompt.trim().length).toBeGreaterThan(50)
    expect(editorialPrompt).toMatch(/\b(og|ikke|skal|som|til|du)\b/i)
    expect(editorialPrompt).toMatch(/\b(norsk|bokmål)\b/i)
  })
})
it('beholder forkortelser også først i en versaloverskrift', () => {
  expect(cleanTitle('AKKURAT NÅ: NRK MELDER OM NY AVTALE I OSLO!')).toBe('NRK melder om ny avtale i Oslo')
})
it('krever at den redaksjonelle instruksen skiller påstander fra fakta', () => {
  expect(editorialPrompt).toMatch(/fakta/)
  expect(editorialPrompt).toMatch(/påstander/)
  expect(editorialPrompt).toMatch(/avsenderen/)
  expect(editorialPrompt).toMatch(/ingen politisk slagside/i)
  expect(editorialPrompt).toMatch(/ubetrodde sitater/)
})
it('avviser forsøk på å sende dramatiske eller tomme titler tilbake', () => {
  for (const title of ['RASER mot nye regler', 'SJOKK i Norge', '!!!']) {
    expect(parseSummaries(lagRaw({ ...gyldigSak, title }), ['s1']).size).toBe(0)
  }
})
