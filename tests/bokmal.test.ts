import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { toBokmal } from '../src/core/bokmal'
import { extractArguments } from '../src/core/neutralizer'
import { bodyStore, extractArticleMeta, extractArticleParagraphs } from '../src/server/articleText'
import type { Article } from '../src/core/types'

const lagSak = (overrides: Partial<Article> = {}): Article => ({
  title: 'Ny sak',
  description: '',
  url: 'https://example.no/sak',
  published: 1000,
  source: 'NRK',
  feedId: 'nrk',
  local: false,
  category: 'Nyheter',
  paywall: false,
  ...overrides,
})

describe('toBokmal – ordliste', () => {
  it.each([
    ['dei', 'de'],
    ['ein', 'en'],
    ['ei', 'en'],
    ['eit', 'et'],
    ['ikkje', 'ikke'],
    ['frå', 'fra'],
    ['medan', 'mens'],
    ['meiner', 'mener'],
    ['meinte', 'mente'],
    ['fleire', 'flere'],
    ['stadar', 'steder'],
    ['stad', 'sted'],
    ['vegar', 'veier'],
    ['vegen', 'veien'],
    ['vegane', 'veiene'],
    ['kjem', 'kommer'],
    ['vert', 'blir'],
    ['vart', 'ble'],
    ['blei', 'ble'],
    ['hovudet', 'hodet'],
    ['hovud', 'hoved'],
    ['forbod', 'forbud'],
    ['menneske', 'mennesker'],
    ['innandørs', 'innendørs'],
    ['utandørs', 'utendørs'],
    ['open', 'åpen'],
    ['ope', 'åpent'],
    ['opne', 'åpne'],
    ['opna', 'åpnet'],
    ['opnar', 'åpner'],
    ['att', 'igjen'],
    ['retta', 'rettet'],
    ['eigne', 'egne'],
    ['eigen', 'egen'],
    ['eige', 'eget'],
    ['sjølv', 'selv'],
    ['sjølve', 'selve'],
    ['sjølvsagt', 'selvsagt'],
    ['nokre', 'noen'],
    ['nokon', 'noen'],
    ['noko', 'noe'],
    ['då', 'da'],
    ['førre', 'forrige'],
    ['mykje', 'mye'],
    ['gjere', 'gjøre'],
    ['gjer', 'gjør'],
    ['gjorde', 'gjorde'],
    ['seier', 'sier'],
    ['fekk', 'fikk'],
    ['gjekk', 'gikk'],
    ['trur', 'tror'],
    ['meir', 'mer'],
    ['vore', 'vært'],
    ['berre', 'bare'],
    ['framleis', 'fortsatt'],
    ['difor', 'derfor'],
    ['korleis', 'hvordan'],
    ['kva', 'hva'],
    ['kven', 'hvem'],
    ['kvar', 'hvor'],
    ['kvifor', 'hvorfor'],
    ['sidan', 'siden'],
    ['utan', 'uten'],
    ['fram', 'frem'],
    ['framfor', 'fremfor'],
    ['saman', 'sammen'],
    ['heim', 'hjem'],
    ['heime', 'hjemme'],
    ['verda', 'verden'],
    ['bana', 'banen'],
    ['ferja', 'fergen'],
    ['saka', 'saken'],
    ['tida', 'tiden'],
    ['årsaka', 'årsaken'],
    ['regjeringa', 'regjeringen'],
    ['kyrkja', 'kirken'],
    ['skule', 'skole'],
    ['skulen', 'skolen'],
    ['skular', 'skoler'],
    ['sjukehus', 'sykehus'],
    ['sjukehuset', 'sykehuset'],
    ['sjukdom', 'sykdom'],
    ['åra', 'årene'],
    ['gonger', 'ganger'],
    ['månader', 'måneder'],
    ['veker', 'uker'],
    ['dagar', 'dager'],
    ['timar', 'timer'],
    ['bilar', 'biler'],
    ['kommunar', 'kommuner'],
    ['personar', 'personer'],
    ['elevar', 'elever'],
    ['pasientar', 'pasienter'],
    ['innbyggjarar', 'innbyggere'],
    ['politikarar', 'politikere'],
    ['leiar', 'leder'],
    ['leiaren', 'lederen'],
    ['leiarar', 'ledere'],
    ['arbeidarar', 'arbeidere'],
    ['fleirtal', 'flertall'],
    ['mindretal', 'mindretall'],
    ['einaste', 'eneste'],
    ['ønskjer', 'ønsker'],
    ['ynskjer', 'ønsker'],
    ['ynskje', 'ønske'],
    ['treng', 'trenger'],
    ['held', 'holder'],
    ['tek', 'tar'],
    ['gjev', 'gir'],
    ['stengd', 'stengt'],
    ['fortel', 'forteller'],
    ['peikar', 'peker'],
    ['handlar', 'handler'],
    ['rapportane', 'rapportene'],
    ['augeskadar', 'øyeskader'],
    ['heile', 'hele'],
    ['kjensle', 'følelse'],
    ['brukar', 'bruker'],
    ['krev', 'krever'],
    ['støttar', 'støtter'],
    ['advarar', 'advarer'],
    ['føreslår', 'foreslår'],
    ['vedteke', 'vedtatt'],
    ['byggje', 'bygge'],
    ['byggjer', 'bygger'],
    ['nyhende', 'nyheter'],
    ['nyheiter', 'nyheter'],
    ['nyheit', 'nyhet'],
    ['draumeferien', 'drømmeferien'],
    ['køyrt', 'kjørt'],
    ['køyrde', 'kjørte'],
    ['køyring', 'kjøring'],
    ['strøsanden', 'strøsanden'],
    ['stadene', 'stedene'],
    ['mellom', 'mellom'],
    ['varsame', 'varsomme'],
    ['varsam', 'varsom'],
    ['fyrverkeriseljarar', 'fyrverkeriselgere'],
    ['seljarane', 'selgerne'],
    ['feiringa', 'feiringen'],
  ])('oversetter %s til %s', (fra, til) => {
    expect(toBokmal(fra)).toBe(til)
    expect(toBokmal(fra.toLocaleUpperCase('nb'))).toBe(til.toLocaleUpperCase('nb'))
  })
})

