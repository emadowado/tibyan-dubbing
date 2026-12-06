/** Media durations/timestamps are always Western digits (spec §8.4): 754 → "12:34", 3723 → "1:02:03". */
export function formatDuration(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

const withCal = (loc: string, ca: string) => (loc.includes('-u-') ? `${loc}-ca-${ca}` : `${loc}-u-ca-${ca}`)

/** Hijri (Umm al-Qura) date, Arabic-Indic digits in Arabic (spec §8.4/8.6). C-34 (M2b) extends this. */
export function formatHijri(date: Date, locale = 'ar-SA', opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) {
  return new Intl.DateTimeFormat(withCal(locale, 'islamic-umalqura'), opts).format(date)
}

/** «١٢ دقيقة» with Arabic plural forms; M3 replaces this with i18next ICU plurals. */
export function arabicMinutes(n: number) {
  const num = new Intl.NumberFormat('ar-SA').format(n)
  switch (new Intl.PluralRules('ar').select(n)) {
    case 'one': return 'دقيقة واحدة'
    case 'two': return 'دقيقتين'
    case 'few': return `${num} دقائق`
    default: return `${num} دقيقة`
  }
}

/** The six UI languages (prompt §6.7). Arabic and Urdu are RTL. */
export type UiLang = 'ar' | 'en' | 'ur' | 'id' | 'tr' | 'fr'
/** Intl locale per UI language; numerals per spec §8.4 (Arabic-Indic for ar, extended for ur, Western otherwise). */
export const LOCALE: Record<UiLang, string> = { ar: 'ar-SA-u-nu-arab', ur: 'ur-PK-u-nu-arabext', en: 'en', id: 'id', tr: 'tr', fr: 'fr' }

/** Counts, KPIs, ranks in the UI numeral system: 12 → «١٢» (ar). */
export const formatNumber = (n: number, lang: UiLang = 'ar') => new Intl.NumberFormat(LOCALE[lang]).format(n)

const DIGITS: Partial<Record<UiLang, string>> = { ar: '٠١٢٣٤٥٦٧٨٩', ur: '۰۱۲۳۴۵۶۷۸۹' }
/** Swap 0–9 for the UI digits (citation timestamps in prose «١٢:٣٤», spec §8.4). */
export const localDigits = (s: string | number, lang: UiLang = 'ar') => {
  const d = DIGITS[lang]
  return d ? String(s).replace(/[0-9]/g, (c) => d[+c]) : String(s)
}

const MAKKAH = 'Asia/Riyadh'

/** C-34: Hijri (Umm al-Qura) primary + Gregorian secondary + time, all in Makkah time. */
export function formatDateParts(date: Date, lang: UiLang = 'ar', withWeekday = true) {
  const loc = LOCALE[lang]
  const day: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric', timeZone: MAKKAH }
  const hijri = new Intl.DateTimeFormat(withCal(loc, 'islamic-umalqura'), { ...day, ...(withWeekday && { weekday: 'long' }) }).format(date)
  const greg = new Intl.DateTimeFormat(withCal(loc, 'gregory'), day).format(date)
  const time = new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', timeZone: MAKKAH }).format(date)
  return { hijri, gregorian: lang === 'ar' ? `${greg} م` : greg, time }
}

/** True when the visitor is not on Makkah time (show «بتوقيت مكة»). */
export const outsideMakkah = () => Intl.DateTimeFormat().resolvedOptions().timeZone !== MAKKAH

/** `?t=` start time → seconds: "42", "1:02", "1:02:03", "1m2s", "1h2m3s". Invalid or empty → null (V-03, spec §6.8). */
export function parseTimeParam(raw: string | null | undefined): number | null {
  const s = raw?.trim().toLowerCase()
  if (!s) return null
  if (/^\d+(\.\d+)?$/.test(s)) return Math.floor(Number(s))
  if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((acc, p) => acc * 60 + Number(p), 0)
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(s)
  return m && (m[1] || m[2] || m[3]) ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : null
}

/** Gregorian (always the Gregorian calendar, even for ar-SA) in the UI numerals; Makkah time zone by default. */
export function formatGregorian(date: Date, lang: UiLang = 'ar', opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat(withCal(LOCALE[lang], 'gregory'), { timeZone: MAKKAH, ...opts }).format(date)
}

/** Makkah calendar day of an instant as "YYYY-MM-DD" (Makkah is UTC+3 all year, no DST). */
export const makkahDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: MAKKAH }).format(d)
export const addDays = (key: string, n: number) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
/** Instant at 00:00 (or noon) Makkah time on a day key. */
export const makkahStart = (key: string, noon = false) => new Date(`${key}T${noon ? '12' : '00'}:00:00+03:00`)
