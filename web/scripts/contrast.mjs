// Contrast check for token pairs (spec Appendix A / contrast_table.md), WCAG 2.x formula.
// Parses src/styles/tokens.css and checks light, dark, HC light and HC dark. Exits 1 on failure.
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Collect `--name: #hex` declarations from the first block whose selector matches exactly. */
function block(selector) {
  const re = new RegExp(`(^|\\})\\s*${selector.replace(/[[\]"().*]/g, '\\$&')}\\s*\\{([^}]*)\\}`)
  const m = css.match(re)
  if (!m) throw new Error(`selector not found in tokens.css: ${selector}`)
  return Object.fromEntries([...m[2].matchAll(/--(?:color-)?([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map(([, k, hex]) => [k, hex]))
}
const light = block(':root')
const dark = { ...light, ...block('[data-theme="dark"]') }
const themes = {
  light,
  dark,
  'hc-light': { ...light, ...block('[data-contrast="high"]') },
  'hc-dark': { ...dark, ...block('[data-theme="dark"][data-contrast="high"]') },
}

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

// [fg, bg, min] — min 4.5 text, 3 non-text / large, 0 = exempt (decorative, disabled): reported only
const T = 4.5, N = 3, X = 0
const common = [
  ['text-primary', 'canvas', T], ['text-primary', 'surface', T], ['text-primary', 'surface-raised', T],
  ['text-secondary', 'canvas', T], ['text-secondary', 'surface', T],
  ['text-tertiary', 'canvas', T], ['text-tertiary', 'surface', T],
  ['link', 'canvas', T], ['link', 'surface', T], ['link', 'surface-tint', T],
  ['on-primary', 'primary', T], ['on-primary', 'primary-hover', T],
  ['on-saffron', 'saffron', T],
  ['saffron-text', 'canvas', T], ['example', 'example-tint', T],
  ['live', 'canvas', T], ['live-text', 'live-tint', T], ['on-live', 'live', T],
  ['success', 'canvas', T], ['success', 'success-tint', T],
  ['warning', 'canvas', T], ['warning', 'warning-tint', T],
  ['error', 'canvas', T], ['error', 'error-tint', T],
  ['info', 'canvas', T], ['info', 'info-tint', T],
  ['on-error', 'error', T],
  ['border-strong', 'canvas', N],
  ['focus', 'canvas', N],
  ['text-disabled', 'canvas', X],
  ...[1, 2, 3, 4, 5, 6].map((i) => [`viz-${i}`, 'canvas', N]),
  ...[1, 2, 3, 4, 5, 6].map((i) => [`on-seq-${i}`, `seq-${i}`, T]),
]
const pairs = {
  light: [...common, ['text-primary', 'surface-sunken', T], ['text-secondary', 'surface-sunken', T], ['text-tertiary', 'surface-sunken', T],
    ['border-strong', 'surface-sunken', N], ['border-subtle', 'canvas', X]],
  dark: [...common, ['text-primary', 'surface-tint', T], ['text-secondary', 'surface-raised', T], ['text-tertiary', 'surface-raised', T],
    ['link', 'surface-raised', T], ['border-strong', 'surface-raised', N], ['border-subtle', 'surface', X]],
}
pairs['hc-light'] = pairs.light
pairs['hc-dark'] = pairs.dark

let failures = 0
for (const [name, tok] of Object.entries(themes)) {
  const rows = pairs[name].map(([fg, bg, min]) => {
    if (!tok[fg] || !tok[bg]) throw new Error(`${name}: missing token --color-${!tok[fg] ? fg : bg}`)
    const r = ratio(tok[fg], tok[bg])
    const ok = r + 1e-9 >= min
    if (!ok) failures++
    return { fg, bg, hex: `${tok[fg]} / ${tok[bg]}`, ratio: r.toFixed(2), min: min || 'exempt', result: ok ? 'pass' : 'FAIL' }
  })
  const failed = rows.filter((r) => r.result === 'FAIL')
  const worst = rows.filter((r) => r.min !== 'exempt').sort((a, b) => a.ratio - b.ratio)[0]
  console.log(`\n${name}: ${rows.length - failed.length}/${rows.length} pass (lowest checked: ${worst.fg} on ${worst.bg} ${worst.ratio}:1)`)
  if (failed.length || process.argv.includes('--verbose')) console.table(failed.length ? failed : rows)
}
// sanity: the WCAG formula reproduces the spec's published value
if (ratio('#10271F', '#F7F2E8').toFixed(2) !== '14.13') throw new Error('contrast formula self-check failed')
console.log(failures ? `\n${failures} pair(s) below minimum` : '\nall token pairs meet WCAG 2.2 AA')
process.exit(failures ? 1 : 0)
