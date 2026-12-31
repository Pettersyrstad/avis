import '@fontsource-variable/newsreader/standard.css'
import '@fontsource-variable/source-sans-3'
import './style.css'
import './settings.css'
import {
  createElement,
  SlidersHorizontal,
  RefreshCw,
  X,
  MapPin,
  Globe2,
  Bookmark,
  ArrowUp,
  ArrowRight,
  Landmark,
  Star,
  Sun,
  Layers,
} from 'lucide'
import type { Edition, Story } from './core/types'

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const icon = (node: typeof X, size = 20) =>
  createElement(node, { width: size, height: size, 'stroke-width': 1.75, 'aria-hidden': 'true' })
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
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
    /* Private browsing may disable storage. */
  }
}
const timeZone = 'Europe/Oslo'
const format = (ms: number, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('nb-NO', { timeZone, ...opts }).format(ms)
const clock = (ms: number) => format(ms, { hour: '2-digit', minute: '2-digit' }).replace('.', ':')
function stamp(ms: number) {
  const day = (t: number) => format(t, { day: 'numeric', month: 'short' })
  const prefix =
    day(ms) === day(Date.now()) ? '' : day(ms) === day(Date.now() - 86400_000) ? 'I går ' : day(ms) + ' '
  return prefix + clock(ms)
}
function date() {
  const day = format(Date.now(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  $('#date').textContent = day[0].toUpperCase() + day.slice(1)
}
date()
const settings = $<HTMLDialogElement>('#settings')
const tabs = [...document.querySelectorAll<HTMLButtonElement>('nav button')]
const saved = read<Record<string, Story>>('saved', {})
const options = read<Record<string, boolean>>('options', {
  nrk: true,
  vg: true,
  tv2: true,
  local: true,
  sport: false,
})
const headings = { today: 'Dagens oversikt', local: 'Nytt fra Trondheim', all: 'Alle kilder' }
let view: keyof typeof headings = 'today'
let data: Edition | undefined
let limit = 16
let size = read<number>('size', 0)
let seq = 0
let poll: number | undefined
let savedOnly = false
const sync = $<HTMLButtonElement>('#sync')
const refresh = $<HTMLButtonElement>('#refresh')
const notice = $('#notice')
$('#open').append(icon(SlidersHorizontal, 22))
$('#open').onclick = () => settings.showModal()
$('#close').append(icon(X, 24))
$('#close').onclick = () => settings.close()
settings.onclick = (e) => {
  if (e.target !== settings) return
  const rect = settings.getBoundingClientRect()
  if (e.clientX < rect.left || e.clientY < rect.top) settings.close()
}
$('#top').append(icon(ArrowUp, 18))
$('#top').onclick = () => window.scrollTo(0, 0)
sync.prepend(icon(RefreshCw, 17))
refresh.prepend(icon(RefreshCw, 18))
function scale(step: number) {
  size = Math.min(3, Math.max(-1, size + step))
  document.documentElement.style.setProperty('--scale', String(1 + size * 0.12))
  $<HTMLButtonElement>('#smaller').disabled = size === -1
  $<HTMLButtonElement>('#larger').disabled = size === 3
  save('size', size)
}
scale(0)
$('#smaller').onclick = () => scale(-1)
$('#larger').onclick = () => scale(1)
for (const input of document.querySelectorAll<HTMLInputElement>('#settings input')) {
  input.checked = !!options[input.name]
  input.onchange = () => {
    if (input.name === 'saved') {
      savedOnly = input.checked
      render()
      return
    }
    options[input.name] = input.checked
    save('options', options)
    limit = 16
    void load()
  }
}
tabs.forEach((tab, i) => {
  tab.prepend(icon([Sun, MapPin, Layers][i]))
  tab.onclick = () => {
    view = tab.dataset.view as keyof typeof headings
    for (const b of tabs) b.setAttribute('aria-pressed', String(b === tab))
    limit = 16
    render()
    void load()
  }
})

function card(s: Story) {
  const article = el('article')
  const head = el('div', 'meta')
  const label = el('span', 'section', s.section)
  const symbols = { Trondheim: MapPin, Norge: Landmark, Verden: Globe2, 'Viktig for deg': Star }
  label.prepend(icon(symbols[s.section], 18))
  label.dataset.section = s.section
  const published = el('time', '', stamp(s.published))
  published.dateTime = new Date(s.published).toISOString()
  const mark = el('button', 'mark')
  mark.append(icon(Bookmark, 22))
  function state() {
    mark.setAttribute('aria-pressed', String(!!saved[s.id]))
    mark.setAttribute('aria-label', saved[s.id] ? 'Fjern fra lagrede saker' : 'Lagre saken')
    mark.title = mark.ariaLabel!
  }
  mark.onclick = () => {
    if (saved[s.id]) delete saved[s.id]
    else saved[s.id] = s
    save('saved', saved)
    state()
    if (savedOnly) render()
  }
  state()
  head.append(label, published, mark)
  const list = el('ul')
  for (const point of s.points) list.append(el('li', '', point))
  const bottom = el('div', 'bottom')
  const sources = el('div', 'sources')
  for (const l of s.links) {
    const link = el('a', 'source', l.source)
    link.dataset.feed = l.feedId
    link.href = l.url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    const pay = l.paywall ? 'Abonnement' : l.feedId === 'adressa' ? 'Kan kreve abonnement' : ''
    link.title = 'Les hos ' + l.source + (pay ? ' · ' + pay : '')
    link.setAttribute('aria-label', link.title)
    sources.append(link)
  }
  const primary = s.links[0]
  const original = el('a', 'original', 'Les original hos ' + primary.source)
  original.append(icon(ArrowRight, 17))
  original.href = primary.url
  original.target = '_blank'
  original.rel = 'noopener noreferrer'
  bottom.append(sources, original)
  article.append(head, el('h3', '', s.title), list, bottom)
  const pay = s.links.filter((l) => l.paywall || l.feedId === 'adressa')
  if (pay.length || s.ai) {
    const notes = pay.map((l) => l.source + ' · ' + (l.paywall ? 'Abonnement' : 'Kan kreve abonnement'))
    if (s.ai) notes.push('Oppsummert med KI')
    article.append(el('div', 'note', notes.join('  ·  ')))
  }
  return article
}
function render() {
  if (!data) return
  const all = savedOnly ? Object.values(saved) : data.stories
  const filtered = view === 'local' ? all.filter((s) => s.local) : all
  const items =
    view === 'today' && !savedOnly
      ? filtered.slice(0, 8)
      : [...filtered].sort((a, b) => b.published - a.published)
  $('#heading').textContent = savedOnly ? 'Lagrede saker' : headings[view]
  $('#count').textContent = items.length + (items.length === 1 ? ' sak' : ' saker')
  $('#stories').replaceChildren(...items.slice(0, limit).map(card))
  $('#more').hidden = items.length <= limit
  if (!items.length)
    $('#stories').append(
      el(
        'p',
        'empty',
        savedOnly
          ? 'Ingen lagrede saker i denne fanen. Bruk bokmerket på en sak for å lagre den.'
          : 'Ingen saker i utvalget. Sjekk kildene i innstillinger eller oppdater senere.',
      ),
    )
}
$('#more').onclick = () => {
  limit += 16
  render()
}
function status(d: Edition) {
  $('#sync span').dataset.time = d.updated ? clock(d.updated) : ''
  $('#sync span').textContent = d.updated ? 'Oppdatert ' + stamp(d.updated) : 'Oppdater nå'
  $('#ai').textContent = {
    off: 'KI er av. Overskrifter og utdrag behandles lokalt.',
    active: 'KI er aktiv. DeepSeek oppsummerer utvalgte saker.',
    pending: 'DeepSeek oppsummerer. Lokale utdrag vises imens.',
    error: 'KI ga ikke alle svar. Lokale utdrag brukes ved behov.',
  }[d.ai]
  const failed = d.feeds.filter((f) => f.error)
  $('#health').textContent = failed.length
    ? failed.map((f) => f.name + (f.fetched ? ' viser lagret kopi.' : ' er utilgjengelig.')).join(' ')
    : 'Alle kilder er tilgjengelige.'
  notice.textContent = failed.length ? 'Enkelte kilder er utilgjengelige. Se innstillinger for detaljer.' : ''
}
async function load(force = false) {
  const id = ++seq
  clearTimeout(poll)
  const off = Object.keys(options)
    .filter((k) => !options[k] && k !== 'sport')
    .join(',')
  const params = new URLSearchParams({ off, sport: options.sport ? '1' : '0', view })
  if (force) {
    sync.disabled = refresh.disabled = true
    $('#health').textContent = 'Oppdaterer kildene …'
    $('#sync span').dataset.time = '…'
    $('#sync span').textContent = 'Oppdaterer …'
  }
  try {
    const response = await fetch('/api/' + (force ? 'refresh' : 'news') + '?' + params, {
      method: force ? 'POST' : 'GET',
    })
    if (!response.ok) throw Error()
    const next: Edition = await response.json()
    if (id !== seq) return
    data = next
    status(data)
    render()
    if (response.headers.has('X-Offline')) {
      notice.textContent = 'Uten nett. Viser siste lagrede utgave.'
      $('#health').textContent = notice.textContent
    } else if (next.refreshing || next.ai === 'pending') poll = window.setTimeout(() => load(), 2200)
  } catch {
    if (id !== seq) return
    notice.textContent = 'Fikk ikke kontakt med nyhetstjenesten. Prøv å oppdatere igjen.'
    $('#health').textContent = notice.textContent
    $('#sync span').dataset.time = ''
    $('#sync span').textContent = 'Prøv igjen'
  } finally {
    if (id === seq) sync.disabled = refresh.disabled = false
  }
}
sync.onclick = refresh.onclick = () => void load(true)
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
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data === 'ready') void load()
  })
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
}
