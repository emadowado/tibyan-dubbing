import { MARK, WORD_AR, WORD_EN } from '../components/brand/paths'
import { formatDuration, localDigits, type UiLang } from './format'

export type ZubdaShare = {
  eyebrow: string
  title: string
  points: { text: string; start: number }[]
  terms?: string[]
  example?: boolean
  exampleLabel: string
  source: string
  /** lecture link, no personal data */
  url: string
  lang: UiLang
}

/** Plain text of «الزبدة» for copy / Web Share: title, numbered points with timestamps, terms, source line, link. */
export function buildShareText(z: ZubdaShare): string {
  const head = `${z.eyebrow}: ${z.title}${z.example ? ` (${z.exampleLabel})` : ''}`
  const pts = z.points.map((p, i) => `${localDigits(i + 1, z.lang)}. ${p.text} (${localDigits(formatDuration(p.start), z.lang)})`)
  return [head, '', ...pts, ...(z.terms?.length ? ['', z.terms.join(' · ')] : []), '', z.source, z.url].join('\n')
}

/** Greedy word wrap by measured width. */
export function wrapLines(measure: (s: string) => number, text: string, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w
    if (line && measure(next) > max) { out.push(line); line = w } else line = next
  }
  if (line) out.push(line)
  return out
}

export type ZubdaImage = Pick<ZubdaShare, 'eyebrow' | 'title' | 'example' | 'exampleLabel' | 'lang'> & { points: string[]; sheikh?: string; footer: string }

/** V-04 share image card, 1080×1350, drawn client-side on a canvas with the live theme tokens (no external service). */
export async function renderZubdaImage(z: ZubdaImage): Promise<Blob> {
  const cs = getComputedStyle(document.documentElement)
  const v = (n: string) => cs.getPropertyValue(n).trim()
  const display = v('--font-display') || 'sans-serif'
  const body = v('--font-ui-ar') || 'sans-serif'
  await Promise.all(['700 40px', '500 34px'].map((f, i) => document.fonts.load(`${f} ${i ? body : display}`, 'تبيان الزبدة')))
  const W = 1080, H = 1350, pad = 80
  const rtl = z.lang === 'ar' || z.lang === 'ur'
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = v('--color-canvas'); g.fillRect(0, 0, W, H)
  g.direction = rtl ? 'rtl' : 'ltr'
  g.textAlign = 'start'
  g.textBaseline = 'alphabetic'
  const sx = rtl ? W - pad : pad // the start edge
  const dir = rtl ? -1 : 1
  const wrap = (s: string, max: number) => wrapLines((t) => g.measureText(t).width, s, max)

  // lockup: brand mark + wordmark at the start edge, in the logo colour
  const logo = (shape: { w: number; h: number; d: string }, x: number, y: number, h: number) => {
    g.save(); g.translate(x, y); g.scale(h / shape.h, h / shape.h)
    g.fillStyle = v('--color-logo-arch'); g.fill(new Path2D(shape.d), 'evenodd'); g.restore()
  }
  const mw = (MARK.w * 72) / MARK.h
  logo(MARK, rtl ? sx - mw : sx, pad - 6, 72)
  const word = rtl ? WORD_AR : WORD_EN
  const wh = rtl ? 68 : 44
  const ww = (word.w * wh) / word.h
  logo(word, rtl ? sx - mw - 24 - ww : sx + mw + 24, pad - 6 + (72 - wh) / 2, wh)

  let y = 260
  g.fillStyle = v('--color-saffron'); g.fillRect(rtl ? sx - 64 : sx, y - 40, 64, 4)
  g.fillStyle = v('--color-saffron-text'); g.font = `700 36px ${display}`
  g.fillText(z.eyebrow, sx, y + 8)
  if (z.example) {
    const ew = g.measureText(z.eyebrow).width
    g.font = `600 28px ${body}`
    const bw = g.measureText(z.exampleLabel).width + 36
    const bx = rtl ? sx - ew - 24 - bw : sx + ew + 24
    g.fillStyle = v('--color-surface-saffron-tint'); g.beginPath(); g.roundRect(bx, y - 28, bw, 46, 23); g.fill()
    g.setLineDash([6, 5]); g.strokeStyle = v('--color-example') || v('--color-saffron-text'); g.lineWidth = 2; g.stroke(); g.setLineDash([])
    g.fillStyle = v('--color-example') || v('--color-saffron-text')
    g.fillText(z.exampleLabel, rtl ? bx + bw - 18 : bx + 18, y + 6)
  }
  y += 80
  g.fillStyle = v('--color-text-primary'); g.font = `700 52px ${display}`
  for (const ln of wrap(z.title, W - pad * 2).slice(0, 2)) { g.fillText(ln, sx, y); y += 72 }
  y += 30

  const footerTop = H - 190
  g.font = `500 36px ${body}`
  for (const [i, p] of z.points.slice(0, 5).entries()) {
    const lines = wrap(p, W - pad * 2 - 80)
    const h = Math.min(lines.length, 3) * 52
    if (y + h > footerTop) break
    g.fillStyle = v('--color-surface-saffron-tint'); g.beginPath(); g.arc(rtl ? sx - 28 : sx + 28, y + 2, 28, 0, Math.PI * 2); g.fill()
    g.fillStyle = v('--color-saffron-text'); g.font = `700 30px ${body}`; g.textAlign = 'center'
    g.fillText(localDigits(i + 1, z.lang), rtl ? sx - 28 : sx + 28, y + 13); g.textAlign = 'start'
    g.fillStyle = v('--color-text-primary'); g.font = `500 36px ${body}`
    lines.slice(0, 3).forEach((ln, k) => g.fillText(k === 2 && lines.length > 3 ? `${ln}…` : ln, sx + dir * 80, y + 10 + k * 52))
    y += h + 36
  }

  g.fillStyle = v('--color-border-strong') || v('--color-text-tertiary'); g.fillRect(pad, footerTop, W - pad * 2, 2)
  g.fillStyle = v('--color-text-primary'); g.font = `600 32px ${body}`
  g.fillText(wrap(z.title, W - pad * 2)[0], sx, footerTop + 56)
  g.fillStyle = v('--color-text-secondary'); g.font = `500 28px ${body}`
  if (z.sheikh) g.fillText(z.sheikh, sx, footerTop + 100)
  g.direction = 'ltr'; g.textAlign = rtl ? 'right' : 'left'
  g.fillText(z.footer, rtl ? W - pad : pad, footerTop + 144)

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'))
}
