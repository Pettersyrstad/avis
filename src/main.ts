import '@fontsource-variable/newsreader/standard.css'
import '@fontsource-variable/source-sans-3'
import './style.css'

/*
 * Avis – en minimalistisk, gammelnorsk papiravis-utgave.
 *
 * API-kontrakt (fra /api/news eller statisk ./edition.json):
 *   Story { id, title, lead, paragraphs[], section, arguments? { for?, against? },
 *           image?, imageCaption?, published, links[{ source, url, paywall, feedId }],
 *           local, ai }
 *
 * Typene under er bevisst løsere enn kontrakten: en gammel service worker-cache
 * kan levere eldre JSON (med `points` og uten `lead`/`paragraphs`/`image`), så
 * all normalisering skjer defensivt uten at rendering kaster.
 */

interface WireArguments {
  for?: unknown
  against?: unknown
}
interface WireLink {
  source?: unknown
  url?: unknown
  paywall?: unknown
  feedId?: unknown
}
interface WireStory {
  id?: unknown
  title?: unknown
  section?: unknown
  lead?: unknown
  paragraphs?: unknown
  arguments?: unknown
  image?: unknown
  imageCaption?: unknown
  contextNote?: unknown
  factNote?: unknown
  /** Eldre utgaver leverte punkter i stedet for lead/paragraphs. */
  points?: unknown
  published?: unknown
  links?: unknown
  local?: unknown
  ai?: unknown
}
interface WireEdition {
  stories?: unknown
  updated?: unknown
  refreshing?: unknown
  ai?: unknown
  aiSpotlight?: unknown
  overlooked?: unknown
}

interface OverlookedVM {
  title: string
  points: string[]
  summary: string
  source: string
  url: string
}

interface StoryVM {
  id: string
  title: string
  section: string
  lead: string
  paragraphs: string[]
  args: { for?: string; against?: string } | null
  image: string
  imageCaption: string
  contextNote: string
  factNote: string
  published: number
  links: { source: string; url: string; paywall: boolean; feedId: string }[]
  local: boolean
  ai: boolean
}
interface EditionVM {
  stories: StoryVM[]
  updated?: number
  refreshing: boolean
  ai?: string
  aiSpotlight?: StoryVM
  overlooked: OverlookedVM[]
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text) node.textContent = text
  return node
}

/* Nøkkelen bevares som 'rolig-size' av hensyn til eksisterende installasjoner. */
function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('rolig-' + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem('rolig-' + key, JSON.stringify(value))
  } catch {
    /* Privat modus kan blokkere lagring. */
  }
}

const asString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const asBool = (value: unknown): boolean => value === true
function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((text) => text.length > 0)
}

function normalizeStory(raw: unknown, index: number): StoryVM | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as WireStory

  const title = asString(s.title)
  if (!title) return null

  // Nytt format: lead + paragraphs. Eldre cache: points[].
  let lead = asString(s.lead)
  let paragraphs = asStringArray(s.paragraphs)
  if (!paragraphs.length) {
    const points = asStringArray(s.points)
    if (!lead && points.length) {
      lead = points[0]
      paragraphs = points.slice(1)
    } else {
      paragraphs = points
    }
  }

  let args: StoryVM['args'] = null
  if (s.arguments && typeof s.arguments === 'object') {
    const a = s.arguments as WireArguments
    const forText = asString(a.for)
    const againstText = asString(a.against)
    if (forText || againstText) {
      args = { for: forText || undefined, against: againstText || undefined }
    }
  }

  const links = Array.isArray(s.links)
    ? s.links
        .map((entry) => {
          const link = (entry ?? {}) as WireLink
          return {
            source: asString(link.source) || 'Kilden',
            url: asString(link.url),
            paywall: asBool(link.paywall),
            feedId: asString(link.feedId),
          }
        })
        .filter((link) => link.url.length > 0)
    : []

  const published =
    typeof s.published === 'number' && Number.isFinite(s.published) ? s.published : Date.now()

  return {
    id: asString(s.id) || `sak-${index}`,
    title,
    section: asString(s.section) || 'Norge',
    lead,
    paragraphs,
    args,
    image: asString(s.image),
    imageCaption: asString(s.imageCaption),
    contextNote: asString(s.contextNote),
    factNote: asString(s.factNote),
    published,
    links,
    local: asBool(s.local),
    ai: asBool(s.ai),
  }
}

