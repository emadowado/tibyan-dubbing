import { describe, expect, it } from 'vitest'
import { fmtTs, parseTs, segmentWarnings } from './logic'

describe('admin timestamps', () => {
  it('parses and formats mm:ss, h:mm:ss, seconds and millis', () => {
    expect(parseTs('12:34')).toBe(754_000)
    expect(parseTs('1:02:03')).toBe(3_723_000)
    expect(parseTs('75')).toBe(75_000)
    expect(parseTs('0:01.5')).toBe(1_500)
    expect(parseTs('1:2:3:4')).toBeNull()
    expect(parseTs('abc')).toBeNull()
    expect(fmtTs(1_500)).toBe('0:01.500')
    expect(parseTs(fmtTs(3_723_250))).toBe(3_723_250)
  })
})

describe('caption checks (A-06)', () => {
  it('flags long Latin lines, overlaps, gaps and bad ranges', () => {
    const w = segmentWarnings([
      { start_ms: 0, end_ms: 2000, text: 'short' },
      { start_ms: 1500, end_ms: 3000, text: 'x'.repeat(43) },
      { start_ms: 6000, end_ms: 5000, text: 'ok' },
    ], true)
    expect(w).toEqual([[], ['long', 'overlap'], ['gap', 'range']])
    expect(segmentWarnings([{ start_ms: 0, end_ms: 1, text: 'ا'.repeat(100) }], false)).toEqual([[]])
  })
})