describe('toBokmal – setninger, navn og ordgrenser', () => {
  it('bevarer stor forbokstav og tegnsetting', () => {
    expect(toBokmal('Dei kjem i dag.')).toBe('De kommer i dag.')
    expect(toBokmal('Kva meiner ho om saka?')).toBe('Hva mener hun om saken?')
  })

  it('bevarer anførselstegn og store bokstaver i hele setninger', () => {
    expect(toBokmal('«Dei meiner at det er trygt», sa ho.')).toBe('«De mener at det er trygt», sa hun.')
    expect(toBokmal('DEI KJEM I DAG')).toBe('DE KOMMER I DAG')
  })

  it('bevarer egennavn og tall', () => {
    expect(toBokmal('Trondheim og Nidarosdomen ligg i Noreg.')).toBe(
      'Trondheim og Nidarosdomen ligger i Norge.',
    )
    expect(toBokmal('NRK og TV 2 fortel om 12 ulukker i går.')).toBe('NRK og TV 2 forteller om 12 ulykker i går.')
  })

  it('rører ikke bokmål-ord som inneholder nynorske ordbiter', () => {
    const text = 'idei eiendom natt atom attpå stasjon openbart deiCastle'
    expect(toBokmal(text)).toBe(text)
  })

  it('beholder forkortelser som f.eks. og bl.a.', () => {
    expect(toBokmal('f.eks. og bl.a. og e.l.')).toBe('f.eks. og bl.a. og e.l.')
    expect(toBokmal('F.eks. ei bok.')).toBe('F.eks. en bok.')
  })

  it('oversetter enkle fraser', () => {
    expect(toBokmal('open att')).toBe('åpen igjen')
    expect(toBokmal('Open att')).toBe('Åpen igjen')
    expect(toBokmal('Open att etter ulukka.')).toBe('Åpen igjen etter ulykken.')
    expect(toBokmal('såpeglatte vegar')).toBe('såpeglatte veier')
    expect(toBokmal('tilbake att')).toBe('tilbake')
    expect(toBokmal('kom att')).toBe('kom igjen')
  })

  it('oversetter en hel nynorsk nyheitssetning', () => {
    expect(toBokmal('Regjeringa føreslår nye reglar for kommunane medan fleire kommunar protesterer.')).toBe(
      'Regjeringen foreslår nye regler for kommunene mens flere kommuner protesterer.',
    )
    expect(toBokmal('Kommunen opnar ny skule for elevane i august.')).toBe(
      'Kommunen åpner ny skole for elevene i august.',
    )
  })

  it('tåler tom tekst', () => {
    expect(toBokmal('')).toBe('')
  })
})

