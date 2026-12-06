import { useCallback, useEffect, useState } from 'react'
import { savedResponse } from './offline'

/** Shapes of the public read API (server/app/api.py, prompt §9.2). Only the fields the UI uses. */
export type SheikhRef = { id: number; name_ar: string; name_translations: Record<string, string>; is_example: boolean }
export type PlaceRef = {
  id: number; mosque: 'makkah' | 'madinah' | 'remote'; name: string; floor: string | null; nearest_gate: string | null
  directions_text: string | null; has_real_plan: boolean; is_example: boolean
}
export type Topic = { id: number; slug: string; name_ar: string; name_translations: Record<string, string> }
export type LectureSummary = {
  id: number
  slug: string
  title_ar: string
  title_translations: Record<string, string>
  sheikh: SheikhRef | null
  place: PlaceRef | null
  scheduled_at: string | null
  duration_seconds: number | null
  kind: 'live' | 'recorded'
  live: boolean
  poster_url: string | null
  languages: string[]
  topics: string[]
  is_example: boolean
}
export type Slot = { id: number; starts_at: string; ends_at: string; lecture: LectureSummary }
export type Clip = { id: number; lecture_id: number; lecture_title_ar: string; start_ms: number; end_ms: number; title: string; is_example: boolean }
export type SheikhSummary = SheikhRef & { role_line: string | null; bio: string | null; bio_source: string | null; photo_url: string | null; lecture_count: number }
export type SheikhDetail = SheikhSummary & { lectures: LectureSummary[]; topics: Topic[]; next_lessons: Slot[] }
export type HomeData = {
  hero: { kind: 'live' | 'next' | 'none'; lecture: LectureSummary | null; slot: Slot | null }
  upcoming: Slot[]
  latest: LectureSummary[]
  topics: Topic[]
  clips: Clip[]
  sheikhs: SheikhSummary[]
}
export type Media = { type: 'video' | 'audio'; source: 'url' | 'youtube' | 'hls' | 'storage'; url: string | null; youtube_id: string | null; duration_seconds: number | null; size_bytes: number | null }
export type Chapter = { id: number; start_ms: number; title: string; is_example: boolean }
export type LectureDetail = LectureSummary & {
  description: string | null
  live_stream_url: string | null
  media: Media[]
  chapters: Chapter[]
  /** published languages only (prompt §14.7) */
  language_tracks: { code: string; captions: boolean; dubbing: boolean; transcript: boolean }[]
  dubbing: { code: string; url: string; offset_ms: number }[]
  zubda_published: boolean
  quiz_published: boolean
  clips: Clip[]
  topic_refs: Topic[]
}
export type Segment = { id: number; start_ms: number; end_ms: number; speaker_label: string | null; text: string; is_example: boolean }
export type TranscriptData = { lecture_id: number; language: string; segments: Segment[] }
export type ZubdaData = { lecture_id: number; points: { order: number; text: string; start_ms: number }[]; terms: string[]; reviewer: string | null; is_example: boolean }
export type QuizData = {
  lecture_id: number
  is_example: boolean
  questions: { id: number; text: string; source_start_ms: number; options: { id: number; text: string; is_correct: boolean }[] }[]
}
export type LecturePage = { items: LectureSummary[]; total: number; page: number; page_size: number }
export type LanguagesData = { ui: ApiLanguage[]; captions: ApiLanguage[]; dubbing: ApiLanguage[] }
export type ApiLanguage = { code: string; native_name: string; english_name: string; direction: 'rtl' | 'ltr' }

export class ApiError extends Error {
  constructor(public status: number) {
    super(`API ${status}`)
  }
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let r: Response
  try {
    r = await fetch(path, { signal, headers: { Accept: 'application/json' } })
  } catch (e) {
    // network down: the lecture/transcript saved for offline listening (lib/offline.ts) still answers
    const saved = signal?.aborted ? undefined : await savedResponse(path)
    if (!saved) throw e
    return saved.json() as Promise<T>
  }
  if (!r.ok) throw new ApiError(r.status)
  return r.json() as Promise<T>
}

/** GET with loading / error / retry (prompt §5.2 states). */
/** In-memory per-page-load cache for published authored content («الزبدة», quiz): fetched once per lecture. */
const memo = new Map<string, unknown>()

export function useApi<T>(path: string | null, opts?: { memo?: boolean }) {
  const cached = opts?.memo && path ? (memo.get(path) as T | undefined) : undefined
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>(cached ? { data: cached, loading: false } : { loading: true })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!path) return
    const hit = opts?.memo ? (memo.get(path) as T | undefined) : undefined
    if (hit) return setState({ data: hit, loading: false })
    const ac = new AbortController()
    setState((s) => ({ data: s.data, loading: true }))
    getJson<T>(path, ac.signal).then(
      (data) => { if (opts?.memo) memo.set(path, data); setState({ data, loading: false }) },
      (error) => !ac.signal.aborted && setState({ error, loading: false }),
    )
    return () => ac.abort()
  }, [path, attempt]) // eslint-disable-line react-hooks/exhaustive-deps
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { ...state, retry }
}
