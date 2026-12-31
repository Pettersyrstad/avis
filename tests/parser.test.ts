import { describe, expect, it } from 'vitest'
import { parseFeed } from '../src/server/parser'
import type { Feed } from '../src/core/types'

const feed: Feed = {
  id: 'test-feed',
  name: 'Testavisa',
  url: 'https://test.no/rss',
  local: true,
}

const nationalFeed: Feed = {
  id: 'nrk',
  name: 'NRK',
  url: 'https://nrk.no/rss',
  local: false,
}

const D = 'Thu, 31 Dec 2026 07:33:07 GMT'

const rss = (items: string): string =>
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<rss version="2.0" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
  'xmlns:content="http://purl.org/rss/1.0/modules/content/" ' +
  'xmlns:media="http://search.yahoo.com/mrss/" ' +
  'xmlns:adressa="https://schema.adressa.no/rss">' +
  `<channel><title>Testkanal</title><link>https://test.no/</link>${items}</channel></rss>`

const item = (fields: string, attrs = ''): string => `<item${attrs ? ` ${attrs}` : ''}>${fields}</item>`

const atom = (entries: string): string =>
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><title>Testatom</title>' +
  `<id>https://test.no/</id>${entries}</feed>`

const entry = (fields: string): string => `<entry>${fields}</entry>`

