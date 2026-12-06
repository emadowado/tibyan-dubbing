// Fails if retired palette / glass / navy radial gradients or sub-13px text appear in web/src or web/index.html
// (prompt §4.4 "Retired", §4.3 "no visible text below 13px"). Run: npm run check:retired
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(css|scss|tsx?|jsx?|html|svg|json)$/i.test(name)) files.push(p)
  }
}
walk(join(root, 'src'))
files.push(join(root, 'index.html'))

// second group: the pre-brand-guide «قوس النور» colours (saffron beam, arch green, ivory, near-black green)
const RETIRED = /#080914|#c09849|#006633|#005b8a|backdrop-filter|#E9A83A|#0F5A45|#F7F2E8|#071310|#0B3D30/gi

/** navy-ish = blue channel dominant and dark */
const isNavy = (hex) => {
  const h = hex.length === 4 ? hex.slice(1).split('').map((c) => c + c).join('') : hex.slice(1, 7)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
  return b > r && b > g && (r + g + b) / 3 < 90
}

const problems = []
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  const rel = relative(root, file)
  const line = (i) => text.slice(0, i).split('\n').length
  for (const m of text.matchAll(RETIRED)) problems.push(`${rel}:${line(m.index)} retired "${m[0]}"`)
  for (const m of text.matchAll(/radial-gradient\(([^;]*)/gi)) {
    const hexes = m[1].match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) ?? []
    if (/navy/i.test(m[1]) || hexes.some(isNavy)) problems.push(`${rel}:${line(m.index)} radial navy gradient`)
  }
  // text smaller than 13px: font-size declarations and Tailwind arbitrary text-[..] sizes
  for (const m of text.matchAll(/(?:font-size:\s*|fontSize:\s*['"]?|text-\[)(\d*\.?\d+)(px|rem)/gi)) {
    const px = m[2].toLowerCase() === 'rem' ? parseFloat(m[1]) * 16 : parseFloat(m[1])
    if (px < 13) problems.push(`${rel}:${line(m.index)} text below 13px (${m[1]}${m[2]})`)
  }
}

if (problems.length) {
  console.error(problems.join('\n') + `\n\n${problems.length} retired-style violation(s)`)
  process.exit(1)
}
console.log(`check:retired ok (${files.length} files scanned)`)