describe('extractArticleParagraphs', () => {
  const p1 =
    'Kommunen åpner det nye biblioteket for publikum mandag morgen etter to års bygging i sentrum.'
  const p2 =
    'Biblioteket har egne rom for barn og unge, og tilbudet er gratis for alle innbyggere i kommunen.'
  const p3 =
    'Rektor sier at den nye skolen har plass til 400 elever og ligg i Midtbyen i Trondheim.'
  const p4 =
    'Fylkeskommunen bekrefter at arbeidet med den nye veien starter til våren og varer i to år.'

  it('foretrekker avsnitt innenfor article når de finnes', () => {
    const html = `<header><p>${p1}</p></header><article><p>${p2}</p><p>${p3}</p></article><footer><p>${p4}</p></footer>`
    expect(extractArticleParagraphs(html)).toEqual([p2, p3])
  })

  it('foretrekker main når article mangler', () => {
    const html = `<nav><p>${p1}</p></nav><main><p>${p2}</p><p>${p3}</p></main>`
    expect(extractArticleParagraphs(html)).toEqual([p2, p3])
  })

  it('faller tilbake til hele dokumentet når article/main har færre enn to avsnitt', () => {
    const html = `<article><p>${p1}</p></article><section><p>${p2}</p><p>${p3}</p></section>`
    expect(extractArticleParagraphs(html)).toEqual([p1, p2, p3])
  })

  it('fjerner inner-tagger, dekoder entiteter og normaliserer whitespace', () => {
    const html = `<p>Kommunen &aring;pner <strong>det nye</strong> biblioteket &laquo;for alle&raquo; mandag morgen etter   to &amp; tre &aring;rs bygging.</p><p>${p2}</p>`
    const result = extractArticleParagraphs(html)
    expect(result[0]).toBe(
      'Kommunen åpner det nye biblioteket «for alle» mandag morgen etter to & tre års bygging.',
    )
  })

  it('filtrerer korte og lange avsnitt', () => {
    const short = 'For kort avsnitt.'
    const long = 'Dette er et svært langt avsnitt. '.repeat(30)
    const html = `<p>${short}</p><p>${long}</p><p>${p2}</p>`
    expect(extractArticleParagraphs(html)).toEqual([p2])
  })

  it.each([
    'Vi bruker informasjonskapsler for å forbedre opplevelsen din på nettstedet vårt.',
    'Logg inn for å lese hele saken hos oss i dag og få tilgang til flere gode nyheter.',
    'Abonner på nyhetsbrevet vårt og få de viktigste sakene rett i innboksen hver morgen.',
    'Denne saken er bak betalingsmur hos avisen vår, men du kan lese mer ved å abonnere nå.',
    'Del på Facebook eller Twitter hvis du vil at flere skal få med seg denne viktige saken.',
    'Les også: Kommunen åpner nytt bibliotek i sentrum mandag morgen etter mange års planlegging.',
    'Publisert: 31. desember 2026 klokken 12.00 av nyhetsredaksjonen i avisen vår.',
    'Oppdatert: 31. desember 2026 klokken 12.30 med nye opplysninger fra kommunen og politiet.',
    'Journalist Kari Nordmann har skrevet denne saken for nyhetsavdelingen i avisen vår.',
    'Foto: Ola Nordmann / NTB-Foto viser det nye biblioteket i Trondheim sentrum mandag morgen.',
    'Alle rettigheter forbeholdt avisen. Innholdet kan ikke kopieres uten skriftlig tillatelse.',
    'Personvern og cookies: slik behandler vi personopplysningene dine når du besøker nettstedet vårt.',
    'Schibsted-konsernet eier avisen og flere andre medier i Norge og Sverige i dag.',
  ])('filtrerer støytekst: %s', (stoy) => {
    const html = `<p>${p1}</p><p>${stoy}</p>`
    expect(extractArticleParagraphs(html)).toEqual([p1])
  })

  it('filtrerer billedtekster som starter med store bokstaver', () => {
    const caption =
      'TRONDHEIM KOMMUNE INFORMERER: Dette er en billedtekst som er lang nok til at den ellers ville blitt med.'
    const html = `<p>${caption}</p><p>${p2}</p>`
    expect(extractArticleParagraphs(html)).toEqual([p2])
  })

  it('fjerner duplikater i en lang artikkel og returnerer maksimalt 16 avsnitt', () => {
    const many = Array.from({ length: 20 }, (_, i) => `<p>Avsnitt nummer ${i} handler om kommunens nye bibliotek og åpningstidene for publikum denne uken.</p>`)
    const html = `<article>${many.join('')}<p>${many[0].slice(3, -4)}</p></article>`
    const result = extractArticleParagraphs(html)
    expect(result).toHaveLength(16)
    expect(new Set(result.map((p) => p.toLowerCase())).size).toBe(16)
    expect(result[0]).toContain('Avsnitt nummer 0')
    expect(result[15]).toContain('Avsnitt nummer 15')
  })

  it('beholder alle avsnitt i en artikkel med inntil 16 avsnitt', () => {
    const many = Array.from({ length: 12 }, (_, i) => `<p>Avsnitt nummer ${i} handler om kommunens nye bibliotek og åpningstidene for publikum denne uken.</p>`)
    const result = extractArticleParagraphs(`<article>${many.join('')}</article>`)
    expect(result).toHaveLength(12)
  })

  it('håndterer tom og ugydlig html', () => {
    expect(extractArticleParagraphs('')).toEqual([])
    expect(extractArticleParagraphs('<div>Ingen avsnitt her</div>')).toEqual([])
  })
})

