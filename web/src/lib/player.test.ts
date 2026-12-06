import { describe, expect, it } from 'vitest'
import { addDays, formatDuration, makkahDay, makkahStart, parseTimeParam } from './format'
import { keyAction, stepSpeed } from '../player/keys'
import { activeIndex } from '../player/sync'

describe('parseTimeParam', () => {
  it('reads seconds, clock and h/m/s forms', () => {
    expect(parseTimeParam('42')).toBe(42)
    expect(parseTimeParam('42.9')).toBe(42)
    expect(parseTimeParam('1:02')).toBe(62)
    expect(parseTimeParam('1:02:03')).toBe(3723)
    expect(parseTimeParam('1m2s')).toBe(62)
    expect(parseTimeParam('1h')).toBe(3600)
  })
  it('rejects junk', () => {
    for (const s of [null, '', 'abc', '-5', '1:2:3:4', 'm', '1x']) expect(parseTimeParam(s)).toBeNull()
  })
})

describe('formatDuration', () => {
  it('uses Western digits, hours only when needed', () => {
    expect(formatDuration(754)).toBe('12:34')
    expect(formatDuration(3723)).toBe('1:02:03')
    expect(formatDuration(-3)).toBe('0:00')
  })
})

describe('keyAction', () => {
  it('maps physical keys the same in any layout/direction', () => {
    expect(keyAction({ code: 'ArrowLeft', shiftKey: false })).toBe('back5')
    expect(keyAction({ code: 'ArrowRight', shiftKey: false })).toBe('fwd5')
    expect(keyAction({ code: 'KeyJ', shiftKey: false })).toBe('back10')
    expect(keyAction({ code: 'Period', shiftKey: true })).toBe('faster')
    expect(keyAction({ code: 'Comma', shiftKey: true })).toBe('slower')
    expect(keyAction({ code: 'KeyK', shiftKey: false, ctrlKey: true })).toBeNull()
  })
  it('steps speed within the list', () => {
    expect(stepSpeed(1, 1)).toBe(1.25)
    expect(stepSpeed(2, 1)).toBe(2)
    expect(stepSpeed(0.75, -1)).toBe(0.75)
  })
})

describe('activeIndex', () => {
  const segs = [{ start_ms: 0 }, { start_ms: 6000 }, { start_ms: 12000 }]
  it('finds the last line that has started', () => {
    expect(activeIndex(segs, 0)).toBe(0)
    expect(activeIndex(segs, 6.5)).toBe(1)
    expect(activeIndex(segs, 99)).toBe(2)
    expect(activeIndex([], 3)).toBe(-1)
  })
})

describe('Makkah day helpers (timetable)', () => {
  it('uses the Makkah calendar day, not UTC', () => {
    expect(makkahDay(new Date('2026-01-01T22:30:00Z'))).toBe('2026-01-02') // 01:30 Makkah
    expect(addDays('2026-01-30', 3)).toBe('2026-02-02')
    expect(makkahStart('2026-01-02').toISOString()).toBe('2026-01-01T21:00:00.000Z')
  })
})
