import { useEffect, useState } from 'react'
import type { LectureDetail } from './api'

/** «حفظ للاستماع دون اتصال» (prompt §6.2): the lecture's audio file, transcript, captions and detail JSON go into
 *  Cache Storage; a small manifest in localStorage lists what is saved (Settings → التنزيلات, V-14).
 *  The page itself can only reopen offline once the service worker (M9) serves the app shell and Range requests
 *  from this cache; until then saved items play inside an already-open tab (PlayerProvider uses `savedAudioUrl`,
 *  `getJson` falls back to `savedResponse`). */
const CACHE = 'tibyan-offline-v1'
const KEY = 'tibyan_downloads'
const EVT = 'tibyan-downloads'

export type SavedItem = { id: number; title: string; sheikh: string; bytes: number; savedAt: number; audio: string; poster?: string }

export const offlineSupported = () => typeof caches !== 'undefined' && 'storage' in navigator

const read = (): SavedItem[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedItem[] } catch { return [] }
}
const write = (xs: SavedItem[]) => {
  localStorage.setItem(KEY, JSON.stringify(xs))
  window.dispatchEvent(new Event(EVT))
}

export const audioOf = (l: LectureDetail) => l.media.find((m) => m.type === 'audio' && m.url)

/** Saved lectures, newest first. */
export function useSaved() {
  const [items, setItems] = useState(read)
  useEffect(() => {
    const on = () => setItems(read())
    window.addEventListener(EVT, on)
    window.addEventListener('storage', on)
    return () => { window.removeEventListener(EVT, on); window.removeEventListener('storage', on) }
  }, [])
  return items
}

/** Fetch with byte progress (0–1; null when the size is unknown). */
async function fetchBlob(url: string, expected: number | null, onProgress: (p: number | null) => void, signal: AbortSignal) {
  const r = await fetch(url, { signal })
  if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
  const total = Number(r.headers.get('content-length')) || expected
  const reader = r.body.getReader()
  const parts: BlobPart[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.length
    onProgress(total ? Math.min(1, got / total) : null)
  }
  return { blob: new Blob(parts, { type: r.headers.get('content-type') ?? 'application/octet-stream' }), bytes: got }
}

export async function saveLecture(l: LectureDetail, meta: { title: string; sheikh: string }, onProgress: (p: number | null) => void, signal: AbortSignal) {
  const media = audioOf(l)
  if (!media?.url || !offlineSupported()) throw new Error('unsupported')
  const cache = await caches.open(CACHE)
  const { blob, bytes } = await fetchBlob(media.url, media.size_bytes, onProgress, signal)
  await cache.put(media.url, new Response(blob, { headers: { 'content-type': blob.type, 'content-length': String(bytes) } }))
  // the detail JSON, Arabic transcript and every published caption track (small text files)
  const text = [`/api/lectures/${l.id}`, ...(l.zubda_published ? [`/api/lectures/${l.id}/zubda`] : []), ...l.language_tracks.filter((x) => x.transcript).map((x) => `/api/lectures/${l.id}/transcript?lang=${x.code}`),
    ...l.language_tracks.filter((x) => x.captions).map((x) => `/api/lectures/${l.id}/captions/${x.code}.vtt`)]
  await Promise.all(text.map((u) => cache.add(u).catch(() => undefined)))
  if (l.poster_url) await cache.add(l.poster_url).catch(() => undefined)
  write([{ id: l.id, ...meta, bytes, savedAt: Date.now(), audio: media.url, poster: l.poster_url ?? undefined }, ...read().filter((x) => x.id !== l.id)])
}

export async function removeLecture(id: number) {
  const item = read().find((x) => x.id === id)
  write(read().filter((x) => x.id !== id))
  if (!item || !offlineSupported()) return
  const cache = await caches.open(CACHE)
  const keys = await cache.keys()
  await Promise.all(keys.filter((k) => new RegExp(`/api/lectures/${id}([/?]|$)`).test(k.url) || k.url.endsWith(item.audio) || (!!item.poster && k.url.endsWith(item.poster))).map((k) => cache.delete(k)))
}

/** Blob URL of the saved audio (null when not saved or the cache was cleared). Caller revokes it. */
export async function savedAudioUrl(id: number): Promise<string | null> {
  const item = read().find((x) => x.id === id)
  if (!item || !offlineSupported()) return null
  const hit = await (await caches.open(CACHE)).match(item.audio)
  return hit ? URL.createObjectURL(await hit.blob()) : null
}

export async function savedResponse(path: string): Promise<Response | undefined> {
  if (!offlineSupported()) return undefined
  return (await caches.open(CACHE)).match(path)
}

/** 1.4 MB / 312 KB in the UI numerals. */
export function formatBytes(n: number, locale: string) {
  const mb = n >= 1_000_000
  return new Intl.NumberFormat(locale, { style: 'unit', unit: mb ? 'megabyte' : 'kilobyte', maximumFractionDigits: mb ? 1 : 0 }).format(mb ? n / 1e6 : Math.max(1, n / 1e3))
}
