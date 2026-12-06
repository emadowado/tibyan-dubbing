import { describe, expect, it } from 'vitest'
import { makkahPrayers } from './prayer'

describe('makkahPrayers', () => {
  it('orders the five prayers and puts each in its hour on 1 Jan and 1 Jul', () => {
    // Makkah: Fajr ~5 (Jan) / ~4 (Jul), Dhuhr 12, Asr 15, Maghrib ~17 (Jan) / ~19 (Jul), Isha Maghrib+1.5h
    const jan = makkahPrayers(new Date(Date.UTC(2025, 0, 1)))
    const jul = makkahPrayers(new Date(Date.UTC(2025, 6, 1)))
    for (const p of [jan, jul]) {
      expect(p.fajr < p.dhuhr && p.dhuhr < p.asr && p.asr < p.maghrib && p.maghrib < p.isha).toBe(true)
      expect(Math.floor(p.dhuhr)).toBe(12)
      expect(Math.floor(p.asr)).toBe(15)
      expect(p.isha - p.maghrib).toBeCloseTo(1.5)
    }
    expect(Math.floor(jan.fajr)).toBe(5); expect(Math.floor(jul.fajr)).toBe(4)
    expect(Math.floor(jan.maghrib)).toBe(17); expect(Math.floor(jul.maghrib)).toBe(19)
  })
})
