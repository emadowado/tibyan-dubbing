import { addDays, makkahDay } from '../lib/format'

/** Shared by A-08 (dashboard) and A-09 (report): URL ⇄ filters ⇄ API query, Hijri-month bounds, change vs prior period. */
export type Period = '7d' | '30d' | 'month' | 'quarter' | 'custom'
export const PERIODS: Period[] = ['7d', '30d', 'month', 'quarter', 'custom']
export const SCOPE_KEYS = ['place', 'topic', 'sheikh', 'lang'] as const

export type Source = 'online' | 'onsite' | 'unknown' | 'example' | 'mixed' | 'platform' | 'maajem_log' | 'events'

/** Day of the Umm al-Qura month for a Makkah calendar day key. */
function hijriDay(key: string): { day: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', timeZone: 'Asia/Riyadh' }).formatToParts(new Date(`${key}T12:00:00+03:00`))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return { day: get('day'), month: get('month') }
}

/** First and last day (Makkah calendar, inclusive) of the Hijri month containing `key`; capped at today by the caller if wanted. */
export function hijriMonthBounds(key: string): { start: string; end: string } {
  const start = addDays(key, 1 - hijriDay(key).day)
  let end = start
  while (hijriDay(addDays(end, 1)).month === hijriDay(start).month) end = addDays(end, 1)
  return { start, end }
}

export type Filters = { period: Period; start: string; end: string; compare: boolean; place: string; topic: string; sheikh: string; lang: string }

export function readFilters(sp: URLSearchParams): Filters {
  const p = sp.get('period') as Period
  const date = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(sp.get(k) ?? '') ? sp.get(k)! : '')
  return {
    period: PERIODS.includes(p) ? p : '30d', start: date('start'), end: date('end'), compare: sp.get('compare') === '1',
    place: sp.get('place') ?? '', topic: sp.get('topic') ?? '', sheikh: sp.get('sheikh') ?? '', lang: sp.get('lang') ?? '',
  }
}

/** Query string for /api/admin/analytics*. null while a custom range is incomplete. «This Hijri month» is resolved here (Intl), the API gets dates. */
export function apiQuery(f: Filters, today = makkahDay(new Date())): URLSearchParams | null {
  const q = new URLSearchParams()
  if (f.period === 'month') { const b = hijriMonthBounds(today); q.set('period', 'month'); q.set('start', b.start); q.set('end', b.end < today ? b.end : today) }
  else if (f.period === 'custom') {
    if (!f.start || !f.end || f.start > f.end) return null
    q.set('period', 'custom'); q.set('start', f.start); q.set('end', f.end)
  } else q.set('period', f.period)
  if (f.compare) q.set('compare', 'true')
  for (const k of SCOPE_KEYS) if (f[k]) q.set(k, f[k])
  return q
}

/** Change vs prior period in whole percent; null when there is nothing to compare against. */
export function changePct(cur: number, prior: number | null | undefined): number | null {
  if (prior === null || prior === undefined || prior === 0) return null
  return Math.round(((cur - prior) / prior) * 100)
}