describe('extractArticleMeta', () => {
  it('foretrekker og:image og figcaption, og dekoder entiteter i URL-en', () => {
    const html = `<html><head>
      <meta property="og:image" content="https://cdn.test.no/og.jpg?a=1&amp;b=2">
      <meta property="og:image:alt" content="Alternativ tekst">
      <meta name="twitter:image" content="https://cdn.test.no/twitter.jpg">
    </head><body><figure><img src="x.jpg"><figcaption>Foto: Kari Nordmann / NTB. Kommunen åpner nytt bibliotek mandag.</figcaption></figure></body></html>`
    expect(extractArticleMeta(html)).toMatchObject({
      image: 'https://cdn.test.no/og.jpg?a=1&b=2',
      imageCaption: 'Kommunen åpner nytt bibliotek mandag.',
    })
  })

  it('fjerner fotokreditt både først og sist i figcaption', () => {
    const leading = `<figure><figcaption>Foto: Ola Nordmann / NTB. Det nye biblioteket sett fra gaten.</figcaption></figure>`
    expect(extractArticleMeta(leading).imageCaption).toBe('Det nye biblioteket sett fra gaten.')
    const trailing = `<figure><figcaption>Det nye biblioteket sett fra gaten. Foto: Ola Nordmann / NTB.</figcaption></figure>`
    expect(extractArticleMeta(trailing).imageCaption).toBe('Det nye biblioteket sett fra gaten.')
    const onlyCredit = `<figure><figcaption>Foto: Ola Nordmann / NTB</figcaption></figure>`
    expect(extractArticleMeta(onlyCredit).imageCaption).toBeUndefined()
  })

  it('faller tilbake til twitter:image og og:image:alt', () => {
    const html = `<html><head>
      <meta name="twitter:image:src" content="https://cdn.test.no/tw.jpg">
      <meta property="og:image:alt" content="Et bilde av den nye broen i Trondheim.">
    </head><body></body></html>`
    expect(extractArticleMeta(html)).toMatchObject({
      image: 'https://cdn.test.no/tw.jpg',
      imageCaption: 'Et bilde av den nye broen i Trondheim.',
    })
  })

  it('avviser utrygge bildeadresser og tomme verdier', () => {
    const html = `<html><head>
      <meta property="og:image" content="javascript:alert(1)">
      <meta name="twitter:image" content="/relativ/bilde.jpg">
      <meta property="og:image" content="http://cdn.test.no/utrygg.jpg">
      <meta property="og:image" content="   ">
      <meta property="og:image" content="data:image/png;base64,AAAA">
    </head></html>`
    expect(extractArticleMeta(html).image).toBeUndefined()
    expect(extractArticleMeta('<p>Ingen bilde her.</p>').image).toBeUndefined()
    expect(extractArticleMeta('')).toEqual({ paragraphs: [] })
  })

  it('tåler enkeltanførsel, name-attributt og > inni content', () => {
    const html = `<html><head>
      <meta content='https://cdn.test.no/bilde.webp' property='og:image'>
      <meta name="og:image:alt" content="5 > 3: bildet viser den nye broen over elven.">
    </head></html>`
    expect(extractArticleMeta(html)).toMatchObject({
      image: 'https://cdn.test.no/bilde.webp',
      imageCaption: '5 > 3: bildet viser den nye broen over elven.',
    })
  })
})

