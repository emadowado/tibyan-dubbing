// One-off generator for brand assets from the traced shapes in scripts/brand-src (brand guide «دليل الهوية البصرية»).
// Run: node scripts/make-brand.mjs. Outputs are committed; sharp is a devDependency used only here.
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const OUT = new URL('../public/', import.meta.url)
const read = (n) => {
  const s = readFileSync(new URL(`brand-src/${n}.svg`, import.meta.url), 'utf8')
  const [, w, h] = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number)
  return { w, h, d: s.match(/ d="([^"]+)"/)[1] }
}
const MARK = read('mark'), AR = read('word_ar'), EN = read('word_en')
const TURQUOISE = '#228578', CREAM = '#F3EFDE', WHITE = '#FFFFFF'

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>\n`
const place = (s, x, y, h, fill) => `<path transform="translate(${x} ${y}) scale(${h / s.h})" fill="${fill}" fill-rule="evenodd" d="${s.d}"/>`
const write = (path, data) => writeFileSync(new URL(path, OUT), data)

// Horizontal lockup in SVG coordinates (RTL reading: wordmark left, mark right), height 100
const lockup = (fill) => {
  const mh = 100, mw = (MARK.w * mh) / MARK.h, wh = 95, ww = (AR.w * wh) / AR.h, gap = 30
  return svg(ww + gap + mw, mh, place(AR, 0, (mh - wh) / 2, wh, fill) + place(MARK, ww + gap, 0, mh, fill))
}
write('brand/logo.svg', lockup(TURQUOISE))
write('brand/logo-dark.svg', lockup(CREAM))
write('brand/symbol.svg', svg(MARK.w, MARK.h, place(MARK, 0, 0, MARK.h, TURQUOISE)))
write('brand/symbol-reversed.svg', svg(MARK.w, MARK.h, place(MARK, 0, 0, MARK.h, CREAM)))
for (const old of ['logo-transparent.svg', 'logo-dark-transparent.svg', 'symbol-mono.svg', 'symbol-mono-reversed.svg', 'logo_dark.svg'])
  rmSync(new URL(`brand/${old}`, OUT), { force: true })

// Favicon: the mark on a Royal Turquoise tile (brand guide colour versions: white mark on turquoise)
const tile = (size, maskable) => {
  const h = size * (maskable ? 0.5 : 0.62) // maskable keeps the mark inside the 80% safe circle
  const w = (MARK.w * h) / MARK.h
  const r = maskable ? 0 : size * 0.22
  return svg(size, size, `<rect width="${size}" height="${size}" rx="${r}" fill="${TURQUOISE}"/>` + place(MARK, (size - w) / 2, (size - h) / 2, h, WHITE))
}
write('favicon.svg', tile(64, false))
for (const [name, size, maskable] of [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true]])
  await sharp(Buffer.from(tile(size, maskable))).png().toFile(fileURLToPath(new URL(`brand/${name}`, OUT)))

// Brand pattern tile (guide «الأنماط»): the mark repeated in Mint Pattern #CFDFDC, alternate rows offset half a step
const pmw = 48, pmh = (MARK.h * pmw) / MARK.w, step = 96, row = pmh + 24
const pm = (x, y) => place(MARK, x, y, pmh, '#CFDFDC')
write('brand/pattern.svg', svg(step, 2 * row, pm(24, 12) + pm(72, row + 12) + pm(-24, row + 12)))
console.log('brand assets written')