function normalizeEdition(raw: unknown): EditionVM {
  // API-et kan levere enten { stories: [...] } eller en ren liste.
  let rawStories: unknown = []
  let edition: WireEdition = {}
  if (Array.isArray(raw)) {
    rawStories = raw
  } else if (raw && typeof raw === 'object') {
    edition = raw as WireEdition
    rawStories = edition.stories
  }
  const stories = Array.isArray(rawStories)
    ? rawStories
        .map((story, index) => normalizeStory(story, index))
        .filter((story): story is StoryVM => story !== null)
    : []
  const aiSpotlight = edition.aiSpotlight ? normalizeStory(edition.aiSpotlight, -1) ?? undefined : undefined
  const overlooked = Array.isArray(edition.overlooked)
    ? edition.overlooked
        .map((row) => {
          const item = (row ?? {}) as {
            title?: unknown
            points?: unknown
            summary?: unknown
            source?: unknown
            url?: unknown
          }
          return {
            title: asString(item.title),
            points: asStringArray(item.points).slice(0, 2),
            summary: asString(item.summary),
            source: asString(item.source),
            url: asString(item.url),
          }
        })
        .filter((item) => item.title && item.url)
    : []
  return {
    stories,
    updated:
      typeof edition.updated === 'number' && Number.isFinite(edition.updated)
        ? edition.updated
        : undefined,
    refreshing: asBool(edition.refreshing),
    ai: asString(edition.ai) || undefined,
    aiSpotlight,
    overlooked,
  }
}

/* ---------- Dato og klokkeslett (bokmål, Oslo-tid) ---------- */

