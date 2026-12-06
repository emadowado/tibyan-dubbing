import { describe, expect, it } from 'vitest'
import { buildShareText, wrapLines } from './zubda'

const z = {
  eyebrow: 'الزبدة', title: 'درس (مثال)', points: [{ text: 'أ', start: 0 }, { text: 'ب', start: 75 }], terms: ['س', 'ص'],
  example: true, exampleLabel: 'مثال', source: 'ملخص مُعدّ من محتوى الدرس', url: 'https://x.test/lecture/1', lang: 'ar' as const,
}

describe('buildShareText', () => {
  it('numbers points with timestamps, marks examples, ends with source and link', () => {
    const t = buildShareText(z).split('\n')
    expect(t[0]).toBe('الزبدة: درس (مثال) (مثال)')
    expect(t).toContain('١. أ (٠:٠٠)')
    expect(t).toContain('٢. ب (١:١٥)')
    expect(t).toContain('س · ص')
    expect(t.slice(-2)).toEqual(['ملخص مُعدّ من محتوى الدرس', 'https://x.test/lecture/1'])
  })
  it('uses Latin digits and no example mark in English', () => {
    const t = buildShareText({ ...z, lang: 'en', example: false })
    expect(t).toContain('2. ب (1:15)')
    expect(t.split('\n')[0]).not.toContain('(مثال) (')
  })
})

describe('wrapLines', () => {
  it('breaks on measured width', () => {
    expect(wrapLines((s) => s.length, 'aa bb cc dd', 5)).toEqual(['aa bb', 'cc dd'])
  })
})
