import { describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildEdition, writeEditionFile } from '../src/server/buildEdition'
import { feeds } from '../src/server/feeds'
import type { Article, Edition, Feed } from '../src/core/types'

const now = Date.UTC(2026, 11, 31, 12, 0, 0)
const temp = () => mkdtempSync(join(tmpdir(), 'rolig-edition-'))

const makeArticle = (feed: Feed, overrides: Partial<Article> = {}): Article => ({
  title: 'Regjeringen foreslår nye regler for skolene',
  description: 'Regjeringen legger frem et forslag om nye regler for skolene i Norge.',
  url: 'https://' + feed.id + '.no/sak',
  published: now - 60_000,
  source: feed.name,
  feedId: feed.id,
  local: feed.local,
  category: 'Norge',
  paywall: true,
  ...overrides,
})

describe('writeEditionFile', () => {
  it('skriver til dist/edition.json når dist finnes', () => {
    const root = temp()
    mkdirSync(join(root, 'dist'))
    const edition: Edition = { stories: [], feeds: [], updated: now, ai: 'off', refreshing: false }
    const target = writeEditionFile(edition, root)
    expect(target).toBe(join(root, 'dist', 'edition.json'))
    expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual(edition)
    expect(existsSync(join(root, 'public', 'edition.json'))).toBe(false)
  })

  it('skriver til public/edition.json når dist ikke finnes ennå', () => {
    const root = temp()
    const edition: Edition = { stories: [], feeds: [], updated: now, ai: 'off', refreshing: false }
    const target = writeEditionFile(edition, root)
    expect(target).toBe(join(root, 'public', 'edition.json'))
    expect(existsSync(target)).toBe(true)
    expect(existsSync(join(root, 'dist', 'edition.json'))).toBe(false)
  })
})

describe('buildEdition', () => {
  it('bygger en komplett dist/edition.json med saker, bilde og kildestatus', async () => {
    const root = temp()
    mkdirSync(join(root, 'dist'))
    const nrk = feeds.find((feed) => feed.id === 'nrk')!
    const vg = feeds.find((feed) => feed.id === 'vg')!
    const logs: string[] = []
    const loadFeed = async (feed: Feed) => {
      if (feed.id === 'vg') throw new Error('HTTP 503')
      if (feed.id === 'norge') {
        return [
          makeArticle(feed, {
            image: 'https://cdn.nrk.no/bilde.jpg?width=1200',
            imageCaption: 'Et bilde fra saken.',
          }),
        ]
      }
      if (feed.id === 'nrk') return []
      return []
    }
    const edition = await buildEdition({
      loadFeed,
      now: () => now,
      root,
      directory: join(root, '.cache'),
      ai: false,
      log: (message) => logs.push(message),
    })

    expect(edition.stories).toHaveLength(1)
    const [story] = edition.stories
    expect(story.title).toBe('Regjeringen foreslår nye regler for skolene')
    expect(story.lead).toContain('Regjeringen legger frem et forslag')
    expect(story.paragraphs.length).toBeGreaterThanOrEqual(1)
    expect(story.image).toBe('https://cdn.nrk.no/bilde.jpg?width=1200')
    expect(story.imageCaption).toBe('Et bilde fra saken.')
    expect(story.section).toBe('Norge')
    expect(story.ai).toBe(false)
    expect(story.links).toEqual([
      { source: 'NRK', url: 'https://norge.no/sak', paywall: true, feedId: 'norge' },
    ])
    expect(edition.ai).toBe('off')
    expect(edition.refreshing).toBe(false)
    expect(edition.updated).toBe(now)
    expect(edition.feeds).toHaveLength(feeds.length)
    expect(edition.feeds.find((f) => f.id === 'norge')).toMatchObject({ name: 'NRK', count: 1, fetched: now })
    expect(edition.feeds.find((f) => f.id === 'vg')).toMatchObject({
      name: vg.name,
      count: 0,
      fetched: 0,
      error: 'HTTP 503',
    })
    expect(logs.some((line) => line.includes('VG') && line.includes('HTTP 503'))).toBe(true)

    const file = join(root, 'dist', 'edition.json')
    expect(existsSync(file)).toBe(true)
    const written = JSON.parse(readFileSync(file, 'utf8')) as Edition
    expect(written).toEqual(edition)
    expect(written.stories[0].image).toBe('https://cdn.nrk.no/bilde.jpg?width=1200')
    expect(nrk.id).toBe('nrk')
  })

  it('tåler at alle kilder feiler og skriver likevel en utgave', async () => {
    const root = temp()
    mkdirSync(join(root, 'dist'))
    const logs: string[] = []
    const edition = await buildEdition({
      loadFeed: async () => {
        throw new Error('nede')
      },
      now: () => now,
      root,
      directory: join(root, '.cache'),
      ai: false,
      log: (message) => logs.push(message),
    })
    expect(edition.stories).toEqual([])
    expect(edition.feeds).toHaveLength(feeds.length)
    expect(edition.feeds.every((f) => f.error === 'nede')).toBe(true)
    expect(edition.updated).toBe(now)
    expect(logs).toHaveLength(feeds.length)
    expect(existsSync(join(root, 'dist', 'edition.json'))).toBe(true)
  })
})
