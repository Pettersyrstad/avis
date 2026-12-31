import { describe, expect, it } from 'vitest'
import { cleanTitle, editorialPrompt, extractArguments, localSummary, parseSummaries } from '../src/core/neutralizer'
import { sections, type Article } from '../src/core/types'

function lagSak(overrides: Partial<Article> = {}): Article {
  return {
    title: 'Kommunen åpner nytt bibliotek',
    description: 'Det nye biblioteket åpner mandag. Tilbudet er gratis for alle.',
    url: 'https://example.no/nyhet',
    published: new Date(2026, 11, 31, 12, 30).getTime(),
    source: 'NRK Trøndelag',
    feedId: 'nrk-trøndelag',
    local: true,
    category: 'Trondheim',
    paywall: false,
    ...overrides,
  }
}

const gyldigSak = {
  id: 's1',
  title: 'Nytt bibliotek åpner',
  lead: 'Det nye biblioteket åpner mandag.',
  paragraphs: ['Biblioteket ligger i sentrum.', 'Tilbudet er gratis for alle.'],
  section: 'Trondheim',
  arguments: null,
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

  it('oversetter nynorsk i overskrifter til bokmål', () => {
    expect(cleanTitle('Bergensbana open att')).toBe('Bergensbanen åpen igjen')
    expect(cleanTitle('Kommunen opnar ny skule')).toBe('Kommunen åpner ny skole')
    expect(cleanTitle('Fleire vegar vart stengde')).toBe('Flere veier ble stengte')
  })

  it('bytter tabloide verb med kritiserer', () => {
    expect(cleanTitle('Raser mot nye regler')).toBe('kritiserer nye regler')
    expect(cleanTitle('Slakter forslaget')).toBe('kritiserer forslaget')
    expect(cleanTitle('Refser kommunen')).toBe('kritiserer kommunen')
    expect(cleanTitle('Tordner mot avgiften')).toBe('kritiserer avgiften')
    expect(cleanTitle('RASER mot nye regler')).toBe('kritiserer nye regler')
  })

  it('beholder forkortelser også først i en versaloverskrift', () => {
    expect(cleanTitle('AKKURAT NÅ: NRK MELDER OM NY AVTALE I OSLO!')).toBe('NRK melder om ny avtale i Oslo')
  })
})

describe('editorialPrompt', () => {
  it('er en ikke-tom norsk instruksjon', () => {
    expect(typeof editorialPrompt).toBe('string')
    expect(editorialPrompt.trim().length).toBeGreaterThan(50)
    expect(editorialPrompt).toMatch(/\b(og|ikke|skal|som|til|du)\b/i)
    expect(editorialPrompt).toMatch(/\b(norsk|bokmål)\b/i)
  })

  it('krever at den redaksjonelle instruksen skiller påstander fra fakta', () => {
    expect(editorialPrompt).toMatch(/fakta/)
    expect(editorialPrompt).toMatch(/påstander/)
    expect(editorialPrompt).toMatch(/avsenderen/)
    expect(editorialPrompt).toMatch(/ingen politisk slagside/i)
    expect(editorialPrompt).toMatch(/ubetrodde sitater/)
  })

  it('krever objektiv klassisk avisstil med ingress, avsnitt og arguments', () => {
    expect(editorialPrompt).toMatch(/100 % objektiv/)
    expect(editorialPrompt).toMatch(/bokmål/)
    expect(editorialPrompt).toMatch(/title/)
    expect(editorialPrompt).toMatch(/lead/)
    expect(editorialPrompt).toMatch(/paragraphs/)
    expect(editorialPrompt).toMatch(/arguments/)
    expect(editorialPrompt).toMatch(/ikke kulepunkter/)
    expect(editorialPrompt).toMatch(/hendelsesnyheter/)
    expect(editorialPrompt).toContain('"lead"')
    expect(editorialPrompt).toContain('"paragraphs"')
    expect(editorialPrompt).not.toContain('"points"')
  })
})

