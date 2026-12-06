import { formatDuration } from '../lib/format'

export type Seg = { start_ms: number; end_ms: number; text: string }

/** "1:02:03" / "12:34" / "75" → ms; null when invalid. */
export function parseTs(s: string): number | null {
  const v = s.trim()
  if (/^\d+(\.\d+)?$/.test(v)) return Math.round(Number(v) * 1000)
  if (!/^\d+(:\d{1,2}){1,2}(\.\d{1,3})?$/.test(v)) return null
  const [main, frac = '0'] = v.split('.')
  return main.split(':').reduce((a, p) => a * 60 + Number(p), 0) * 1000 + Number(frac.padEnd(3, '0').slice(0, 3))
}
export const fmtTs = (ms: number) => {
  const base = formatDuration(ms / 1000)
  const r = ms % 1000
  return r ? `${base}.${String(r).padStart(3, '0')}` : base
}

/** Caption checks (spec A-06): ≤ 2 lines, ≤ 42 characters per line for Latin scripts, overlaps, gaps. */
export function segmentWarnings(segs: Seg[], latin: boolean): string[][] {
  return segs.map((s, i) => {
    const w: string[] = []
    const lines = s.text.split('\n')
    if (latin && (lines.length > 2 || lines.some((l) => l.length > 42) || (lines.length === 1 && s.text.length > 84))) w.push('long')
    if (!latin && lines.length > 2) w.push('lines')
    if (i > 0 && s.start_ms < segs[i - 1].end_ms) w.push('overlap')
    if (i > 0 && s.start_ms - segs[i - 1].end_ms > 2000) w.push('gap')
    if (s.end_ms <= s.start_ms) w.push('range')
    return w
  })
}

