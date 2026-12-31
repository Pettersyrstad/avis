import type { Article } from './types'

// For evolving incidents, an update can have almost no headline words in
// common with the first notification. Match a specific place and event type.
function signals(a: Article) {
  const lead = a.title + ' ' + a.description.slice(0, 180)
  const terms = new Set(
    lead
      .match(/\b[A-ZÆØÅ][a-zæøå]{4,}/g)
      ?.filter(
        (t) =>
          !/^(Flere|Mange|Mellom|Etter|Minst|Brann|Biler|Politiet|Nødetatene|Toget|Norge|Trondheim|Bilbrann|Ingen|Feilen|Torsdag|Onsdag|Varsler|Store)$/.test(
            t,
          ),
      ),
  )
  const carFire =
    /\b(bilbrann|brann|brant|brannskad\w*|tok fyr)\b/i.test(lead) &&
    /\bbil(brann|er|butikk|forretning|parken|ene|en)?\b/i.test(lead)
  const rail = a.title.match(/\b([A-ZÆØÅ][a-zæøå]+ban)(?:en|a)\b/)?.[1]
  const disruption = /steng[td]|stans|åpen igjen|open att|feil|forsinkel|innstilt/i.test(lead)
  return { terms, carFire, rail: disruption ? rail : undefined }
}

export function combineUpdates(groups: Article[][]) {
  const result: Article[][] = []
  const entries = groups.flat().map((a) => [a, signals(a)] as const)
  const features = new Map(entries)
  function matches(a: Article, b: Article) {
    if (Math.abs(a.published - b.published) > 6 * 3600_000) return false
    const x = features.get(a)!,
      y = features.get(b)!
    const shared = [...x.terms].filter((t) => y.terms.has(t))
    if (x.rail && x.rail === y.rail) return shared.length >= 1
    if (!x.carFire || !y.carFire) return false
    return shared.some(
      (term) =>
        new RegExp('(?:på|i|ved) ' + term + '\\b').test(a.title + ' ' + a.description) ||
        new RegExp('(?:på|i|ved) ' + term + '\\b').test(b.title + ' ' + b.description),
    )
  }
  for (const group of groups) {
    const related = result.filter((old) => old.some((a) => group.some((b) => matches(a, b))))
    if (!related.length) result.push([...group])
    else {
      related[0].push(...group)
      for (const extra of related.slice(1)) {
        related[0].push(...extra)
        result.splice(result.indexOf(extra), 1)
      }
    }
  }
  return result
}