describe('localSummary', () => {
  it('returnerer renset tittel, lead, én til tolv avsnitt og gyldig seksjon', () => {
    const sammendrag = localSummary([lagSak({ title: 'SJOKK: DETTE ER EN STOR SAK' })])

    expect(sammendrag.title).toBe('Dette er en stor sak')
    expect(typeof sammendrag.lead).toBe('string')
    expect(sammendrag.lead.length).toBeGreaterThan(0)
    expect(sammendrag.paragraphs.length).toBeGreaterThanOrEqual(1)
    expect(sammendrag.paragraphs.length).toBeLessThanOrEqual(12)
    expect(
      sammendrag.paragraphs.every((avsnitt) => typeof avsnitt === 'string' && avsnitt.trim().length > 0),
    ).toBe(true)
    expect(sections).toContain(sammendrag.section)
  })

  it('bruker første ingress-setning som lead og resten i avsnitt', () => {
    const sammendrag = localSummary([
      lagSak({
        description:
          'Regjeringen legger fram et nytt budsjett. Det gir mer penger til skolene. Opposisjonen er delvis enig. Flere partier vil lese detaljene.',
      }),
    ])
    expect(sammendrag.lead).toBe('Regjeringen legger frem et nytt budsjett.')
    const tekst = [sammendrag.lead, ...sammendrag.paragraphs].join(' ').toLowerCase()
    const treff = ['budsjett', 'skolene', 'enig'].filter((ord) => tekst.includes(ord))
    expect(treff.length).toBe(3)
    expect(sammendrag.paragraphs.length).toBeGreaterThanOrEqual(1)
    expect(sammendrag.paragraphs.length).toBeLessThanOrEqual(12)
  })

  it('henter brødtekstavsnitt fra article.body inn i avsnittene', () => {
    const sammendrag = localSummary([
      lagSak({
        description: 'Kommunen åpner et nytt bibliotek mandag.',
        body: [
          'Det nye biblioteket ligger i Midtbyen og har plass til 200 besøkende samtidig.',
          'Biblioteksjefen sier at tilbudet er gratis for alle innbyggere i kommunen.',
          'Bygget sto ferdig etter to års bygging og kostet 120 millioner kroner.',
        ],
      }),
    ])
    expect(sammendrag.lead).toBe('Kommunen åpner et nytt bibliotek mandag.')
    const tekst = sammendrag.paragraphs.join(' ')
    expect(tekst).toContain('Midtbyen')
    expect(tekst).toContain('Biblioteksjefen')
    expect(tekst).toContain('120 millioner')
    expect(sammendrag.paragraphs.length).toBeLessThanOrEqual(12)
    for (const avsnitt of sammendrag.paragraphs) expect(avsnitt.length).toBeLessThanOrEqual(520)
  })

  it('dedupliserer like og overlappende setninger og avsnitt', () => {
    const felles = 'Det nye biblioteket åpner mandag morgen i Trondheim sentrum.'
    const sammendrag = localSummary([
      lagSak({
        description: felles + ' Tilbudet er gratis for alle.',
        body: ['Det nye biblioteket åpner mandag morgen i Trondheim sentrum.', 'Kommunen har brukt 50 millioner kroner på bygget.'],
      }),
      lagSak({
        description: felles + ' Tilbudet er gratis for alle.',
        body: ['Det nye biblioteket åpner mandag morgen i Trondheim sentrum.', 'Kommunen har brukt 50 millioner kroner på bygget.'],
        source: 'VG',
        url: 'https://vg.no/nyhet',
      }),
    ])
    const alt = [sammendrag.lead, ...sammendrag.paragraphs].join(' ')
    expect(alt.split('åpner mandag morgen').length - 1).toBe(1)
    expect(alt.split('50 millioner').length - 1).toBe(1)
    expect(sammendrag.lead).toBe(felles)
  })

  it('oversetter nynorsk i tittel, lead og avsnitt til bokmål', () => {
    const sammendrag = localSummary([
      lagSak({
        title: 'Kommunen opnar ny skule',
        description: 'Den nye skulen opnar måndag. Tilbodet er gratis for alle.',
        body: ['Skulen ligg i Midtbyen og har plass til 400 elevar.'],
      }),
    ])
    expect(sammendrag.title).toBe('Kommunen åpner ny skole')
    expect(sammendrag.lead).toBe('Den nye skolen åpner mandag.')
    const tekst = sammendrag.paragraphs.join(' ')
    expect(tekst).toContain('Tilbudet er gratis for alle.')
    expect(tekst).toContain('Skolen ligger i Midtbyen og har plass til 400 elever.')
    expect(tekst).not.toMatch(/\b(opnar|skulen|tilbodet|elevar)\b/)
  })

  it('gir kilde og tid som avsnitt når ingressen er kort og brødtekst mangler', () => {
    const sammendrag = localSummary([lagSak({ description: 'Kort beskjed.', source: 'NRK Trøndelag' })])

    expect(sammendrag.lead).toBe('Kort beskjed.')
    expect(sammendrag.paragraphs).toHaveLength(1)
    expect(sammendrag.paragraphs[0]).toContain('NRK Trøndelag')
    expect(sammendrag.paragraphs[0]).toMatch(tidMønster)
  })

  it('gir fortsatt lead og avsnitt når ingressen mangler', () => {
    const sammendrag = localSummary([lagSak({ description: '', source: 'Adresseavisen' })])

    expect(sammendrag.lead.trim().length).toBeGreaterThan(0)
    expect(sammendrag.paragraphs).toHaveLength(1)
    expect(sammendrag.paragraphs[0]).toContain('Adresseavisen')
    expect(sammendrag.paragraphs[0]).toMatch(tidMønster)
  })

  it('nevner andre medier når flere kilder omtaler en kort sak', () => {
    const sammendrag = localSummary([
      lagSak({ description: 'Kort beskjed.', source: 'NRK' }),
      lagSak({ description: 'Kort beskjed.', source: 'VG', url: 'https://vg.no/a' }),
    ])
    expect(sammendrag.paragraphs[0]).toContain('VG')
    expect(sammendrag.paragraphs).toHaveLength(1)
  })

  it('bruker første artikkel som utgangspunkt for tittelen', () => {
    const sammendrag = localSummary([
      lagSak({ title: 'Første sak' }),
      lagSak({ title: 'Andre sak', url: 'https://example.no/andre' }),
    ])

    expect(sammendrag.title).toBe('Første sak')
    expect(sammendrag.lead.length).toBeGreaterThan(0)
    expect(sammendrag.paragraphs.length).toBeGreaterThanOrEqual(1)
    expect(sections).toContain(sammendrag.section)
  })

  it('begrenser lokal oppsummering til 12 brødtekstavsnitt på maks 520 tegn', () => {
    const body = [
      'Kommunen åpner det nye biblioteket for publikum mandag morgen etter to års bygging i sentrum.',
      'Biblioteket har egne rom for barn og unge, og tilbudet er gratis for alle innbyggere i kommunen.',
      'Bygget rommer også en kafé drevet av en lokal stiftelse med frivillige bak disken hver dag.',
      'Lesesalen har plass til 120 personer og store vinduer ut mot elven og den gamle broen.',
      'Kommunen har brukt 180 millioner kroner på prosjektet, som ble vedtatt etter en lang debatt.',
      'Arkitekten sier at taket er dekket med sedum for å håndtere regnvann og gi et grønt innslag.',
      'Biblioteksjefen forteller at utlånet av bøker har økt med 30 prosent det siste året.',
      'Det blir også arrangementer for skoleklasser, foredrag og en fast møteplass for språkkafeer.',
      'Nabobygningene skal knyttes sammen med biblioteket gjennom et nytt gangfelt uten biltrafikk.',
      'Politiet varsler økt tilstedeværelse i området den første uken for å trygge publikum.',
      'Tekniske etater har testet ventilasjonen, og alle målinger ligger innenfor grenseverdiene.',
      'Åpningstidene blir utvidet til klokken 22 på hverdager og klokken 18 i helgene.',
      'Flere lokale lag har søkt om å bruke møterommene til dugnader, styremøter og kurskvelder.',
      'Eieren av nabokafeen sier at hun gleder seg til flere kunder og mer liv i gaten.',
    ]
    const sammendrag = localSummary([
      lagSak({ description: 'Kommunen åpner nytt bibliotek.', body }),
    ])
    expect(sammendrag.paragraphs.length).toBeGreaterThan(4)
    expect(sammendrag.paragraphs.length).toBeLessThanOrEqual(12)
    for (const avsnitt of sammendrag.paragraphs) expect(avsnitt.length).toBeLessThanOrEqual(520)
  })

  it('legger ved detaljerte argumenter for og mot når saken egner seg', () => {
    const sammendrag = localSummary([
      lagSak({
        title: 'Debatt om utbygging',
        description:
          'Mens tilhengerne mener utbyggingen er nødvendig, mener andre at den er for dyr.',
        body: [
          'Tilhengerne peker på at kommunen mangler 400 boliger og at befolkningen vokser raskt.',
          'Kritikerne advarer mot at utbyggingen koster over 800 millioner kroner og ødelegger et grøntområde.',
        ],
      }),
    ])
    expect(sammendrag.arguments).toBeDefined()
    expect(sammendrag.arguments!.for.length).toBeGreaterThanOrEqual(55)
    expect(sammendrag.arguments!.against.length).toBeGreaterThanOrEqual(55)
    expect(sammendrag.arguments!.for.length).toBeLessThanOrEqual(380)
    expect(sammendrag.arguments!.against.length).toBeLessThanOrEqual(380)
  })

  it('utelater argumenter for rene hendelsesnyheter', () => {
    const sammendrag = localSummary([
      lagSak({
        title: 'Brann i leilighet',
        description:
          'Mens tilhengerne mener utbyggingen er nødvendig, mener andre at den er for dyr. Brannvesenet rykket ut til stedet.',
      }),
    ])
    expect(sammendrag.arguments).toBeUndefined()
    expect('arguments' in sammendrag).toBe(false)
  })
})

