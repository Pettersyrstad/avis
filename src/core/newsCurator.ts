import type { Article } from './types'

const entertainment =
  /kjendis|reality|influens[ea]r|influencer|skandaleparet|kjendisbrudd|kjærlighetsliv|kardashian|paradise hotel|\bfarmen\b|skal vi danse|love island|maskorama|ungkaren|kongefamilien|se og hør|hollywood|rød løper/i
const sport =
  /\b(sport\w*|fotball(?!tur)\w*|håndball\w*|ski-vm|hoppuka|skiskyting|langrenn|ishockey|ishockeyligaen|sjakk|idrettsarrangementer|friidrett|motorsport|tennis|eliteserien|toppserien|premier league|champions league|rosenborg|haaland|carlsen|klæbo|vm-finalen|gullmedalje|verdenscup\w*|seriegull|mesterskap|scoret|hat trick|hat-trick|målscorer|cupfinale)\b|(?:vant|slo|tapte|seier|uavgjort).*\d\s*[-–]\s*\d/i
const commerce =
  /annonsør|annonse|reklame|kommersielt innhold|sponset|partnerstudio|betalt innhold|rabattkode|pristest|forbrukertest|best i test|\btest av |vi har testet|produkttest|testvinner|kjøpsguide|black friday|salg nå|shopping|ukens tilbud/i
const opinion =
  /\b(kronikk|debatt|leserbrev|meninger|kommentar|kommentarer|lederartikkel|synspunkt|ytring)\b/i
const bait =
  /derfor (må|bør|skal|kan) du|sjokk[- ]?(beskjed|nyhet|avsløring|tap)|raser mot|du (vil|kommer) (aldri|ikke til å) tro|må du vite|dette (er grunnen|skjedde i natt|trikset)|(?:slår|slo) (?:\S+ )?alarm|se (bildene|videoen)|sperret opp øynene|nå skjer det|så (kom|skjedde) (dette|avslaget)|tar av på nett|svarer han om følelsene|det så jeg ikke komme|siste sjanse|kan skremmes til døde|^[(–—-]|^slik (ble|fikk|gikk) (han|hun)|\d+ ting du|sjokkerer|full krise|aldri vært verre|^stor kjede åpner her|^her er hyllene|nå gir han bort oppskriften|^alltid hjemme$|^det ligger perler|^nå åpner de her|^slik gikk det med|må du sikre deg|så forsvant (hun|han)|på direkten|^nå ser det ut til|^hva vet du|^draumeferien|^disse julegavene|^skulle kjøre opp|^her kommer rednings|^ekspertene om .+:|^varsler ekstraordinære tiltak:|^forbudet tok knekken|superenkel dessert|^hit vil nordmenn|^dette er folkets|^følg tankflyene|^neste gang du|^avbryter .+:|^vil aldri flytte hjem|^hadde nachspiel/i

export function isNoise(a: Article, showSports = false) {
  const labels = a.title + ' ' + a.category + ' ' + a.url.split('?')[0].replaceAll('-', ' ')
  return (
    entertainment.test(labels) ||
    commerce.test(labels) ||
    opinion.test(a.category + ' ' + a.url + ' ' + a.title.split(':')[0]) ||
    bait.test(a.title) ||
    (!showSports && sport.test(labels))
  )
}

const ignore = new Set(
  'etter over flere mellom dette denne uten under disse opplyser skriver melder sier ifølge natt torsdag fredag lørdag søndag mandag tirsdag onsdag rundt mot fire norsk norge politiet skal være ikke eller blir ble igjen kommer andre blir bare også første siden siste flere mange meldt fikk noen nye gjennom dag nå mens person personer minst kveld morgen mange kunne vært samme trøndelag nyheter innenriks'.split(
    ' ',
  ),
)
function tokens(s: string) {
  return new Set(
    s
      .toLowerCase()
      .replace(/bilforretning|bilbutikk/g, 'bilbutikk')
      .replace(/brant|bilbrann|brannen/g, 'brann')
      .replace(/våpen(?:kvila|hvilen|hvile|kvile)/g, 'våpenhvile')
      .replace(/banen\b|bana\b/g, 'bane')
      .replace(/pågrepet|arrestert/g, 'pågripelse')
      .replace(/gazastripen|gazastripa/g, 'gaza')
      .replace(/israelske?/g, 'israel')
      .replace(/iranske?/g, 'iran')
      .replace(/cubanske?/g, 'cuba')
      .replace(/ukrainske?/g, 'ukraina')
      .replace(/russiske?/g, 'russland')
      .replace(/fotgjengere?/g, 'fotgjenger')
      .replace(/omkomne|omkommet|omkom\b/g, 'omkom')
      .replace(/droner|dronene/g, 'drone')
      .replace(/formannskap(?:et)?|lederskap(?:et)?|ledelsen|leder\b/g, 'ledelse')
      .replace(/norske?/g, 'norge')
      .match(/[\p{L}]{4,}|\d{2,}/gu)
      ?.filter((t) => !ignore.has(t)),
  )
}
function feature(a: Article) {
  const title = tokens(a.title)
  const lead = tokens(a.title + ' ' + a.description.slice(0, 190))
  const places = new Set(
    [...a.title.matchAll(/(?:^|\s)(?:i|ved|på|utenfor|frå|fra)\s+([A-ZÆØÅ][a-zæøå-]{2,})/gu)].map((m) =>
      m[1].toLowerCase(),
    ),
  )
  return { a, title, lead, places }
}
type Features = ReturnType<typeof feature>
function overlap(a: Set<string>, b: Set<string>) {
  let hits = 0
  for (const token of a) if (b.has(token)) hits++
  return hits
}
function same(x: Features, y: Features) {
  const distance = Math.abs(x.a.published - y.a.published)
  if (distance > 36 * 3600_000) return false
  if (x.a.title.toLowerCase() === y.a.title.toLowerCase()) return true
  if (x.places.size && y.places.size && !overlap(x.places, y.lead) && !overlap(y.places, x.lead)) return false
  const common = overlap(x.title, y.title)
  const count = overlap(x.lead, y.lead)
  const ratio = (2 * common) / (x.title.size + y.title.size)
  const coverage = count / Math.max(1, Math.min(x.lead.size, y.lead.size))
  if (common >= 3 && ratio >= 0.65) return true
  if (distance > 24 * 3600_000) return false
  return (
    (common >= 2 && (ratio >= 0.72 || (count >= 4 && coverage >= 0.34))) ||
    (count >= 5 && coverage >= 0.5 && common >= 1) ||
    (count >= 7 && coverage >= 0.65)
  )
}

export function clusterArticles(articles: Article[]) {
  const seen = new Set<string>()
  const groups: Features[][] = []
  for (const article of [...articles].sort((a, b) => b.published - a.published)) {
    if (seen.has(article.url)) continue
    seen.add(article.url)
    const candidate = feature(article)
    const match = groups.find((group) => group.some((row) => same(row, candidate)))
    if (match) match.push(candidate)
    else groups.push([candidate])
  }
  return groups.map((group) => group.map((row) => row.a))
}
