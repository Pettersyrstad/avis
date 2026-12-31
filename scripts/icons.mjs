import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'
for (const width of [180, 192, 512]) {
  const svg = readFileSync('public/icon.svg')
  writeFileSync(
    'public/icon-' + width + '.png',
    new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng(),
  )
}