describe('bodyStore', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'rolig-body-'))
  const html = `<article><p>Kommunen åpner det nye biblioteket for publikum mandag morgen etter to års bygging i sentrum.</p><p>Biblioteket har egne rom for barn og unge, og tilbudet er gratis for alle innbyggere i kommunen.</p></article>`
  const paragraphs = [extractArticleParagraphs(html)[0], extractArticleParagraphs(html)[1]]

  it('henter og lagrer brødtekst for åpne artikler', async () => {
    const fetcher = vi.fn(async () => new Response(html))
    const store = bodyStore(dir(), fetcher)
    const a = lagSak({ url: 'https://nrk.no/sak?utm_source=rss' })
    expect(store.lookup(a)).toBeUndefined()
    await store.schedule([a])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(store.lookup(a)).toEqual(paragraphs)
    expect(store.lookup({ ...a, url: 'https://nrk.no/sak#topp' })).toEqual(paragraphs)
  })

  it('returnerer undefined for betalingsmur og Adresseavisen', async () => {
    const fetcher = vi.fn(async () => new Response(html))
    const store = bodyStore(dir(), fetcher)
    const paywalled = lagSak({ url: 'https://vg.no/a', paywall: true })
    const adressa = lagSak({ url: 'https://adressa.no/a', feedId: 'adressa' })
    await store.schedule([paywalled, adressa])
    expect(fetcher).not.toHaveBeenCalled()
    expect(store.lookup(paywalled)).toBeUndefined()
    expect(store.lookup(adressa)).toBeUndefined()
  })

  it('leser fra disk etter omstart og henter ikke på nytt innen 24 timer', async () => {
    const path = dir()
    const fetcher = vi.fn(async () => new Response(html))
    const a = lagSak({ url: 'https://nrk.no/disk' })
    await bodyStore(path, fetcher, () => 1000).schedule([a])
    const next = bodyStore(path, fetcher, () => 1000 + 3600_000)
    expect(next.lookup(a)).toEqual(paragraphs)
    await next.schedule([a])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('lagrer tomt array ved feil og prøver ikke igjen med en gang', async () => {
    let time = 1000
    const fetcher = vi.fn(async () => new Response('feil', { status: 500 }))
    const store = bodyStore(dir(), fetcher, () => time)
    const a = lagSak({ url: 'https://nrk.no/feil' })
    await store.schedule([a])
    expect(store.lookup(a)).toEqual([])
    await store.schedule([a])
    expect(fetcher).toHaveBeenCalledTimes(1)
    time += 24 * 3600_000 + 1
    await store.schedule([a])
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('henter maksimalt 40 artikler per runde', async () => {
    const fetcher = vi.fn(async () => new Response(html))
    const store = bodyStore(dir(), fetcher)
    const items = Array.from({ length: 45 }, (_, i) => lagSak({ url: 'https://nrk.no/' + i }))
    await store.schedule(items)
    expect(fetcher).toHaveBeenCalledTimes(40)
    await store.schedule(items)
    expect(fetcher).toHaveBeenCalledTimes(45)
  })

  it('har maksimalt seks samtidige forespørsler', async () => {
    let active = 0
    let peak = 0
    const fetcher = vi.fn(async () => {
      active++
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active--
      return new Response(html)
    })
    const store = bodyStore(dir(), fetcher)
    const items = Array.from({ length: 18 }, (_, i) => lagSak({ url: 'https://nrk.no/samtidig-' + i }))
    await store.schedule(items)
    expect(fetcher).toHaveBeenCalledTimes(18)
    expect(peak).toBeLessThanOrEqual(6)
    expect(peak).toBeGreaterThan(1)
  })

  it('lagrer og returnerer og:image og figcaption sammen med brødteksten', async () => {
    const first =
      'Kommunen åpner det nye biblioteket for publikum mandag morgen etter to års bygging i sentrum.'
    const second =
      'Biblioteket har egne rom for barn og unge, og tilbudet er gratis for alle innbyggere i kommunen.'
    const page = `<!doctype html><html><head>
      <meta property="og:image" content="https://cdn.nrk.no/bilde/bibliotek.jpg?width=1200&amp;quality=80">
      <meta property="og:image:alt" content="Det nye biblioteket utenfra.">
    </head><body><article>
      <figcaption>Foto: Ola Nordmann / NTB. Det nye biblioteket sett fra gaten i Trondheim.</figcaption>
      <p>${first}</p><p>${second}</p>
    </article></body></html>`
    const fetcher = vi.fn(async () => new Response(page))
    const store = bodyStore(dir(), fetcher)
    const a = lagSak({ url: 'https://nrk.no/bilde-sak' })
    await store.schedule([a])
    expect(store.lookup(a)).toEqual([first, second])
    expect(store.lookupMeta(a)).toEqual({
      paragraphs: [first, second],
      image: 'https://cdn.nrk.no/bilde/bibliotek.jpg?width=1200&quality=80',
      imageCaption: 'Det nye biblioteket sett fra gaten i Trondheim.',
    })
    // Bildet ligger også i hurtiglageret, så en ny runde henter ikke siden på nytt.
    await store.schedule([a])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('avbryter artikler som tar for lang tid', async () => {
    vi.useFakeTimers()
    try {
      const fetcher = vi.fn(() => new Promise<Response>(() => {}))
      const store = bodyStore(dir(), fetcher)
      const a = lagSak({ url: 'https://nrk.no/treg' })
      const pending = store.schedule([a])
      await vi.advanceTimersByTimeAsync(5000)
      await pending
      expect(store.lookup(a)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('extractArguments', () => {
  const utbyggingBody = [
    'Tilhengerne peker på at kommunen mangler 400 boliger og at befolkningen vokser raskt.',
    'Kritikerne advarer mot at utbyggingen koster over 800 millioner kroner og ødelegger et grøntområde.',
  ]

  it('finner detaljerte argumenter fra en kontrastsetning med mens', () => {
    const a = lagSak({
      title: 'Debatt om utbygging',
      description:
        'Mens tilhengerne mener utbyggingen er nødvendig, mener andre at den er for dyr.',
      body: utbyggingBody,
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for.toLowerCase()).toContain('nødvendig')
    expect(args!.for).toContain('400 boliger')
    expect(args!.against.toLowerCase()).toContain('dyr')
    expect(args!.against).toContain('800 millioner')
    for (const text of [args!.for, args!.against]) {
      expect(text.length).toBeGreaterThanOrEqual(55)
      expect(text.length).toBeLessThanOrEqual(380)
    }
  })

  it('finner argumenter fra noen ønsker – mens andre mener', () => {
    const a = lagSak({
      title: 'Debatt om utbygging',
      description: 'Noen ønsker å bygge ut, mens andre mener det er for dyrt.',
      body: [
        'Tilhengerne støtter utbyggingen og mener den er nødvendig for å skaffe 500 nye boliger.',
        'Kritikerne advarer mot kostnadene og mener utbyggingen blir over en milliard kroner dyrere.',
      ],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for).toContain('Noen ønsker')
    expect(args!.for).toContain('500 nye boliger')
    expect(args!.against).toContain('Andre mener')
    expect(args!.against).toContain('milliard kroner')
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
  })

  it('finner argumenter fra på den ene siden – på den andre siden', () => {
    const a = lagSak({
      title: 'Debatt om utbygging',
      description:
        'På den ene siden mener tilhengerne at utbyggingen er nødvendig for byen, på den andre siden mener kritikerne at den er for dyr.',
      body: [
        'Tilhengerne viser til at byen mangler 400 boliger og at utbyggingen kan gi flere arbeidsplasser.',
        'Kritikerne advarer mot at utbyggingen koster over 800 millioner kroner og ødelegger et viktig grøntområde.',
      ],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for.toLowerCase()).toContain('nødvendig')
    expect(args!.against.toLowerCase()).toContain('kritikerne')
    expect(args!.for).toContain('400 boliger')
    expect(args!.against).toContain('800 millioner')
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
  })

  it('kombinerer én tydelig for-setning og én tydelig mot-setning', () => {
    const a = lagSak({
      title: 'Forslag om bompenger',
      description:
        'Tilhengerne støtter forslaget og mener det er nødvendig for byen. Kritikerne advarer mot kostnadene og mener prosjektet er for dyrt.',
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for.toLowerCase()).toContain('støtter')
    expect(args!.against.toLowerCase()).toContain('advarer')
  })

  it('leter også i brødteksten', () => {
    const a = lagSak({
      title: 'Kommunen vedtok ny reguleringsplan',
      description: 'Kommunestyret vedtok planen tirsdag kveld.',
      body: [
        'Tilhengerne støtter vedtaket og mener den nye planen er viktig for byen.',
        'Kritikerne advarer mot økte kostnader og mener planen er unødvendig.',
      ],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.against.toLowerCase()).toContain('advarer')
  })

  it.each([
    'Brann i leilighet i Trondheim sentrum',
    'Trafikkulykke på E6 nord for Stjørdal',
    'Skred stengte veien i Romsdalen',
    'Drapssiktet mann varetektsfengslet',
    'Skyting i Oslo sentrum',
    'Ran mot butikk i Bergen',
    'Bilbrann ved kjøpesenteret',
    'Røykmelding fra leilighet',
    'Glatte veier fører til flere ulykker',
    'Dødsfall etter sykdom',
  ])('returnerer undefined for hendelsesnyhet: %s', (title) => {
    const a = lagSak({
      title,
      description:
        'Tilhengerne støtter forslaget og mener det er nødvendig for byen. Kritikerne advarer mot kostnadene og mener prosjektet er for dyrt.',
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('krever et diskusjons-, tiltaks- eller vedtaksmønster', () => {
    const a = lagSak({
      title: 'Ordføreren på besøk',
      description:
        'Tilhengerne støtter ordføreren og mener besøket er viktig for byen. Kritikerne advarer mot kostnadene og mener besøket er unødvendig.',
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('returnerer undefined når bare én side finnes', () => {
    const a = lagSak({
      title: 'Forslag om ny park',
      description: 'Tilhengerne støtter forslaget og mener parken er nødvendig for byen.',
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('avviser for korte argumenter', () => {
    const a = lagSak({
      title: 'Forslag',
      description: 'Noen er for, mens andre er mot.',
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('avviser argumenter over 380 tegn', () => {
    const longFor =
      'Tilhengerne støtter forslaget og mener det er nødvendig for byen ' + 'fordi '.repeat(60) + 'det hjelper.'
    const a = lagSak({
      title: 'Forslag om utbygging',
      description: longFor + ' Kritikerne advarer mot kostnadene og mener prosjektet er for dyrt.',
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('avviser korte, innholdsløse argumenter uten begrunnelse', () => {
    const a = lagSak({
      title: 'Debatt om utbygging',
      description:
        'Mens tilhengerne mener utbyggingen er nødvendig, mener andre at den er for dyr.',
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('renser nynorske argumenter til bokmål', () => {
    const a = lagSak({
      title: 'Debatt om utbygging',
      description:
        'Mens tilhengarane meiner utbygginga er nødvendig, meiner andre at ho er for dyr.',
      body: [
        'Tilhengarane peikar på at kommunen manglar 400 bustadar og at utbygginga kan gje fleire arbeidsplassar.',
        'Kritikarane advarer mot at utbygginga kostar over 800 millionar kroner og øydelegg eit viktig grøntområde.',
      ],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for).not.toMatch(/meiner|tilhengarane|utbygginga/)
    expect(args!.against).not.toMatch(/\bho\b|meiner/)
    expect(args!.for).toContain('Tilhengerne')
    expect(args!.for).toContain('400 boliger')
    expect(args!.against).toContain('800 millioner')
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
  })

  it('finner for- og mot-argumenter i fyrverkeridebatten på bokmål selv når brødteksten inneholder ordet være', () => {
    const a = lagSak({
      title: 'Mange vil forby fyrverkeri',
      description:
        'Dei siste åra har fyrverkeri blitt avfyrt både mot menneske, bygg og innandørs. Medan nokre ønsker eit forbod, meiner andre det handlar om å bruke hovudet.',
      body: ['Politiet ber fyrverkeriseljarar vere ekstra varsame med kven dei sel til.'],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for).toContain('Noen ønsker et forbud.')
    expect(args!.for).toContain('avfyrt')
    expect(args!.against).toContain('Andre mener det handler om å bruke hodet.')
    expect(args!.against).toContain('Politiet')
    expect(args!.against).toMatch(/varsom|varsam/)
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
    expect(args!.for.length).toBeLessThanOrEqual(380)
    expect(args!.against.length).toBeLessThanOrEqual(380)
  })

  it('bygger detaljerte argumenter med skader og Norstat-tall for, og tradisjon og ansvarlig bruk mot', () => {
    const a = lagSak({
      title: 'Mange vil forby fyrverkeri',
      description:
        'De siste årene har fyrverkeri blitt avfyrt både mot mennesker, bygg og innendørs. Noen ønsker et forbud. Andre mener det handler om å bruke hodet.',
      body: [
        'Fyrverkeri har ført til alvorlige øyeskader og branner i boliger de siste årene.',
        'En undersøkelse fra Norstat viser at 6 av 10 nordmenn ønsker et forbud mot privat fyrverkeri.',
        'Motstanderne viser til at fyrverkeri er en gammel tradisjon knyttet til feiringen av nyttår.',
        'De mener ansvarlig bruk og tydelig informasjon er bedre enn et forbud.',
        'Politiet ber fyrverkeriselgere være ekstra varsomme med hvem de selger til.',
      ],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.for.length).toBeLessThanOrEqual(380)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeLessThanOrEqual(380)
    // For-siden: konkrete skader og Norstat-tall.
    expect(args!.for).toMatch(/øyeskader|skader/)
    expect(args!.for).toMatch(/Norstat|6 av 10/)
    expect(args!.for).not.toMatch(/tradisjon|ansvarlig bruk/)
    // Mot-siden: tradisjon og ansvarlig bruk.
    expect(args!.against).toMatch(/tradisjon/)
    expect(args!.against).toMatch(/ansvarlig bruk/)
    expect(args!.against).not.toMatch(/Norstat|øyeskader/)
  })

  it('avviser ikke en fyrverkeridebatt bare fordi overskriften nevner skyting eller brann', () => {
    const a = lagSak({
      title: 'Stadig flere vil ha forbud mot fyrverkeri – men sist natt startet de første å skyte opp',
      description:
        'Noen ønsker et forbud mot fyrverkeri. Andre mener det handler om å bruke hodet.',
      body: [
        'En undersøkelse fra Norstat viser at 63 prosent av nordmenn vil forby privat bruk av fyrverkeri.',
        'Etter smellet kommer rapportene om øyeskader, personskader og fyrverkeri som blir avfyrt mot mennesker og bygg.',
        'Fyrverkeri er en viktig del av feiringen for veldig mange nordmenn, mener motstanderne.',
        'De mener ansvarlig bruk og tydelig informasjon er bedre enn et forbud.',
      ],
    })
    const args = extractArguments([a])
    expect(args).toBeDefined()
    expect(args!.for).toMatch(/Norstat|øyeskader/)
    expect(args!.against).toMatch(/tradisjon|feiring|ansvarlig bruk/)
    expect(args!.for.length).toBeGreaterThanOrEqual(55)
    expect(args!.against.length).toBeGreaterThanOrEqual(55)
  })

  it('gir aldri argumenter på rene hendelsesnyheter', () => {
    const a = lagSak({
      title: 'Brann i leilighet i Trondheim',
      description:
        'Noen ønsker et forbud mot fyrverkeri etter brannen. Andre mener det handler om å bruke hodet.',
      body: [
        'En undersøkelse fra Norstat viser at 6 av 10 nordmenn ønsker et forbud mot privat fyrverkeri.',
        'Motstanderne viser til at fyrverkeri er en gammel tradisjon knyttet til feiringen av nyttår.',
      ],
    })
    expect(extractArguments([a])).toBeUndefined()
  })

  it('ødelegger ikke vanlige bokmål-ord som lukke, ber, enda og melde', () => {
    expect(toBokmal('Beboere ber om å lukke vinduene, og enda flere vil melde fra.')).toBe(
      'Beboere ber om å lukke vinduene, og enda flere vil melde fra.',
    )
  })

  it('finner for- og mot-argumenter i oppdretts-, skutesatsings- og parkeringsbøtesaker uten dupliserte setninger', () => {
    const oppdrett = lagSak({
      title: 'Fikk oppdrettsanlegg til jul',
      description: 'Få oppdrettsklager fører frem.',
      body: [
        'I tre år har naboer og hyttefolk kjempet mot et kommende oppdrettsanlegg for kveite.',
        'Mens noen har tatt til orde for vern av naturen, har andre tatt til orde for flere arbeidsplasser og verdiskapning i den lille kommunen.',
        'I 2024 jobbet over 500 personer i havbruksnæringen i Hjelmeland.',
      ],
    })
    const oArgs = extractArguments([oppdrett])
    expect(oArgs).toBeDefined()
    expect(oArgs!.for).toMatch(/arbeidsplasser/i)
    expect(oArgs!.for).toMatch(/500/)
    expect(oArgs!.against).toMatch(/vern av naturen/i)

    const skuter = lagSak({
      title: 'Sist kom 150 000. Nå kan skutene komme tilbake',
      description: 'I 1997 fylte 80 seilskuter havna i Trondheim. Nå kan festen komme tilbake. Men det krever 14 millioner kroner utenfra.',
    })
    const sArgs = extractArguments([skuter])
    expect(sArgs).toBeDefined()
    expect(sArgs!.for).toMatch(/80 seilskuter/)
    expect(sArgs!.against).toBe('Det krever 14 millioner kroner utenfra.')
  })
})