describe('parseFeed – RSS 2.0', () => {
  it('parses RSS 2.0 items into complete Article objects', () => {
    const xml = rss(
      item(`
        <title>Første sak</title>
        <link>https://test.no/nyheter/forste</link>
        <description><![CDATA[Ingress med <b>fet</b> tekst &amp; mer]]></description>
        <category>Nyheter</category>
        <pubDate>${D}</pubDate>
        <guid isPermaLink="true">https://test.no/nyheter/forste</guid>
      `) +
        item(`
        <title>Andre sak</title>
        <link>https://test.no/nyheter/andre</link>
        <description>Enkel tekst</description>
        <category>Sport</category>
        <pubDate>Wed, 30 Dec 2026 12:00:00 GMT</pubDate>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(2)
    expect(articles[0]).toEqual({
      title: 'Første sak',
      description: 'Ingress med fet tekst & mer',
      url: 'https://test.no/nyheter/forste',
      published: Date.UTC(2026, 11, 31, 7, 33, 7),
      source: 'Testavisa',
      feedId: 'test-feed',
      local: true,
      category: 'Nyheter',
      paywall: false,
    })
    expect(articles[1]).toMatchObject({
      title: 'Andre sak',
      description: 'Enkel tekst',
      url: 'https://test.no/nyheter/andre',
      published: Date.parse('Wed, 30 Dec 2026 12:00:00 GMT'),
      category: 'Sport',
      paywall: false,
    })
  })

  it('maps feed id, name and local flag onto every article', () => {
    const xml = rss(item(`<title>Sak</title><link>https://nrk.no/sak</link><pubDate>${D}</pubDate>`))
    const [article] = parseFeed(xml, nationalFeed)
    expect(article).toMatchObject({
      source: 'NRK',
      feedId: 'nrk',
      local: false,
    })
  })

  it('returns an empty list for a valid RSS channel with no items', () => {
    expect(parseFeed(rss(''), feed)).toEqual([])
    expect(parseFeed('<rss version="2.0"><channel><title>Tom</title></channel></rss>', feed)).toEqual([])
  })

  it('strips CDATA, HTML, scripts and styles and decodes entities into plain text', () => {
    const xml = rss(
      item(`
        <title><![CDATA[<b>Stor</b> &amp; viktig]]></title>
        <link>https://test.no/1</link>
        <description><![CDATA[
          <p>Hei &amp; velkommen til <a href="https://test.no">saken</a>.</p>
          <script>alert('skal bort')</script>
          <style>.skjult { display: none }</style>
          <p>Les <strong>mer</strong>.<br/>Slutt.</p>
        ]]></description>
        <pubDate>${D}</pubDate>
      `),
    )

    const [article] = parseFeed(xml, feed)
    expect(article.title).toBe('Stor & viktig')
    expect(article.description).toBe('Hei & velkommen til saken. Les mer. Slutt.')
    expect(article.description).not.toContain('skal bort')
    expect(article.description).not.toContain('display')
  })

  it('strips double-encoded HTML and decodes numeric and HTML entities', () => {
    const xml = rss(
      item(`
        <title>&#8220;Nytt&#8221; &aring;r &amp; &aelig;re</title>
        <link>https://test.no/2</link>
        <description>&lt;p&gt;Dobbel &amp;amp; hilsen&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;p&gt;Slutt&lt;/p&gt;</description>
        <pubDate>${D}</pubDate>
      `) +
        item(`
        <title>Sammenligning</title>
        <link>https://test.no/3</link>
        <description>5 &lt; 10 og 10 &gt; 5</description>
        <pubDate>${D}</pubDate>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles[0].title).toBe('“Nytt” år & ære')
    expect(articles[0].description).toBe('Dobbel & hilsen Slutt')
    expect(articles[1].description).toBe('5 < 10 og 10 > 5')
  })

  it('uses description, then summary, then content:encoded for the description', () => {
    const xml = rss(
      item(`
        <title>Beskrivelse vinner</title>
        <link>https://test.no/4</link>
        <description>Kort</description>
        <content:encoded><![CDATA[<p>Lang <b>tekst</b></p>]]></content:encoded>
        <pubDate>${D}</pubDate>
      `) +
        item(`
        <title>Bare content</title>
        <link>https://test.no/5</link>
        <content:encoded><![CDATA[<p>Bare <i>content</i></p>]]></content:encoded>
        <pubDate>${D}</pubDate>
      `) +
        item(`
        <title>Tom description</title>
        <link>https://test.no/6</link>
        <description/>
        <summary>Sammendrag</summary>
        <pubDate>${D}</pubDate>
      `) +
        item(`
        <title>Ingen beskrivelse</title>
        <link>https://test.no/7</link>
        <pubDate>${D}</pubDate>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.description)).toEqual(['Kort', 'Bare content', 'Sammendrag', ''])
  })

  it('collects non-empty categories and decodes markup in it', () => {
    const xml = rss(
      item(`
        <title>Kategorier</title>
        <link>https://test.no/8</link>
        <category/>
        <category>   </category>
        <category><![CDATA[<b>Kultur</b> &amp; livsstil]]></category>
        <category>Sport</category>
        <pubDate>${D}</pubDate>
      `) +
        item(`
        <title>Sport</title>
        <link>https://test.no/9</link>
        <category>Sport</category>
        <pubDate>${D}</pubDate>
      `) +
        item(`<title>Uten kategori</title><link>https://test.no/10</link><pubDate>${D}</pubDate>`) +
        item(
          `<title>Tom kategori</title><link>https://test.no/11</link><category> </category><pubDate>${D}</pubDate>`,
        ),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.category)).toEqual(['Kultur & livsstil, Sport', 'Sport', '', ''])
  })

  it('prefers pubDate, falls back to dc:date, and accepts an invalid pubDate if dc:date is valid', () => {
    const xml = rss(
      item(`
        <title>PubDate vinner</title>
        <link>https://test.no/12</link>
        <pubDate>${D}</pubDate>
        <dc:date>2020-01-01T00:00:00Z</dc:date>
      `) +
        item(`
        <title>Ugyldig pubDate</title>
        <link>https://test.no/13</link>
        <pubDate>invalid-date</pubDate>
        <dc:date>2026-05-06T07:08:09Z</dc:date>
      `) +
        item(`
        <title>Bare dc:date</title>
        <link>https://test.no/14</link>
        <dc:date>2026-05-06T07:08:09+02:00</dc:date>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.published)).toEqual([
      Date.parse(D),
      Date.UTC(2026, 4, 6, 7, 8, 9),
      Date.UTC(2026, 4, 6, 5, 8, 9),
    ])
  })

  it('skips items with missing or invalid dates but keeps valid ones', () => {
    const xml = rss(
      item(`<title>Gyldig</title><link>https://test.no/15</link><pubDate>${D}</pubDate>`) +
        item(`<title>Tekst</title><link>https://test.no/16</link><pubDate>ikke en dato</pubDate>`) +
        item(`<title>Umulig</title><link>https://test.no/17</link><pubDate>2026-13-45T99:99:99Z</pubDate>`) +
        item(`<title>Tom dato</title><link>https://test.no/18</link><pubDate/>`) +
        item(`<title>Mangler dato</title><link>https://test.no/19</link>`) +
        item(`
        <title>Reddet av dc</title>
        <link>https://test.no/20</link>
        <pubDate>tull</pubDate>
        <dc:date>2026-05-06T07:08:09Z</dc:date>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Gyldig', 'Reddet av dc'])
    expect(articles.map((article) => article.published)).toEqual([
      Date.parse(D),
      Date.UTC(2026, 4, 6, 7, 8, 9),
    ])
  })
})

describe('parseFeed – Atom', () => {
  it('parses Atom entries, prefers rel="alternate" links and decodes HTML-typed text', () => {
    const xml = atom(
      entry(`
        <title type="html">Atom &amp;lt;b&amp;gt;overskrift&amp;lt;/b&amp;gt;</title>
        <link rel="self" href="https://test.no/atom/self"/>
        <link rel="alternate" type="text/html" href="https://test.no/atom/1?x=1&amp;y=2"/>
        <id>tag:test.no,2026:atom-1</id>
        <published>2026-01-02T03:04:05Z</published>
        <updated>2026-06-07T08:09:10Z</updated>
        <summary type="html">Kort &amp;lt;em&amp;gt;sammendrag&amp;lt;/em&amp;gt;</summary>
        <category term="Sport"/>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(1)
    expect(articles[0]).toEqual({
      title: 'Atom overskrift',
      description: 'Kort sammendrag',
      url: 'https://test.no/atom/1?x=1&y=2',
      published: Date.UTC(2026, 0, 2, 3, 4, 5),
      source: 'Testavisa',
      feedId: 'test-feed',
      local: true,
      category: 'Sport',
      paywall: false,
    })
  })

  it('uses published for Atom entries and falls back to updated when published is missing or invalid', () => {
    const xml = atom(
      entry(`
        <title>Bare updated</title>
        <link rel="alternate" href="https://test.no/atom/2"/>
        <updated>2026-02-03T10:00:00+01:00</updated>
      `) +
        entry(`
        <title>Ugyldig published</title>
        <link rel="alternate" href="https://test.no/atom/3"/>
        <published> ikke en dato </published>
        <updated>2026-03-04T05:06:07Z</updated>
      `) +
        entry(`
        <title>Begge</title>
        <link rel="alternate" href="https://test.no/atom/4"/>
        <published>2026-01-01T00:00:00Z</published>
        <updated>2026-06-01T00:00:00Z</updated>
      `) +
        entry(`
        <title>Ingen gyldig dato</title>
        <link rel="alternate" href="https://test.no/atom/5"/>
        <updated/>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Bare updated', 'Ugyldig published', 'Begge'])
    expect(articles.map((article) => article.published)).toEqual([
      Date.UTC(2026, 1, 3, 9, 0, 0),
      Date.UTC(2026, 2, 4, 5, 6, 7),
      Date.UTC(2026, 0, 1, 0, 0, 0),
    ])
  })

  it('prefers summary over content and keeps inline word order in XHTML content', () => {
    const xml = atom(
      entry(`
        <title>Sammendrag</title>
        <link rel="alternate" href="https://test.no/atom/6"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <summary>Kort <em>sammendrag</em></summary>
        <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Lang <b>tekst</b> her.</p></div></content>
      `) +
        entry(`
        <title>Bare content</title>
        <link rel="alternate" href="https://test.no/atom/7"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Hei <b>store</b> verden <i>igjen</i>!</p></div></content>
      `) +
        entry(`
        <title>Ren tekst</title>
        <link rel="alternate" href="https://test.no/atom/8"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <content type="html">&lt;p&gt;HTML &amp;amp; tekst&lt;/p&gt;</content>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.description)).toEqual([
      'Kort sammendrag',
      'Hei store verden igjen!',
      'HTML & tekst',
    ])
  })

  it('accepts Atom links without rel and falls back from category term to label', () => {
    const xml = atom(
      entry(`
        <title>Uten rel</title>
        <link href="https://test.no/atom/9"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <category label="Debatt"/>
      `) +
        entry(`
        <title>Term</title>
        <link rel="alternate" href="https://test.no/atom/10"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <category term="Nyheter"/>
        <category term="Sport"/>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.url)).toEqual([
      'https://test.no/atom/9',
      'https://test.no/atom/10',
    ])
    expect(articles.map((article) => article.category)).toEqual(['Debatt', 'Nyheter, Sport'])
  })

  it('returns an empty list for a valid Atom feed without entries', () => {
    const xml =
      '<feed xmlns="http://www.w3.org/2005/Atom"><title>Tom</title><updated>2026-01-01T00:00:00Z</updated></feed>'
    expect(parseFeed(xml, feed)).toEqual([])
  })

  it('skips Atom entries whose only links are non-alternate and whose id is not an http(s) URL', () => {
    const xml = atom(
      entry(`
        <title>Bare self</title>
        <link rel="self" href="https://test.no/self"/>
        <id>tag:test.no,2026:self</id>
        <updated>2026-01-01T00:00:00Z</updated>
      `) +
        entry(`
        <title>Bare enclosure</title>
        <link rel="enclosure" href="https://test.no/fil.mp3"/>
        <updated>2026-01-01T00:00:00Z</updated>
      `) +
        entry(`
        <title>Gyldig</title>
        <link rel="alternate" href="https://test.no/ok"/>
        <updated>2026-01-01T00:00:00Z</updated>
      `),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Gyldig'])
  })
})

describe('parseFeed – links, titles and duplicates', () => {
  it('skips items with unsafe or non-http(s) links', () => {
    const badLinks = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'ftp://test.no/fil.txt',
      '/relativ/sti',
      '//test.no/protokoll-relativ',
      'javascript&#58;alert(1)',
      'https://',
    ]
    const xml = rss(
      badLinks
        .map((link, index) =>
          item(`<title>Farlig ${index}</title><link>${link}</link><pubDate>${D}</pubDate>`),
        )
        .join('') + item(`<title>Trygg</title><link>https://test.no/trygg</link><pubDate>${D}</pubDate>`),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Trygg'])
    expect(articles[0].url).toBe('https://test.no/trygg')
  })

  it('does not fall back to guid when the explicit link is unsafe', () => {
    const xml = rss(
      item(`
        <title>Farlig lenke</title>
        <link>javascript:alert(1)</link>
        <guid isPermaLink="true">https://test.no/guid-fallback</guid>
        <pubDate>${D}</pubDate>
      `),
    )
    expect(parseFeed(xml, feed)).toEqual([])
  })

  it('falls back to guid only when it is an http(s) permalink and no link exists', () => {
    const xml = rss(
      item(`
        <title>Permalink</title>
        <guid isPermaLink="true">https://test.no/g1</guid>
        <pubDate>${D}</pubDate>
      `) +
        item(`<title>Guid uten attributt</title><guid>https://test.no/g2</guid><pubDate>${D}</pubDate>`) +
        item(`
        <title>Ikke permalink</title>
        <guid isPermaLink="false">https://test.no/g3</guid>
        <pubDate>${D}</pubDate>
      `) +
        item(`<title>Tag-uri</title><guid>tag:test.no,2026:4</guid><pubDate>${D}</pubDate>`) +
        item(`<title>Ingen link</title><pubDate>${D}</pubDate>`),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Permalink', 'Guid uten attributt'])
    expect(articles.map((article) => article.url)).toEqual(['https://test.no/g1', 'https://test.no/g2'])
  })

  it('decodes escaped ampersands in CDATA links without corrupting query parameters', () => {
    const xml = rss(
      item(`
        <title>Query</title>
        <link><![CDATA[https://test.no/sak?copy=1&copy=2&amp;x=3]]></link>
        <pubDate>${D}</pubDate>
      `),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.url).toBe('https://test.no/sak?copy=1&copy=2&x=3')
  })

  it('skips items with empty, whitespace-only, markup-only or missing titles', () => {
    const xml = rss(
      item(`<title/><link>https://test.no/t1</link><pubDate>${D}</pubDate>`) +
        item(`<title>   </title><link>https://test.no/t2</link><pubDate>${D}</pubDate>`) +
        item(`<title><![CDATA[<b> </b>]]></title><link>https://test.no/t3</link><pubDate>${D}</pubDate>`) +
        item(
          `<title><![CDATA[<script>alert(1)</script>]]></title><link>https://test.no/t4</link><pubDate>${D}</pubDate>`,
        ) +
        item(`<link>https://test.no/t5</link><pubDate>${D}</pubDate>`) +
        item(`<title>Gyldig tittel</title><link>https://test.no/gyldig</link><pubDate>${D}</pubDate>`) +
        item(`<title></title><link>https://test.no/etter-tom</link><pubDate>${D}</pubDate>`) +
        item(`<title>Etter tom</title><link>https://test.no/etter-tom</link><pubDate>${D}</pubDate>`),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Gyldig tittel', 'Etter tom'])
  })

  it('dedupes links after URL normalisation and keeps the first occurrence', () => {
    const xml = rss(
      item(`<title>Første</title><link>https://test.no/sak</link><pubDate>${D}</pubDate>`) +
        item(`<title>Duplikat</title><link>https://TEST.no/sak</link><pubDate>${D}</pubDate>`) +
        item(`<title>Tredje</title><link>https://test.no/annen</link><pubDate>${D}</pubDate>`) +
        item(`<title>Duplikat igjen</title><link>https://test.no/sak</link><pubDate>${D}</pubDate>`),
    )

    const articles = parseFeed(xml, feed)
    expect(articles.map((article) => article.title)).toEqual(['Første', 'Tredje'])
    expect(articles.map((article) => article.url)).toEqual(['https://test.no/sak', 'https://test.no/annen'])
  })
})

describe('parseFeed – images', () => {
  const entryWith = (slug: string, extra: string) =>
    item(`<title>Sak ${slug}</title><link>https://test.no/${slug}</link><pubDate>${D}</pubDate>${extra}`)

  it('henter bilde fra RSS-enclosure med bildetype og dekoder entiteter i URL-en', () => {
    const xml = rss(
      entryWith(
        'bilde',
        '<enclosure url="https://cdn.test.no/bilde.jpg?w=800&amp;h=600" type="image/jpeg" length="12345"/>',
      ),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.image).toBe('https://cdn.test.no/bilde.jpg?w=800&h=600')
    expect(article.imageCaption).toBeUndefined()
    expect('imageCaption' in article).toBe(false)
  })

  it('godtar enclosure med bilde-URL uten type, men avviser lyd, video, feil type og utrygge URL-er', () => {
    const xml = rss(
      entryWith('uten-type', '<enclosure url="https://cdn.test.no/bilde.png" length="1"/>') +
        entryWith('lyd', '<enclosure url="https://cdn.test.no/lyd.mp3" type="audio/mpeg"/>') +
        entryWith('feil-type', '<enclosure url="https://cdn.test.no/bilde.jpg" type="text/html"/>') +
        entryWith('utrygg', '<enclosure url="javascript:alert(1)" type="image/jpeg"/>') +
        entryWith('data', '<enclosure url="data:image/png;base64,AAAA" type="image/png"/>') +
        entryWith('dokument', '<enclosure url="https://cdn.test.no/dokument.pdf" type="application/pdf"/>') +
        entryWith('relativ', '<enclosure url="/bilder/bilde.jpg" type="image/jpeg"/>'),
    )
    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(7)
    expect(articles.map((a) => a.image)).toEqual([
      'https://cdn.test.no/bilde.png',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    for (const article of articles.slice(1)) expect('image' in article).toBe(false)
  })

  it('henter bilde og bildetekst fra media:content med media:title', () => {
    const xml = rss(
      entryWith(
        'media-content',
        `<media:content url="https://cdn.test.no/media.jpg" type="image/jpeg" medium="image">
          <media:title>Folk samlet seg utenfor Stortinget.</media:title>
        </media:content>`,
      ),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.image).toBe('https://cdn.test.no/media.jpg')
    expect(article.imageCaption).toBe('Folk samlet seg utenfor Stortinget.')
  })

  it('finner bilde i media:group, hopper over video og bruker media:description som bildetekst', () => {
    const xml = rss(
      entryWith(
        'media-group',
        `<media:group>
          <media:content url="https://cdn.test.no/video.mp4" type="video/mp4" medium="video"/>
          <media:content url="https://cdn.test.no/innsikt.jpg?width=1200" type="image/jpeg">
            <media:description>Statsministeren under pressekonferansen.</media:description>
          </media:content>
        </media:group>`,
      ),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.image).toBe('https://cdn.test.no/innsikt.jpg?width=1200')
    expect(article.imageCaption).toBe('Statsministeren under pressekonferansen.')
  })

  it('godtar media:content uten type når URL-en ser ut som et bilde, og avviser HTML-sider', () => {
    const xml = rss(
      entryWith('bilde-url', '<media:content url="https://cdn.test.no/uten-type.webp"/>') +
        entryWith('video-url', '<media:content url="https://cdn.test.no/klipp.mp4" medium="video"/>') +
        entryWith('side', '<media:content url="https://test.no/artikkel" type="text/html"/>') +
        entryWith('bilde-feil-type', '<media:content url="https://cdn.test.no/bilde.jpg" type="text/html"/>') +
        entryWith('utrygg', '<media:content url="javascript:alert(1)" type="image/jpeg"/>'),
    )
    const articles = parseFeed(xml, feed)
    expect(articles.map((a) => a.image)).toEqual([
      'https://cdn.test.no/uten-type.webp',
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })

  it('bruker media:thumbnail når enclosure og media:content mangler', () => {
    const xml = rss(
      entryWith('thumb', '<media:thumbnail url="https://cdn.test.no/thumb.jpg" width="640" height="360"/>'),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.image).toBe('https://cdn.test.no/thumb.jpg')
    expect(article.imageCaption).toBeUndefined()
  })

  it('avviser media:thumbnail med utrygg adresse', () => {
    const xml = rss(
      entryWith('thumb-utrygg', '<media:thumbnail url="javascript:alert(1)"/>') +
        entryWith('thumb-data', '<media:thumbnail url="data:image/png;base64,AAAA"/>'),
    )
    const articles = parseFeed(xml, feed)
    expect(articles.map((a) => a.image)).toEqual([undefined, undefined])
  })

  it('foretrekker enclosure foran media:content og media:thumbnail, og bruker mediefototeksten', () => {
    const xml = rss(
      entryWith(
        'prioritet',
        `<enclosure url="https://cdn.test.no/enclosure.jpg" type="image/jpeg"/>
         <media:content url="https://cdn.test.no/media.jpg" type="image/jpeg">
           <media:title>Bildetekst fra mediefeltet.</media:title>
         </media:content>
         <media:thumbnail url="https://cdn.test.no/thumb.jpg"/>`,
      ),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.image).toBe('https://cdn.test.no/enclosure.jpg')
    expect(article.imageCaption).toBe('Bildetekst fra mediefeltet.')
  })

  it('foretrekker media:content foran media:thumbnail', () => {
    const xml = rss(
      entryWith(
        'content-for-thumb',
        `<media:thumbnail url="https://cdn.test.no/thumb.jpg"/>
         <media:content url="https://cdn.test.no/content.jpg" type="image/jpeg"/>`,
      ),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.image).toBe('https://cdn.test.no/content.jpg')
  })

  it('henter bilde og bildetekst fra Atom link rel=enclosure og media:content', () => {
    const xml = atom(
      entry(`
        <title>Atom med bilde</title>
        <link rel="alternate" href="https://test.no/atom-bilde"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <link rel="enclosure" type="image/png" href="https://cdn.test.no/atom.png"/>
        <media:content url="https://cdn.test.no/atom-stor.jpg" type="image/jpeg">
          <media:title>Atom-bildetekst.</media:title>
        </media:content>
      `) +
        entry(`
        <title>Atom med bare medieinnhold</title>
        <link rel="alternate" href="https://test.no/atom-media"/>
        <updated>2026-01-01T00:00:00Z</updated>
        <media:content url="https://cdn.test.no/atom-media.jpg" type="image/jpeg">
          <media:description>Beskrivelse av atom-bildet.</media:description>
        </media:content>
      `),
    )
    const articles = parseFeed(xml, feed)
    expect(articles.map((a) => a.image)).toEqual([
      'https://cdn.test.no/atom.png',
      'https://cdn.test.no/atom-media.jpg',
    ])
    expect(articles[0].imageCaption).toBe('Atom-bildetekst.')
    expect(articles[1].imageCaption).toBe('Beskrivelse av atom-bildet.')
  })

  it('kutter svært lange bildetekster til 180 tegn', () => {
    const caption = 'Dette er en svært lang bildetekst som fortsetter og fortsetter. '.repeat(5).trim()
    const xml = rss(
      entryWith(
        'lang-caption',
        `<media:content url="https://cdn.test.no/lang.jpg" type="image/jpeg">
          <media:title>${caption}</media:title>
        </media:content>`,
      ),
    )
    const [article] = parseFeed(xml, feed)
    expect(article.imageCaption!.length).toBeLessThanOrEqual(180)
    expect(article.imageCaption!.endsWith('…')).toBe(true)
    expect(article.imageCaption!.startsWith('Dette er en svært lang bildetekst')).toBe(true)
  })
})

describe('parseFeed – paywall detection', () => {
  it('detects explicit subscriber tags, subscriber attributes and truthy flags', () => {
    const flagged = [
      '<paywall>true</paywall>',
      '<subscriberOnly>1</subscriberOnly>',
      '<subscriber-only>yes</subscriber-only>',
      '<requiresSubscription>true</requiresSubscription>',
      '<isAccessibleForFree>false</isAccessibleForFree>',
      '<adressa:premium>yes</adressa:premium>',
      '<premium/>',
      '<access>subscriber</access>',
    ]
    const xml = rss(
      flagged
        .map((extra, index) =>
          item(
            `<title>Sak ${index}</title><link>https://test.no/p${index}</link><pubDate>${D}</pubDate>${extra}`,
          ),
        )
        .join('') +
        item(
          `<title>Åpen</title><link>https://test.no/apen</link><pubDate>${D}</pubDate><content:encoded><![CDATA[<p>Åpen for alle</p>]]></content:encoded>`,
        ) +
        item(
          `<title>Attributt</title><link>https://test.no/attributt</link><pubDate>${D}</pubDate>`,
          'paywall="true"',
        ),
    )

    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(flagged.length + 2)
    expect(articles.map((article) => article.paywall)).toEqual([...flagged.map(() => true), false, true])
  })

  it('treats explicit false or negative flag values as not paywalled', () => {
    const xml = rss(
      item(
        `<title>Nei 1</title><link>https://test.no/n1</link><pubDate>${D}</pubDate><paywall>false</paywall>`,
      ) +
        item(
          `<title>Nei 2</title><link>https://test.no/n2</link><pubDate>${D}</pubDate><premium>0</premium><subscriberOnly>nei</subscriberOnly>`,
        ) +
        item(
          `<title>Nei 3</title><link>https://test.no/n3</link><pubDate>${D}</pubDate><isAccessibleForFree>true</isAccessibleForFree><access>free</access>`,
        ) +
        item(
          `<title>Nei 4</title><link>https://test.no/n4</link><pubDate>${D}</pubDate><plus>false</plus><paid>no</paid>`,
        ) +
        item(
          `<title>Nei 5</title><link>https://test.no/n5</link><pubDate>${D}</pubDate><paywall>nei</paywall>`,
        ),
    )

    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(5)
    expect(articles.every((article) => article.paywall === false)).toBe(true)
  })

  it('flags Adressa /pluss/ URLs as paywalled but not other URLs', () => {
    const links = [
      'https://www.adressa.no/pluss/nyheter/article123.ece',
      'https://adressa.no/pluss/kultur/article456.ece',
      'https://www.adressa.no/PLUSS/sport/article789.ece',
      'https://www.adressa.no/nyheter/trondheim/i/abc/pluss-sak',
      'https://www.adressa.no/nyheter/article1.ece',
      'https://example.com/pluss/article',
      'https://www.adressa.no/nyheter/article2.ece?ref=pluss',
    ]
    const xml = rss(
      links
        .map((link, index) => item(`<title>Sak ${index}</title><link>${link}</link><pubDate>${D}</pubDate>`))
        .join(''),
    )

    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(links.length)
    expect(articles.map((article) => article.paywall)).toEqual([true, true, true, false, false, false, false])
  })
})

describe('parseFeed – XML safety and validation', () => {
  it('rejects DTD declarations, entity declarations and entity-expansion payloads', () => {
    const payloads = [
      '<!DOCTYPE rss SYSTEM "https://evil.example/feed.dtd"><rss version="2.0"><channel/></rss>',
      '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;">]><rss version="2.0"><channel><item><title>&lol2;</title></item></channel></rss>',
      '<!doctype rss><rss version="2.0"><channel/></rss>',
    ]
    for (const payload of payloads) {
      expect(() => parseFeed(payload, feed)).toThrow(/DTD|ENTITY/)
    }
  })

  it('rejects empty or whitespace-only input', () => {
    expect(() => parseFeed('', feed)).toThrow(/empty/i)
    expect(() => parseFeed('   \n\t  ', feed)).toThrow(/empty/i)
  })

  it('throws on malformed XML', () => {
    const malformed = [
      '<rss version="2.0"><channel><item><title>Broken</item></channel></rss>',
      '<rss version="2.0"><channel><item><title>A & B</title></item></channel></rss>',
      'not xml at all',
      '<rss version="2.0"><channel><item><title>X</title></channel></rss>',
    ]
    for (const xml of malformed) {
      expect(() => parseFeed(xml, feed)).toThrow(/Invalid XML/)
    }
  })

  it('throws on well-formed XML that is not an RSS or Atom feed', () => {
    const nonFeeds = [
      '<html><body><p>Ikke en feed</p></body></html>',
      '<root><item><title>X</title></item></root>',
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><channel/></rdf:RDF>',
    ]
    for (const xml of nonFeeds) {
      expect(() => parseFeed(xml, feed)).toThrow(/Unsupported feed/)
    }
  })

  it('throws on multiple roots and on RSS without a channel', () => {
    expect(() =>
      parseFeed('<rss version="2.0"><channel/></rss><rss version="2.0"><channel/></rss>', feed),
    ).toThrow(/root/)
    expect(() => parseFeed('<rss version="2.0"></rss>', feed)).toThrow(/channel/)
  })

  it('accepts a BOM and leading whitespace before the XML declaration, and self-closing optional fields', () => {
    const xml =
      '\uFEFF  \n<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<rss version="2.0"><channel><item>' +
      '<title>Med BOM</title><link>https://test.no/bom</link><description/><category/>' +
      `<pubDate>${D}</pubDate>` +
      '</item></channel></rss>\n'
    const articles = parseFeed(xml, feed)
    expect(articles).toHaveLength(1)
    expect(articles[0]).toMatchObject({
      title: 'Med BOM',
      description: '',
      category: '',
      url: 'https://test.no/bom',
      paywall: false,
    })
  })
})