const timeZone = 'Europe/Oslo'
const format = (ms: number, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('nb-NO', { timeZone, ...opts }).format(ms)
const clock = (ms: number) => format(ms, { hour: '2-digit', minute: '2-digit' }).replace('.', ':')
function stamp(ms: number) {
  const day = (t: number) => format(t, { day: 'numeric', month: 'short' })
  const prefix =
    day(ms) === day(Date.now())
      ? ''
      : day(ms) === day(Date.now() - 86400_000)
        ? 'I går '
        : day(ms) + ' '
  return prefix + clock(ms)
}
function date() {
  const day = format(Date.now(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  $('#date').textContent = day[0].toUpperCase() + day.slice(1)
}
date()

/* ---------- Tekststørrelse: --scale = 1 + size * 0.12, size -1..3 ---------- */

let size = read<number>('size', 0)
if (typeof size !== 'number' || !Number.isFinite(size)) size = 0
size = Math.min(3, Math.max(-1, Math.round(size)))

function applyScale() {
  document.documentElement.style.setProperty('--scale', String(1 + size * 0.12))
  $<HTMLButtonElement>('#smaller').disabled = size <= -1
  $<HTMLButtonElement>('#larger').disabled = size >= 3
}
function scale(step: number) {
  size = Math.min(3, Math.max(-1, size + step))
  applyScale()
  save('size', size)
}
applyScale()
$('#smaller').addEventListener('click', () => scale(-1))
$('#larger').addEventListener('click', () => scale(1))

/* ---------- Tilstand ---------- */

let data: EditionVM | undefined
let seq = 0
let poll: number | undefined
let retry: number | undefined
let lastSignature = ''
/** Ekspanderte artikler bevares også ved stille bakgrunnsoppdatering. */
const expandedIds = new Set<string>()

/* ---------- Byggeklosser ---------- */

function photo(s: StoryVM, eager: boolean): HTMLElement | null {
  if (!s.image) return null
  const figure = el('figure', 'photo')
  const img = document.createElement('img')
  img.alt = s.imageCaption || s.title
  img.loading = eager ? 'eager' : 'lazy'
  img.decoding = 'async'
  img.referrerPolicy = 'no-referrer'
  // En ødelagt eller altfor liten/generisk ekstern bilde-URL skal aldri gi stygg boks eller logo.
  img.addEventListener('error', () => figure.remove(), { once: true })
  img.addEventListener(
    'load',
    () => {
      if (img.naturalWidth < 300 || img.naturalHeight < 180) figure.remove()
    },
    { once: true },
  )
  img.src = s.image
  figure.append(img)
  if (s.imageCaption) figure.append(el('figcaption', '', s.imageCaption))
  return figure
}

const conflictLabelPattern =
  /\b(?:israel\w*|gaza\w*|hamas|palestin\w*|ukraina\w*|russland|russisk\w*|iran\w*|cuba\w*|trump|usa|luftangrep\w*|våpenhvile\w*|krig(?:en)?|etterretning\w*)\b/i

function argumentsBox(s: StoryVM): HTMLElement | null {
  const args = s.args
  if (!args || (!args.for && !args.against)) return null
  const isConflict = conflictLabelPattern.test(s.title + ' ' + s.lead)
  const heading = isConflict ? 'Perspektiver i saken' : 'Argumenter i saken'
  const firstLabel = isConflict ? 'Én side:' : 'For:'
  const secondLabel = isConflict ? 'Annen side:' : 'Mot:'
  const box = el('aside', 'arguments')
  box.setAttribute('aria-label', heading)
  box.append(el('h4', 'arg-title', heading))
  if (args.for) {
    const row = el('p', 'arg-row')
    row.append(el('strong', '', firstLabel), ' ' + args.for)
    box.append(row)
  }
  if (args.against) {
    const row = el('p', 'arg-row')
    row.append(el('strong', '', secondLabel), ' ' + args.against)
    box.append(row)
  }
  return box
}

function byline(s: StoryVM): HTMLElement | null {
  const seen = new Set<string>()
  const sources = s.links.filter((link) => {
    if (!link.url || seen.has(link.source)) return false
    seen.add(link.source)
    return true
  })
  if (!sources.length) return null

  const foot = el('footer', 'byline')
  sources.forEach((link, index) => {
    if (index > 0) foot.append(el('span', 'byline-sep', '·'))
    const paywalled = link.paywall || link.feedId === 'adressa'
    const label = paywalled ? `${link.source} (abonnement)` : link.source
    const anchor = el('a', 'source', label)
    anchor.href = link.url
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    if (paywalled) anchor.title = 'Kan kreve abonnement'
    foot.append(anchor)
  })
  return foot
}

interface CardOptions {
  /** Hovedoppslaget på forsiden. */
  lead?: boolean
  /** Vis seksjonsnavn i stikktittelen (forsiden); ellers bare klokkeslett. */
  showSection?: boolean
}

function createArticle(s: StoryVM, options: CardOptions = {}): HTMLElement {
  const isLead = options.lead === true
  const article = el('article', isLead ? 'lead-story' : 'story')
  article.dataset.id = s.id
  if (isLead && s.image) article.classList.add('has-photo')

  const meta = el('div', 'meta')
  if (options.showSection) {
    const kicker = el('span', 'kicker', s.section)
    kicker.dataset.section = s.section
    meta.append(kicker)
  }
  const published = el('time', '', stamp(s.published))
  published.dateTime = new Date(s.published).toISOString()
  meta.append(published)
  article.append(meta)

  const heading = el('h3', '', s.title)
  const figure = photo(s, isLead)
  const contextLine = s.contextNote ? el('p', 'context-note', s.contextNote) : null
  const leadParagraph = s.lead ? el('p', 'lead', s.lead) : null

  if (isLead) {
    // Hovedoppslag: stort bilde øverst på mobil og i høyre kolonne på
    // desktop; overskrift + ingress pakkes i én tekstblokk slik at de
    // alltid henger tett sammen (ingen tom glipe mellom dem).
    if (figure) article.append(figure)
    const leadText = el('div', 'lead-text')
    leadText.append(heading)
    if (contextLine) leadText.append(contextLine)
    if (leadParagraph) leadText.append(leadParagraph)
    article.append(leadText)
  } else {
    article.append(heading)
    if (figure) article.append(figure)
    if (contextLine) article.append(contextLine)
    if (leadParagraph) article.append(leadParagraph)
  }

  const paragraphs = s.paragraphs.filter((text) => text.length > 0)
  if (paragraphs.length) {
    const initialCount = isLead ? 6 : 4
    const body = el('div', 'body')
    paragraphs.slice(0, initialCount).forEach((text) => body.append(el('p', '', text)))

    let more: HTMLDivElement | null = null
    let expand: HTMLButtonElement | null = null
    if (paragraphs.length > initialCount) {
      more = el('div', 'body-more') as HTMLDivElement
      more.hidden = true
      paragraphs.slice(initialCount).forEach((text) => more!.append(el('p', '', text)))
      body.append(more)

      expand = el('button', 'expand', 'Les hele artikkelen') as HTMLButtonElement
      expand.type = 'button'
      expand.setAttribute('aria-expanded', 'false')
      expand.setAttribute('aria-controls', 'more-' + s.id)
      more.id = 'more-' + s.id

      const setOpen = (open: boolean) => {
        if (!more || !expand) return
        more.hidden = !open
        expand.setAttribute('aria-expanded', String(open))
        expand.textContent = open ? 'Vis kortere' : 'Les hele artikkelen'
        article.classList.toggle('is-open', open)
        if (open) expandedIds.add(s.id)
        else expandedIds.delete(s.id)
      }
      expand.addEventListener('click', () => setOpen(more!.hidden === true))
      article.append(body, expand)

      if (expandedIds.has(s.id)) {
        // Sett åpen-tilstand uten å trigge klikk-logikk dobbelt.
        more.hidden = false
        expand.setAttribute('aria-expanded', 'true')
        expand.textContent = 'Vis kortere'
        article.classList.add('is-open')
      }
    } else {
      article.append(body)
    }
  }

  const args = argumentsBox(s)
  if (args) article.append(args)

  if (s.factNote) {
    const note = el('p', 'fact-note')
    note.append(el('strong', '', 'Kilde- og faktasjekk: '), s.factNote)
    article.append(note)
  }

  const sourceLine = byline(s)
  if (sourceLine) article.append(sourceLine)

  return article
}

/* ---------- Inndeling i fire papiravis-seksjoner (ingen duplikater) ---------- */

interface Paper {
  top: StoryVM[]
  trondheim: StoryVM[]
  norge: StoryVM[]
  verden: StoryVM[]
}

function isStub(s: StoryVM): boolean {
  const bodyText = s.paragraphs.join(' ')
  if (s.paragraphs.length <= 1 && (!s.paragraphs[0] || /^Publisert av /i.test(s.paragraphs[0]))) return true
  return s.paragraphs.length < 2 && (s.lead + ' ' + bodyText).length < 220
}

function preferFull(list: StoryVM[], limit: number, minFallback = 4): StoryVM[] {
  const full = list.filter((s) => !isStub(s))
  if (full.length >= minFallback) return full.slice(0, limit)
  const stubs = list.filter(isStub)
  return [...full, ...stubs].slice(0, limit)
}

function partition(stories: StoryVM[]): Paper {
  // Prioriter alltid fulle, lange avisartikler fremfor korte 1-setnings-stubber.
  const fullStories = stories.filter((s) => !isStub(s))
  const pool = fullStories.length >= 12 ? fullStories : stories
  const top = pool.slice(0, 6)
  const used = new Set(top.map((s) => s.id))

  const trondheim: StoryVM[] = []
  const norge: StoryVM[] = []
  const verden: StoryVM[] = []

  for (const story of stories) {
    if (used.has(story.id)) continue
    if (story.local || story.section === 'Trondheim') trondheim.push(story)
    else if (story.section === 'Norge' || story.section === 'Viktig for deg') norge.push(story)
    else if (story.section === 'Verden') verden.push(story)
    else norge.push(story) // Defensivt: ukjent seksjon havner i Norge.
  }

  return {
    top,
    trondheim: preferFull(trondheim, 20),
    norge: preferFull(norge, 18),
    verden: preferFull(verden, 18),
  }
}

/* ---------- Rendering ---------- */

function fillGrid(name: 'trondheim' | 'norge' | 'verden', stories: StoryVM[]) {
  const grid = document.querySelector<HTMLElement>(`[data-grid="${name}"]`)
  if (!grid) return
  grid.replaceChildren(...stories.map((story) => createArticle(story)))

  const section = grid.closest('section')
  if (!section) return
  let empty = section.querySelector<HTMLElement>('.section-empty')
  if (!stories.length) {
    if (!empty) {
      empty = el('p', 'section-empty', 'Ingen saker i denne seksjonen akkurat nå.')
      section.append(empty)
    }
  } else {
    empty?.remove()
  }
}

function render() {
  const paper = partition(data?.stories ?? [])

  const front = $('#sec-topp')
  front.replaceChildren()
  if (paper.top.length) {
    const [lead, ...rest] = paper.top
    front.append(createArticle(lead, { lead: true, showSection: true }))
    if (rest.length) {
      const grid = el('div', 'paper-grid front-grid')
      grid.append(...rest.map((story) => createArticle(story, { showSection: true })))
      front.append(grid)
    }
  }

  fillGrid('trondheim', paper.trondheim)
  fillGrid('norge', paper.norge)
  fillGrid('verden', paper.verden)

  const kiSection = document.querySelector<HTMLElement>('#sec-ki')
  const kiSlot = document.querySelector<HTMLElement>('[data-grid="ki"]')
  const overlookedBox = document.querySelector<HTMLElement>('#overlooked')
  const overlookedUl = document.querySelector<HTMLElement>('#overlooked-list')
  if (kiSection && kiSlot) {
    const hasKi = Boolean(data?.aiSpotlight)
    const hasOverlooked = Boolean(data?.overlooked?.length)
    kiSection.hidden = !hasKi && !hasOverlooked
    kiSlot.replaceChildren(...(data?.aiSpotlight ? [createArticle(data.aiSpotlight)] : []))
    if (overlookedBox && overlookedUl) {
      overlookedBox.hidden = !hasOverlooked
      overlookedUl.replaceChildren(
        ...(data?.overlooked ?? []).map((item) => {
          const li = el('li')
          const a = el('a', 'overlooked-link', item.title)
          a.href = item.url
          a.target = '_blank'
          a.rel = 'noopener noreferrer'
          li.append(a, el('span', 'overlooked-source', ' · ' + item.source))
          if (item.points.length) {
            const ul = el('ul', 'overlooked-points')
            for (const pt of item.points) ul.append(el('li', '', pt))
            li.append(ul)
          } else if (item.summary) {
            li.append(el('p', 'overlooked-summary', item.summary))
          }
          return li
        }),
      )
    }
  }
}

function signature(edition: EditionVM): string {
  return JSON.stringify([
    edition.stories.map((s) => [
      s.id,
      s.title,
      s.lead,
      s.paragraphs,
      s.args,
      s.image,
      s.imageCaption,
      s.contextNote,
      s.links,
    ]),
    edition.aiSpotlight?.id,
    edition.aiSpotlight?.title,
  ])
}

/* ---------- Henting: /api/news først, deretter statisk edition.json ---------- */

function setNotice(text: string) {
  $('#notice').textContent = text
}

interface FetchResult {
  json: unknown
  offline: boolean
}

async function fetchJson(url: string): Promise<FetchResult> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url)
  let json: unknown
  try {
    json = await response.json()
  } catch {
    throw new Error('Ugyldig JSON fra ' + url)
  }
  return { json, offline: response.headers.has('X-Offline') }
}

function schedulePoll(delay: number) {
  window.clearTimeout(poll)
  poll = window.setTimeout(() => void load(), delay)
}
function scheduleRetry() {
  window.clearTimeout(retry)
  retry = window.setTimeout(() => void load(), 12_000)
}

async function load() {
  const id = ++seq
  window.clearTimeout(poll)
  window.clearTimeout(retry)

  // På statisk GitHub Pages-hosting hentes edition.json direkte uten 404 på /api/news.
  // Lokalt og på Cloud Run prøves API-et først, med edition.json som fallback.
  const staticHost = location.hostname.endsWith('.github.io')
  const candidates = staticHost ? ['./edition.json'] : ['/api/news', './api/news', './edition.json']
  let result: FetchResult | undefined
  for (const url of candidates) {
    try {
      result = await fetchJson(url)
      break
    } catch {
      /* Prøv neste kilde. */
    }
  }

  if (id !== seq) return

  if (!result) {
    if (!data) {
      setNotice(
        'Kunne ikke hente avisen akkurat nå. Sjekk nettforbindelsen — den prøver igjen automatisk.',
      )
    }
    scheduleRetry()
    return
  }

  const edition = normalizeEdition(result.json)
  data = edition

  if (result.offline) {
    setNotice('Uten nett. Viser siste lagrede utgave.')
  } else if (!edition.stories.length) {
    setNotice('Avisen er tom akkurat nå. Prøv igjen litt senere.')
  } else {
    setNotice('')
  }

  const nextSignature = signature(edition)
  if (nextSignature !== lastSignature) {
    lastSignature = nextSignature
    render()
  }

  // Mens AI-sammendrag eller oppdatering pågår, hent ferske data i bakgrunnen.
  if (!result.offline && (edition.refreshing || edition.ai === 'pending')) {
    schedulePoll(2400)
  }
}

void load()

setInterval(() => {
  if (!document.hidden) {
    date()
    void load()
  }
}, 15 * 60_000)

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    date()
    if (Date.now() - (data?.updated ?? 0) > 900_000) void load()
  }
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data === 'ready') void load()
  })
  // Relativ sti slik at sw.js også registreres under GitHub Pages-undermappe.
  void navigator.serviceWorker.register('./sw.js').catch(() => {})
}
