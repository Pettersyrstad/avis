import '@fontsource-variable/newsreader/standard.css'
import '@fontsource-variable/source-sans-3'
import './style.css'

/*
 * Rolig Avis – papiravis-utgaven.
 *
 * API-kontrakt (fra /api/news og /api/refresh):
 *   Story { id, title, lead, paragraphs[], section, arguments? { for?, against? },
 *           published, links[{ source, url, paywall, feedId }], local, ai }
 *
 * Typene under er bevisst løsere enn kontrakten: et gammelt service worker-cache
 * kan levere eldre JSON (med `points` og uten `lead`/`paragraphs`), så all
 * normalisering skjer defensivt uten at rendering kaster.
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
}

interface StoryVM {
  id: string
  title: string
  section: string
  lead: string
  paragraphs: string[]
  args: { for?: string; against?: string } | null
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
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text) node.textContent = text
  return node
}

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
    published,
    links,
    local: asBool(s.local),
    ai: asBool(s.ai),
  }
}

function normalizeEdition(raw: unknown): EditionVM {
  const edition = (raw && typeof raw === 'object' ? raw : {}) as WireEdition
  const stories = Array.isArray(edition.stories)
    ? edition.stories
        .map((story, index) => normalizeStory(story, index))
        .filter((story): story is StoryVM => story !== null)
    : []
  return {
    stories,
    updated:
      typeof edition.updated === 'number' && Number.isFinite(edition.updated)
        ? edition.updated
        : undefined,
    refreshing: asBool(edition.refreshing),
    ai: asString(edition.ai) || undefined,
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

/* ---------- Tilstand ---------- */

const headings = { today: 'Forsiden', local: 'Trondheim', all: 'Alle saker' } as const
type View = keyof typeof headings

const tabs = [...document.querySelectorAll<HTMLButtonElement>('.tabs button[data-view]')]
const sync = $<HTMLButtonElement>('#sync')
const notice = $('#notice')
const storiesEl = $<HTMLElement>('#stories')
const moreBtn = $<HTMLButtonElement>('#more')

let view: View = 'today'
let data: EditionVM | undefined
let limit = 16
let size = read<number>('size', 0)
if (typeof size !== 'number' || !Number.isFinite(size)) size = 0
size = Math.min(3, Math.max(-1, Math.round(size)))
let seq = 0
let poll: number | undefined

/* ---------- Tekststørrelse: --scale = 1 + size * 0.12, size -1..3 ---------- */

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

$('#top').addEventListener('click', () => window.scrollTo(0, 0))

/* ---------- Seksjonsfaner ---------- */

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const next = tab.dataset.view as View
    if (!(next in headings)) return
    view = next
    for (const button of tabs) button.setAttribute('aria-pressed', String(button === tab))
    storiesEl.dataset.view = view
    limit = 16
    render()
    void load()
  })
})

/* ---------- Sync-knapp (typografisk, uten ikon) ---------- */

type SyncState = 'idle' | 'updated' | 'busy' | 'error'
function renderSync(state: SyncState, updated?: number) {
  sync.dataset.state = state
  sync.replaceChildren()
  if (state === 'busy') {
    sync.append(el('span', 'sync-prefix', 'Oppdaterer …'))
    sync.title = 'Oppdaterer saker …'
    sync.setAttribute('aria-label', 'Oppdaterer saker')
  } else if (state === 'error') {
    sync.append(el('span', 'sync-prefix', 'Prøv igjen'))
    sync.title = 'Kunne ikke oppdatere. Trykk for å prøve igjen.'
    sync.setAttribute('aria-label', 'Kunne ikke oppdatere. Prøv igjen.')
  } else if (state === 'updated' && updated) {
    sync.append(
      el('span', 'sync-prefix', 'Oppdatert'),
      document.createTextNode(' '),
      el('time', 'sync-clock', clock(updated)),
    )
    const label = 'Oppdatert ' + stamp(updated) + '. Trykk for å hente ferske saker.'
    sync.title = label
    sync.setAttribute('aria-label', label)
  } else {
    sync.append(el('span', 'sync-prefix', 'Oppdater'))
    sync.title = 'Hent ferske saker'
    sync.setAttribute('aria-label', 'Oppdater sakene')
  }
}
renderSync('idle')
sync.addEventListener('click', () => void load(true))

/* ---------- Artikkel ---------- */

