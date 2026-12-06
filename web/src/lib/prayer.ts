/** Prayer times for Makkah by the Umm al-Qura method (Fajr at 18.5° below the horizon, Isha 90 minutes after Maghrib,
 *  Asr at shadow factor 1), from the standard solar-position formulas. Used only to mark the hours on the admin flow chart;
 *  labelled «تقريبي» there. Ramadan's Isha (+120 min) is not applied. */
const MAKKAH = { lat: 21.4225, lng: 39.8262, tz: 3 }
const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const fix = (x: number, m: number) => ((x % m) + m) % m

export type PrayerKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha'

/** Hours (decimal, Makkah time) of the five prayers on a Gregorian date. */
export function makkahPrayers(date: Date): Record<PrayerKey, number> {
  const jd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12) / 86400000 + 2440587.5
  const d = jd - 2451545.0
  const g = rad(fix(357.529 + 0.98560028 * d, 360))
  const q = fix(280.459 + 0.98564736 * d, 360)
  const L = rad(fix(q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g), 360))
  const e = rad(23.439 - 0.00000036 * d)
  const ra = fix(deg(Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))) / 15, 24)
  const decl = Math.asin(Math.sin(e) * Math.sin(L))
  const eqt = q / 15 - ra
  const lat = rad(MAKKAH.lat)
  const dhuhr = 12 + MAKKAH.tz - MAKKAH.lng / 15 - eqt
  const T = (angle: number) => deg(Math.acos((-Math.sin(rad(angle)) - Math.sin(decl) * Math.sin(lat)) / (Math.cos(decl) * Math.cos(lat)))) / 15
  const asrAlt = Math.atan(1 / (1 + Math.tan(Math.abs(lat - decl))))
  const asr = dhuhr + deg(Math.acos((Math.sin(asrAlt) - Math.sin(decl) * Math.sin(lat)) / (Math.cos(decl) * Math.cos(lat)))) / 15
  const maghrib = dhuhr + T(0.833)
  return { fajr: dhuhr - T(18.5), dhuhr, asr, maghrib, isha: maghrib + 1.5 }
}
