import { describe, expect, it } from 'vitest'
import { apiQuery, changePct, hijriMonthBounds, readFilters } from './analyticsLogic'

describe('analytics filters', () => {
  it('finds the Umm al-Qura month around a day', () => {
    const { start, end } = hijriMonthBounds('2026-12-05')
    expect(start <= '2026-12-05' && '2026-12-05' <= end).toBe(true)
    const days = (Date.parse(end) - Date.parse(start)) / 864e5 + 1
    expect(days === 29 || days === 30).toBe(true)
  })
  it('round-trips URL state and drops invalid values', () => {
    const f = readFilters(new URLSearchParams('period=custom&start=2026-03-01&end=2026-03-10&compare=1&place=makkah&topic=2'))
    expect(apiQuery(f)!.toString()).toBe('period=custom&start=2026-03-01&end=2026-03-10&compare=true&place=makkah&topic=2')
    expect(readFilters(new URLSearchParams('period=zzz&start=nope')).period).toBe('30d')
    expect(apiQuery(readFilters(new URLSearchParams('period=custom')))).toBeNull()
  })
  it('computes change only against a non-zero prior', () => {
    expect(changePct(112, 100)).toBe(12)
    expect(changePct(97, 100)).toBe(-3)
    expect(changePct(5, 0)).toBeNull()
    expect(changePct(5, null)).toBeNull()
  })
})
