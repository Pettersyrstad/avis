import { disk } from './cache'
import type { Story } from '../core/types'

type HistoryEntry = {
  id: string
  title: string
  tokens: string[]
  firstSeen: number
  lastPublished: number
}

const fourDays = 4 * 24 * 3600_000
const twelveHours = 12 * 3600_000

const stop = new Set(
  'etter over flere mellom dette denne uten under disse opplyser skriver melder sier ifølge skal være ikke eller blir igjen kommer andre bare også første siden siste nye gjennom'.split(
    ' ',
  ),
)

function keyTokens(text: string): string[] {
  return [
    ...new Set(
      (text.toLowerCase().match(/[\p{L}]{4,}|\d{2,}/gu) ?? []).filter((t) => !stop.has(t)),
    ),
  ]
}

function similarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0
  const setB = new Set(b)
  let hits = 0
  for (const t of a) if (setB.has(t)) hits++
  return hits / Math.min(a.length, b.length)
}

/**
 * Unngår at identiske saker fra tidligere dager gjentas uten nye oppdateringer,
 * og merker reelle oppfølginger med kort kontekst fra sist.
 */
export function applyHistory(stories: Story[], directory?: string, now = Date.now()): Story[] {
  const store = disk<HistoryEntry[]>('history', [], directory)
  const recent = store.value.filter((entry) => now - entry.firstSeen < fourDays)
  const out: Story[] = []

  for (const s of stories) {
    const tokens = keyTokens(s.title)
    const prior = recent.find((e) => e.id === s.id || similarity(e.tokens, tokens) >= 0.72)

    if (prior) {
      const ageSinceFirst = now - prior.firstSeen
      const hasNewerUpdate = s.published > prior.lastPublished + 2 * 3600_000
      // Hvis saken allerede sto i avisen for mer enn 12 timer siden og ikke har
      // noen nyere oppdatering, hopper vi over gjentakelsen.
      if (ageSinceFirst > twelveHours && !hasNewerUpdate) continue
      if (hasNewerUpdate) {
        prior.lastPublished = s.published
        out.push({
          ...s,
          contextNote: `Oppfølging: Tidligere omtalt som «${prior.title}».`,
        })
        continue
      }
      out.push(s)
      continue
    }

    recent.push({
      id: s.id,
      title: s.title,
      tokens,
      firstSeen: now,
      lastPublished: s.published,
    })
    out.push(s)
  }

  store.value = recent.slice(-250)
  try {
    store.save()
  } catch {
    /* Diskcache er ikke kritisk. */
  }
  return out
}
