import { writeFileSync } from 'node:fs'
// Original woodcut-inspired view of Nidelva. Rebuild with node scripts/skyline.mjs.
let seed = 281
function rand() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
function brygge(x, y, w, h, wall, shade, roof) {
  const depth = w * 0.32
  return `<g transform="translate(${x},${y})">
 <path fill="#3d5049" d="M0 0h${w + depth}v-12H0z"/>
 <path fill="${shade}" d="M${w} -6l${depth} -3v-${h}H${w}z"/>
 <path fill="${wall}" d="M0 -5V-${h}l${w / 2} -${roof} ${w / 2} ${roof}V-5Z"/>
 <path fill="#354c47" d="M${w / 2} -${h + roof}l${depth} -2 ${w / 2 + 2} ${roof} -${depth} 3Z"/>
 <path fill="none" stroke="#394a42" stroke-width="2.1" d="M-2 -${h - 1}l${w / 2 + 2} -${roof + 2} ${w / 2 + 2} ${roof + 2}"/>
 ${repeat(11, (i) => `<path d="M${(w * (i + 1)) / 12} -${h - 2}V-6" stroke="${shade}" opacity=".28" stroke-width=".7"/>`)}
 ${repeat(3, (i) => repeat(3, (j) => `<rect x="${(w * (j + 1)) / 4 - 2}" y="${-h + 4 + (i * (h - 10)) / 3}" width="4" height="6" fill="#344c48" stroke="#fff2d4" stroke-width=".9"/>`))}
 <path d="M${w / 2 - 2} -${h + roof * 0.55}h4v6h-4z" fill="#344c48" stroke="#fcf0d4"/>
 ${repeat(3, (i) => `<path d="M${w + 5} -${h - 4 - (i * (h - 10)) / 3}v5" stroke="#42534a" stroke-width="3"/>`)}
 ${repeat(7, (i) => `<path d="M${rand() * 8} ${2 + i * 2.8}h${w * (1 - rand() * 0.65)}" stroke="${wall}" opacity=".45" stroke-width="${rand() * 2 + 0.6}"/>`)}
 </g>`
}
function pine(x, y, h, fill) {
  return `<path fill="${fill}" d="M${x} ${y}l${h * 0.12} -${h * 0.39}h-${h * 0.066}l${h * 0.12} -${h * 0.32}h-${h * 0.055}l${h * 0.09} -${h * 0.29} ${h * 0.215} ${h}Z"/>`
}
function portal(x) {
  return `<g transform="translate(${x},0)" fill="#963f2d" stroke="#873827">
 <path d="M0 141V88h4v53M25 141V88h4v53M-2 94h33v4H-2z"/>
 <path d="M-4 91q18-5 37 0l-2 2H-2z" fill="#613c30"/>
 <path d="M3 114q10-29 23 0v-6q-12-26-23 0Z"/>
 <path stroke-width="1.4" d="M4 99l9 1-9 12m22-13-9 1 9 12" fill="none"/>
 </g>`
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 186">
<defs>
 <linearGradient id="fade"><stop stop-color="white" stop-opacity="0"/><stop offset=".16" stop-color="white"/><stop offset=".88" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
 <mask id="edge"><path fill="url(#fade)" d="M0 0h820v186H0z"/></mask>
 <linearGradient id="water" x2="0" y2="1"><stop stop-color="#a8c4bb"/><stop offset="1" stop-color="#cadbd0" stop-opacity="0"/></linearGradient>
</defs>
<g mask="url(#edge)">
<circle cx="333" cy="83" r="48" fill="#e9b575"/>
<path fill="#d7dfd0" d="M0 138L105 102 133 104 206 76 247 84 268 80 342 107 447 62 487 68 500 63 575 83 625 60 699 69 820 52V148H0Z"/>
<path fill="#b5c9bd" d="M0 121L101 114 164 89 186 96 205 92 314 122 365 100 398 94 435 74 475 84 557 101 608 87 657 95 716 83 820 66V149H0Z"/>
<path fill="#8eaea1" d="M0 135L100 121 144 106 210 115 250 105 328 130 398 108 487 94 542 107 646 95 820 78V146H0Z"/>
${repeat(135, () => {
  let x = rand() * 820
  return pine(x, 137, 8 + rand() * 22, '#739689')
})}
<path fill="#628678" d="M0 146Q112 107 280 133T520 123 820 104V148H0Z"/>
<path fill="url(#water)" d="M0 143h820v43H0z"/>
${repeat(115, () => `<path d="M${rand() * 788} ${144 + rand() * 40}h${rand() * 38 + 2}" stroke="${rand() > 0.47 ? '#fffdf4' : '#7e9e92'}" opacity=".55" stroke-width="${rand() + 0.4}"/>`)}
${repeat(14, () => `<path d="M${303 + rand() * 26} ${146 + rand() * 34}h${16 + rand() * 40}" stroke="#edc787" opacity=".75" stroke-width="2"/>`)}
<g fill="#466b61">
<path d="M139 136v-25l11-12 6 6V80l5-13 5 13v23l24-19 5 6V71h2l6-18 6 18h2v21l20 13V83l5-15 5 15v24l12 8v22Z"/>
<path fill="#31584f" d="M187 91l12-28 4-47 4 47 12 28-6-4v40h-19V87Z"/>
<path d="M203 12v17m-3-12h6" stroke="#31584f"/>
<path fill="#7a9381" d="M166 134v-24l23-14v37m27-34 15 12v22h-15z"/>
${repeat(12, (i) => `<path d="M${158 + i * 7.4} 122v-9l1.5-4 1.5 4v9" fill="#c7c3a1"/>`)}
</g>
${repeat(37, () => pine(rand() * 193 + 39, 143, 15 + rand() * 35, '#3f685a'))}
${repeat(20, () => pine(rand() * 95 + 392, 141, 12 + rand() * 28, '#426656'))}
<path d="M18 144h212q37-4 80-4h161" stroke="#344f47" fill="none" stroke-width="6"/>
<path d="M189 132h276m-276 4h276" stroke="#8b4936" stroke-width="1.5"/>
${repeat(48, (i) => `<path d="M${192 + i * 5.8} 132v8" stroke="#8b4936"/>`)}
${portal(253)}${portal(378)}
<path fill="none" stroke="#945542" stroke-width="2" d="M196 132l57-34m29 0q44 67 96 0m29 0 59 34"/>
<path d="M243 141h39l-8 10h-24zm131 0h38l-7 10h-24z" fill="#42594e"/>
${brygge(442, 144, 34, 35, '#c68643', '#905835', 14)}
${brygge(478, 146, 38, 40, '#af563e', '#803928', 17)}
${brygge(517, 149, 40, 43, '#e5cb98', '#a48a5c', 18)}
${brygge(556, 152, 43, 50, '#bf623f', '#87422d', 21)}
${brygge(602, 154, 48, 53, '#d59c4c', '#996537', 21)}
${brygge(654, 157, 49, 55, '#a64a35', '#834132', 23)}
${brygge(708, 159, 54, 60, '#e4d2aa', '#9a865e', 25)}
${repeat(32, () => pine(746 + rand() * 84, 159, 20 + rand() * 55, '#3d6259'))}
<path fill="none" stroke="#4c6458" stroke-width="1.8" stroke-linecap="round" d="M234 49q5-2 10 4 2-5 8-6m-1-13q6 0 10 5 3-6 9-7m112 16q4 0 8 4 1-5 7-6"/>
</g></svg>`
writeFileSync('public/trondheim.svg', svg)
