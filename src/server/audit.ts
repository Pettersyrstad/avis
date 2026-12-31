import { download, feeds } from './feeds'
const format = (d: number) => new Date(d).toLocaleString('nb-NO', { timeZone: 'Europe/Oslo' })
console.log('Kontrollert', format(Date.now()))
for (const feed of feeds) {
  try {
    const items = await download(feed)
    const latest = items[0]
    console.log(feed.url, items.length, format(latest.published), latest.title, latest.url)
  } catch (error) {
    console.error(feed.name, error)
    process.exitCode = 1
  }
}