function card(s: StoryVM) {
  const article = el('article')

  const meta = el('div', 'meta')
  const label = el('span', 'section', s.section)
  label.dataset.section = s.section
  const published = el('time', '', stamp(s.published))
  published.dateTime = new Date(s.published).toISOString()
  meta.append(label, published)

  article.append(meta, el('h3', '', s.title))

  if (s.lead) article.append(el('p', 'lead', s.lead))

  if (s.paragraphs.length) {
    const body = el('div', 'body')
    for (const paragraph of s.paragraphs) body.append(el('p', '', paragraph))
    article.append(body)
  }

  if (s.args) {
    const box = el('aside', 'arguments')
    box.setAttribute('aria-label', 'Argumenter i saken')
    box.append(el('div', 'arg-title', 'Argumenter i saken'))
    const list = el('div', 'arg-list')
    if (s.args.for) {
      const row = el('p', 'arg-row')
      row.append(el('strong', '', 'For:'), ' ' + s.args.for)
      list.append(row)
    }
    if (s.args.against) {
      const row = el('p', 'arg-row')
      row.append(el('strong', '', 'Mot:'), ' ' + s.args.against)
      list.append(row)
    }
    box.append(list)
    article.append(box)
  }

  const bottom = el('div', 'bottom')
  const sources = el('div', 'sources')
  sources.append(el('span', 'sources-label', 'Kilder:'))
  s.links.forEach((link, index) => {
    if (index > 0) sources.append(el('span', 'sep', '·'))
    const source = el('a', 'source', link.source)
    source.href = link.url
    source.target = '_blank'
    source.rel = 'noopener noreferrer'
    if (link.paywall || link.feedId === 'adressa') {
      source.title = 'Les hos ' + link.source + ' · Kan kreve abonnement'
    }
    sources.append(source)
  })

  const primary = s.links[0]
  const original = el('a', 'original')
  original.append(
    document.createTextNode('Les original hos ' + (primary?.source ?? 'kilden') + ' '),
    el('span', 'arrow', '→'),
  )
  original.href = primary?.url || '#'
  original.target = '_blank'
  original.rel = 'noopener noreferrer'
  bottom.append(sources, original)
  article.append(bottom)

  const payLinks = s.links.filter((link) => link.paywall || link.feedId === 'adressa')
  if (payLinks.length) {
    const notes = [
      ...new Set(
        payLinks.map(
          (link) =>
            link.source + ' · ' + (link.paywall ? 'Abonnement' : 'Kan kreve abonnement'),
        ),
      ),
    ]
    article.append(el('p', 'note', notes.join('  ·  ')))
  }

  return article
}

/* ---------- Rendering ---------- */

function currentItems(): StoryVM[] {
  const all = data?.stories ?? []
  if (view === 'local') return all.filter((story) => story.local)
  if (view === 'today') return all.slice(0, 8)
  return [...all].sort((a, b) => b.published - a.published)
}

function render() {
  const items = currentItems()
  const visible = items.slice(0, limit)

  $('#heading').textContent = headings[view]
  $('#count').textContent = items.length + (items.length === 1 ? ' sak' : ' saker')
  storiesEl.dataset.view = view

  const nodes = visible.map((story) => card(story))
  if (view === 'today' && nodes[0]) nodes[0].classList.add('lead-story')
  storiesEl.replaceChildren(...nodes)

  if (!items.length) {
    storiesEl.append(
      el(
        'p',
        'empty',
        view === 'local'
          ? 'Ingen lokale saker i denne utgaven akkurat nå. Prøv å oppdatere litt senere.'
          : 'Ingen saker i utgaven akkurat nå. Prøv å oppdatere litt senere.',
      ),
    )
  }

  moreBtn.hidden = items.length <= limit
}

moreBtn.addEventListener('click', () => {
  limit += 16
  render()
})

/* ---------- Henting ---------- */

function setNotice(text: string) {
  notice.textContent = text
}

async function load(force = false) {
  const id = ++seq
  window.clearTimeout(poll)
  // Kun visning sendes til API-et; alle kilder er alltid med i bakgrunnen.
  const params = new URLSearchParams({ view })

  if (force) {
    sync.disabled = true
    renderSync('busy', data?.updated)
  }

  try {
    const response = await fetch('/api/' + (force ? 'refresh' : 'news') + '?' + params.toString(), {
      method: force ? 'POST' : 'GET',
    })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const json: unknown = await response.json()
    if (id !== seq) return

    data = normalizeEdition(json)
    const offline = response.headers.has('X-Offline')

    if (offline) {
      setNotice('Uten nett. Viser siste lagrede utgave.')
    } else if (!data.stories.length) {
      setNotice('Ingen saker akkurat nå. Prøv å oppdatere om litt.')
    } else {
      setNotice('')
    }

    renderSync('updated', data.updated)
    render()

    if (!offline && (data.refreshing || data.ai === 'pending')) {
      poll = window.setTimeout(() => void load(), 2200)
    }
  } catch {
    if (id !== seq) return
    setNotice('Fikk ikke kontakt med nyhetstjenesten. Prøv å oppdatere igjen.')
    renderSync('error')
  } finally {
    if (id === seq) sync.disabled = false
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
  if (!document.hidden && Date.now() - (data?.updated ?? 0) > 900_000) {
    date()
    void load()
  }
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data === 'ready') void load()
  })
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
}