describe('extractArguments (neutralizer)', () => {
  it('finner argumenter i en egnet sak', () => {
    const args = extractArguments([
      lagSak({
        title: 'Kommunen foreslår forbud',
        description:
          'Tilhengerne støtter forslaget og mener det er nødvendig for tryggheten. Kritikerne advarer mot kostnadene og mener det er feil virkemiddel.',
      }),
    ])
    expect(args).toBeDefined()
    expect(args!.for).toContain('støtter')
    expect(args!.against).toContain('advarer')
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
    expect(args!.for.length).toBeLessThanOrEqual(380)
    expect(args!.against.length).toBeLessThanOrEqual(380)
  })

  it('returnerer undefined uten argumenter', () => {
    expect(extractArguments([lagSak({ title: 'Kommunen åpner bibliotek', description: 'Biblioteket åpner mandag.' })])).toBeUndefined()
    expect(extractArguments([])).toBeUndefined()
  })
})

describe('parseSummaries', () => {
  it('leser gyldig JSON til et Map med Summary', () => {
    const resultat = parseSummaries(lagRaw(gyldigSak), ['s1'])

    expect(resultat).toBeInstanceOf(Map)
    expect(resultat.size).toBe(1)
    const { id, arguments: _arguments, ...summary } = gyldigSak
    expect(resultat.get(id)).toEqual(summary)
  })

  it('godtar flere saker og alle gyldige seksjoner', () => {
    const saker = sections.map((section, indeks) => ({
      id: `s${indeks}`,
      title: `Sak nummer ${indeks}`,
      lead: `Dette er ingress nummer ${indeks}.`,
      paragraphs: ['Første avsnitt.', 'Andre avsnitt.'],
      section,
      arguments: null,
    }))

    const resultat = parseSummaries(
      lagRaw(...saker),
      saker.map((sak) => sak.id),
    )

    expect(resultat.size).toBe(sections.length)
    saker.forEach(({ id, arguments: _arguments, ...summary }) => {
      expect(resultat.get(id)).toEqual(summary)
    })
  })

  it('godtar gyldige, detaljerte argumenter og beholder dem', () => {
    const medArgumenter = {
      ...gyldigSak,
      arguments: {
        for: 'Utbyggingen er nødvendig for å sikre nok boliger til innbyggerne i kommunen.',
        against: 'Utbyggingen blir for dyr for kommunen og ødelegger et viktig grøntområde i bydelen.',
      },
    }
    const resultat = parseSummaries(lagRaw(medArgumenter), ['s1'])
    expect(resultat.size).toBe(1)
    expect(resultat.get('s1')?.arguments).toEqual(medArgumenter.arguments)
  })

  it('godtar argumenter mellom 220 og 380 tegn', () => {
    const medArgumenter = {
      ...gyldigSak,
      arguments: {
        for: (
          'Utbyggingen er nødvendig for å sikre nok boliger til innbyggerne i kommunen. ' +
          'Flere familier står i boligkø. '.repeat(7)
        ).trim(),
        against: 'Utbyggingen blir for dyr for kommunen og ødelegger et viktig grøntområde i bydelen.',
      },
    }
    expect(medArgumenter.arguments.for.length).toBeGreaterThan(220)
    expect(medArgumenter.arguments.for.length).toBeLessThanOrEqual(380)
    const resultat = parseSummaries(lagRaw(medArgumenter), ['s1'])
    expect(resultat.size).toBe(1)
    expect(resultat.get('s1')?.arguments).toEqual(medArgumenter.arguments)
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
        { title: 'Uten id', lead: 'Ingress.', paragraphs: ['Avsnitt.'], section: 'Norge' },
        { id: 's2', title: 42, lead: 'Ingress.', paragraphs: ['Avsnitt.'], section: 'Norge' },
        { id: 's3', title: 'Mangler ingress', paragraphs: ['Avsnitt.'], section: 'Norge' },
        { id: 's4', title: 'Feil avsnitt', lead: 'Ingress.', paragraphs: 'ikke en liste', section: 'Norge' },
        { id: 's5', title: 'Mangler avsnitt', lead: 'Ingress.', section: 'Norge' },
      ),
      ['s1', 's2', 's3', 's4', 's5'],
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

  it('godtar 1 til 12 avsnitt og avviser saker med feil antall avsnitt', () => {
    const tolv = Array.from({ length: 12 }, (_, i) => `Avsnitt nummer ${i + 1}.`)
    const tretten = Array.from({ length: 13 }, (_, i) => `Avsnitt nummer ${i + 1}.`)
    const resultat = parseSummaries(
      lagRaw(
        gyldigSak,
        { ...gyldigSak, id: 's2', paragraphs: [] },
        { ...gyldigSak, id: 's3', paragraphs: tretten },
        { ...gyldigSak, id: 's4', paragraphs: tolv },
      ),
      ['s1', 's2', 's3', 's4'],
    )

    expect(resultat.size).toBe(2)
    expect(resultat.has('s1')).toBe(true)
    expect(resultat.has('s4')).toBe(true)
    expect(resultat.get('s4')?.paragraphs).toHaveLength(12)
    expect(resultat.has('s3')).toBe(false)
  })

  it('avviser tomme og for lange felter og ulovlige tegn', () => {
    const resultat = parseSummaries(
      lagRaw(
        gyldigSak,
        { ...gyldigSak, id: 's2', lead: '   ' },
        { ...gyldigSak, id: 's3', lead: 'a'.repeat(451) },
        { ...gyldigSak, id: 's4', lead: 'Ingress med <script> i seg.' },
        { ...gyldigSak, id: 's5', paragraphs: ['a'.repeat(701)] },
        { ...gyldigSak, id: 's6', paragraphs: ['<b>Avsnitt</b>'] },
        { ...gyldigSak, id: 's7', paragraphs: ['   '] },
        { ...gyldigSak, id: 's8', title: 'a'.repeat(301) },
      ),
      ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
    )

    expect(resultat.size).toBe(1)
    expect(resultat.has('s1')).toBe(true)
  })

  it('godtar avsnitt på opptil 700 tegn og 450 tegn i ingressen', () => {
    const langtAvsnitt = 'a'.repeat(700)
    const langIngress = 'a'.repeat(450)
    const resultat = parseSummaries(
      lagRaw({ ...gyldigSak, id: 's1', lead: langIngress, paragraphs: [langtAvsnitt] }),
      ['s1'],
    )
    expect(resultat.get('s1')?.lead).toHaveLength(450)
    expect(resultat.get('s1')?.paragraphs[0]).toHaveLength(700)
  })

  it('avviser dramatiske titler og tomme titler etter rensing', () => {
    for (const title of ['RASER mot nye regler', 'SJOKK i Norge', '!!!', 'KRISESJEKK: alt du må vite'])
      expect(parseSummaries(lagRaw({ ...gyldigSak, title }), ['s1']).size).toBe(0)
  })

  it('avviser ugyldige argumenter', () => {
    const godFor = 'Utbyggingen er nødvendig for å sikre nok boliger til innbyggerne i kommunen.'
    const godMot = 'Utbyggingen blir for dyr for kommunen og ødelegger et viktig grøntområde i bydelen.'
    const ugyldige = [
      {},
      { for: 'For kort', against: godMot },
      { for: godFor, against: 'For kort' },
      { for: 'a'.repeat(381), against: godMot },
      { for: godFor, against: 'a'.repeat(381) },
      { for: 'Dette er et <script> forargument som ellers er langt nok til å telle med.', against: godMot },
      { for: 'Dette er SJOKK forargument som ellers er langt nok til å telle med her.', against: godMot },
      { for: godFor, against: 'Slakter hele forslaget, og dette er langt nok til å telle med.' },
    ]
    for (const args of ugyldige) {
      const resultat = parseSummaries(lagRaw({ ...gyldigSak, arguments: args }), ['s1'])
      expect(resultat.size, JSON.stringify(args)).toBe(0)
    }
  })

  it('avviser argumenter akkurat under 55 tegn etter rensing', () => {
    const kort = 'Dette er et argument som er alt for kort.' // 42 tegn
    const godMot = 'Utbyggingen blir for dyr for kommunen og ødelegger et viktig grøntområde i bydelen.'
    expect(kort.length).toBeLessThan(55)
    expect(parseSummaries(lagRaw({ ...gyldigSak, arguments: { for: kort, against: godMot } }), ['s1']).size).toBe(0)
    expect(parseSummaries(lagRaw({ ...gyldigSak, arguments: { for: godMot, against: kort } }), ['s1']).size).toBe(0)
  })

  it('renser tittel, ingress, avsnitt og argumenter med bokmål og cleanTitle', () => {
    const sak = {
      id: 's1',
      title: 'AKKURAT NÅ: Kommunen opnar ny skule',
      lead: 'Den nye skulen opnar måndag.',
      paragraphs: ['Tilbodet er gratis for alle elevar.', 'Skulen ligg i Midtbyen.'],
      section: 'Trondheim',
      arguments: {
        for: 'Den nye skulen er nødvendig for elevane i området, og skulen ligg sentralt i bydelen.',
        against: 'Bygginga av skulen blir for dyr for kommunen, og kommunen har ikkje pengar til fleire bygg.',
      },
    }
    const resultat = parseSummaries(lagRaw(sak), ['s1'])
    expect(resultat.get('s1')).toEqual({
      title: 'Kommunen åpner ny skole',
      lead: 'Den nye skolen åpner mandag.',
      paragraphs: ['Tilbudet er gratis for alle elever.', 'Skolen ligger i Midtbyen.'],
      section: 'Trondheim',
      arguments: {
        for: 'Den nye skolen er nødvendig for elevene i området, og skolen ligger sentralt i bydelen.',
        against: 'Byggingen av skolen blir for dyr for kommunen, og kommunen har ikke penger til flere bygg.',
      },
    })
  })

  it('behandler arguments som mangler eller er undefined som utelatt', () => {
    const utenArgumenter = { ...gyldigSak }
    delete (utenArgumenter as { arguments?: unknown }).arguments
    const resultat = parseSummaries(lagRaw(utenArgumenter), ['s1'])
    expect(resultat.size).toBe(1)
    expect(resultat.get('s1')?.arguments).toBeUndefined()
    expect('arguments' in resultat.get('s1')!).toBe(false)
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
