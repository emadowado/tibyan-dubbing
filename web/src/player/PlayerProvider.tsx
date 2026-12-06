import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { LectureDetail } from '../lib/api'
import { pick } from '../i18n'
import { savedAudioUrl } from '../lib/offline'
import { track } from '../lib/events'
import { CAPTION_LANG_KEY, loadCaptionPrefs, saveCaptionPrefs, type CaptionPrefs } from './prefs'

/** Where the lecture plays from (prompt §2.1): native file, HLS (hls.js when the browser can't), or a YouTube embed
 *  only when the media is a YouTube id. `null` → poster state «الفيديو غير متاح حالياً». */
export type Source = { kind: 'video' | 'audio' | 'hls'; url: string } | { kind: 'youtube'; id: string } | null

export function pickSource(l: LectureDetail, preferAudio = false): Source {
  if (l.live && l.live_stream_url) return { kind: 'hls', url: l.live_stream_url }
  const video = l.media.find((m) => m.type === 'video')
  const audio = l.media.find((m) => m.type === 'audio' && m.url)
  if (preferAudio && audio?.url) return { kind: 'audio', url: audio.url } // «استماع فقط»
  if (video?.source === 'youtube' && video.youtube_id) return { kind: 'youtube', id: video.youtube_id }
  if (video?.url && !preferAudio) return { kind: /\.m3u8(\?|$)/i.test(video.url) ? 'hls' : 'video', url: video.url }
  if (audio?.url) return { kind: 'audio', url: audio.url }
  return null
}

type Engine = {
  lecture: LectureDetail | null
  source: Source
  /** the user has pressed play at least once for this lecture (poster-first, prompt §6.2) */
  started: boolean
  playing: boolean
  current: number
  duration: number
  buffered: number
  waiting: boolean
  error: boolean
  ended: boolean
  rate: number
  volume: number
  muted: boolean
  /** «استماع فقط»: the visitor chose the audio file (§6.3) */
  audioOnly: boolean
  /** a clip's [start, end] in seconds; playback pauses at the end */
  range: { start: number; end: number } | null
  /** a Player frame shows the media element right now (the mini player stays hidden) */
  hosted: boolean
  /** seconds behind the live edge (live streams only) */
  behind: number
  captionLang: string | null
  /** 'ar' = the original; another code = a published dub */
  audioLang: string
  keepOriginal: boolean
  cue: string
  captionPrefs: CaptionPrefs
  video: HTMLVideoElement | null
  load: (l: LectureDetail, opts?: { t?: number | null; lang?: string | null; end?: number | null }) => void
  setAudioOnly: (on: boolean) => void
  setHosted: (h: boolean) => void
  play: () => void
  pause: () => void
  toggle: () => void
  seek: (s: number) => void
  skip: (d: number) => void
  goLive: () => void
  setRate: (r: number) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  setCaptionLang: (c: string | null) => void
  setAudioLang: (c: string) => void
  setKeepOriginal: (k: boolean) => void
  setCaptionPrefs: (p: CaptionPrefs) => void
  retry: () => void
  switchToAudio: () => void
  close: () => void
}

const Ctx = createContext<Engine | null>(null)
export const usePlayer = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('usePlayer outside <PlayerProvider>')
  return c
}

/** Initial caption language: QR ?lang= if published, else the saved preference if published, else off (spec §6.4). */
function initialCaptions(l: LectureDetail, q?: string | null) {
  const caps = l.language_tracks.filter((x) => x.captions).map((x) => x.code)
  let saved: string | null = null
  try { saved = localStorage.getItem(CAPTION_LANG_KEY) } catch { /* private mode */ }
  return [q, saved].find((c) => c && caps.includes(c)) ?? null
}

/** Global player (V-13): ONE media element that lives outside the routes, so playback continues while the visitor
 *  browses. The lecture page borrows it into its player frame (`video` below; DOM move keeps it playing), the mini
 *  player controls it elsewhere. Dubbing plays through a second <audio> kept in sync with the video clock. */
export function PlayerProvider({ children }: { children: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null)
  const dub = useRef<HTMLAudioElement>(null)
  const pendingSeek = useRef<number | null>(null)
  const volumeRef = useRef(1)
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const [lecture, setLecture] = useState<LectureDetail | null>(null)
  const [preferAudio, setPreferAudio] = useState(false)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [waiting, setWaiting] = useState(false)
  const [error, setError] = useState(false)
  const [ended, setEnded] = useState(false)
  const [rate, setRateState] = useState(1)
  const [volume, setVolumeState] = useState(1)
  const [muted, setMuted] = useState(false)
  const [behind, setBehind] = useState(0)
  const [captionLang, setCaptionLang] = useState<string | null>(null)
  const [audioLang, setAudioLangState] = useState('ar')
  const [keepOriginal, setKeepOriginal] = useState(false)
  const [cue, setCue] = useState('')
  const [captionPrefs, setPrefs] = useState(loadCaptionPrefs)
  const [attempt, setAttempt] = useState(0)
  const [range, setRange] = useState<{ start: number; end: number } | null>(null)
  const rangeRef = useRef(range)
  rangeRef.current = range
  const [hosted, setHosted] = useState(false)
  const [localAudio, setLocalAudio] = useState<{ id: number; url: string } | null>(null)
  const resume = useRef(false)

  useEffect(() => setVideoEl(video.current), [])
  useEffect(() => { if (started && lecture) track(lecture.id, 'play') }, [started, lecture?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ended && lecture) track(lecture.id, 'complete') }, [ended, lecture?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const source = useMemo(() => (lecture ? pickSource(lecture, preferAudio) : null), [lecture, preferAudio])
  // saved for offline listening → play the cached file (works with no network, even without the service worker)
  const local = source?.kind === 'audio' && localAudio && localAudio.id === lecture?.id ? localAudio.url : undefined
  const url = local ?? (source && source.kind !== 'youtube' ? source.url : undefined)
  const dubTrack = lecture?.dubbing.find((d) => d.code === audioLang) ?? null

  // HLS: native where supported (Safari), otherwise hls.js loaded on demand as its own chunk.
  useEffect(() => {
    const v = video.current
    if (!v || source?.kind !== 'hls' || v.canPlayType('application/vnd.apple.mpegurl')) return
    let hls: { destroy: () => void } | undefined
    let dead = false
    void import('hls.js/light').then(({ default: Hls }) => {
      if (dead) return
      if (!Hls.isSupported()) return setError(true)
      const h = new Hls()
      h.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) setError(true) })
      h.loadSource(source.url)
      h.attachMedia(v)
      hls = h
    }, () => setError(true))
    return () => { dead = true; hls?.destroy() }
  }, [source, attempt])

  // Media element events → state.
  useEffect(() => {
    const v = video.current
    if (!v) return
    const readCue = () => {
      const tr = Array.from(v.textTracks).find((x) => x.mode === 'hidden')
      const cues = tr?.activeCues ? Array.from(tr.activeCues) as VTTCue[] : []
      setCue(cues.map((c) => c.text.replace(/<[^>]+>/g, '')).join('\n'))
    }
    const time = () => {
      const r = rangeRef.current
      if (r && !v.paused && v.currentTime >= r.end) v.pause() // clip finished
      setCurrent(v.currentTime)
      if (v.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1))
      if (v.seekable.length && !Number.isFinite(v.duration)) setBehind(v.seekable.end(v.seekable.length - 1) - v.currentTime)
      readCue()
    }
    const on: Record<string, () => void> = {
      loadedmetadata: () => {
        setDuration(Number.isFinite(v.duration) ? v.duration : 0)
        if (pendingSeek.current !== null) { v.currentTime = pendingSeek.current; pendingSeek.current = null }
        time()
      },
      durationchange: () => setDuration(Number.isFinite(v.duration) ? v.duration : 0),
      timeupdate: time,
      seeked: time,
      progress: time,
      play: () => {
        const r = rangeRef.current
        if (r && v.currentTime >= r.end - 0.2) v.currentTime = r.start // replay a finished clip
        setPlaying(true); setStarted(true); setEnded(false)
      },
      pause: () => setPlaying(false),
      playing: () => { setWaiting(false); setError(false) },
      waiting: () => setWaiting(true),
      canplay: () => setWaiting(false),
      ended: () => { setEnded(true); setPlaying(false) },
      error: () => { setError(true); setWaiting(false); setPlaying(false) },
      ratechange: () => setRateState(v.playbackRate),
      volumechange: () => setMuted(v.muted),
    }
    for (const [k, f] of Object.entries(on)) v.addEventListener(k, f)
    v.textTracks.addEventListener('change', readCue)
    const cueTimer = setInterval(readCue, 250) // cuechange is not fired reliably right after a track switch
    return () => {
      for (const [k, f] of Object.entries(on)) v.removeEventListener(k, f)
      v.textTracks.removeEventListener('change', readCue)
      clearInterval(cueTimer)
    }
  }, [])

  // Caption track selection: the chosen language loads as 'hidden' (we draw it with the visitor's caption style).
  useEffect(() => {
    const v = video.current
    if (!v) return
    for (const tr of Array.from(v.textTracks)) tr.mode = tr.language === captionLang ? 'hidden' : 'disabled'
    if (!captionLang) setCue('')
  }, [captionLang, lecture, url])

  // Dubbing: the dub follows the video clock (offset_ms), the original plays at 20% under it only if asked (spec §6.4).
  useEffect(() => {
    const v = video.current
    const a = dub.current
    if (!v || !a) return
    const vol = volumeRef.current
    v.volume = dubTrack ? (keepOriginal ? vol * 0.2 : 0) : vol
    a.volume = vol
    a.muted = v.muted
    if (!dubTrack) { a.pause(); return }
    const off = dubTrack.offset_ms / 1000
    const align = () => {
      const target = Math.max(0, v.currentTime - off)
      if (Math.abs(a.currentTime - target) > 0.3) a.currentTime = target
      a.playbackRate = v.playbackRate
    }
    const follow = () => { align(); if (v.paused) a.pause(); else void a.play().catch(() => {}) }
    const mute = () => { a.muted = v.muted }
    follow()
    const evs = ['play', 'pause', 'seeked', 'ratechange', 'timeupdate', 'waiting', 'playing'] as const
    evs.forEach((e) => v.addEventListener(e, follow))
    v.addEventListener('volumechange', mute)
    return () => { evs.forEach((e) => v.removeEventListener(e, follow)); v.removeEventListener('volumechange', mute) }
  }, [dubTrack, keepOriginal, volume])

  // Saved audio for this lecture → blob URL (revoked on change)
  useEffect(() => {
    if (!lecture) return setLocalAudio(null)
    let dead = false
    let made: string | null = null
    void savedAudioUrl(lecture.id).then((u) => {
      if (dead || !u) return
      made = u
      setLocalAudio({ id: lecture.id, url: u })
    })
    return () => { dead = true; if (made) URL.revokeObjectURL(made) }
  }, [lecture?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Media Session: lock-screen / headset controls and metadata while a lecture is loaded.
  useEffect(() => {
    if (!('mediaSession' in navigator) || !lecture || !started) return
    const ms = navigator.mediaSession
    const lang = document.documentElement.lang as 'ar'
    ms.metadata = new MediaMetadata({
      title: pick(lecture.title_ar, lecture.title_translations, lang).text,
      artist: lecture.sheikh ? pick(lecture.sheikh.name_ar, lecture.sheikh.name_translations, lang).text : '',
      album: 'تبيان',
      artwork: lecture.poster_url ? [{ src: new URL(lecture.poster_url, location.href).href }] : [],
    })
    const v = video.current!
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => { try { ms.setActionHandler(a, h) } catch { /* unsupported */ } }
    set('play', () => void v.play())
    set('pause', () => v.pause())
    set('seekbackward', () => { v.currentTime = Math.max(0, v.currentTime - 15) })
    set('seekforward', () => { v.currentTime = v.currentTime + 15 })
    set('seekto', (d) => { if (d.seekTime !== undefined) v.currentTime = d.seekTime })
    return () => {
      ms.metadata = null
      ;(['play', 'pause', 'seekbackward', 'seekforward', 'seekto'] as const).forEach((a) => set(a, null))
    }
  }, [lecture, started])

  const seek = useCallback((s: number) => {
    const v = video.current
    if (!v) return
    const t = Math.max(0, s)
    if (v.readyState >= 1) v.currentTime = t
    else pendingSeek.current = t
    setCurrent(t)
  }, [])

  const load = useCallback<Engine['load']>((l, opts = {}) => {
    const t = opts.t ?? null
    setRange(opts.end != null && t !== null ? { start: t, end: opts.end } : null)
    if (lecture?.id === l.id) {
      if (t !== null) seek(t)
      return
    }
    setLecture(l)
    setPreferAudio(false)
    setStarted(false)
    setPlaying(false)
    setEnded(false)
    setError(false)
    setWaiting(false)
    setCurrent(t ?? 0)
    setDuration(l.duration_seconds ?? 0)
    setBuffered(0)
    setCue('')
    pendingSeek.current = t
    setCaptionLang(initialCaptions(l, opts.lang))
    setAudioLangState(l.dubbing.some((d) => d.code === opts.lang) ? opts.lang! : 'ar')
    setKeepOriginal(false)
  }, [lecture?.id, seek])

  const engine: Engine = {
    lecture, source, started, playing, current, duration, buffered, waiting, error, ended, rate, volume, muted, behind,
    captionLang, audioLang, keepOriginal, cue, captionPrefs, video: videoEl,
    audioOnly: preferAudio, range, hosted, setHosted,
    load,
    setAudioOnly: (on) => {
      if (on === preferAudio) return
      resume.current = playing
      pendingSeek.current = video.current?.currentTime ?? current // keep the time across the source switch
      setError(false)
      setPreferAudio(on)
      if (on && lecture) track(lecture.id, 'audio_only')
    },
    play: () => { void video.current?.play().catch(() => {}) },
    pause: () => video.current?.pause(),
    toggle: () => { const v = video.current; if (v) { if (v.paused) void v.play().catch(() => {}); else v.pause() } },
    seek,
    skip: (d) => { const v = video.current; if (v) seek(Math.min(v.currentTime + d, Number.isFinite(v.duration) ? v.duration : Infinity)) },
    goLive: () => { const v = video.current; if (v?.seekable.length) v.currentTime = v.seekable.end(v.seekable.length - 1) },
    setRate: (r) => { if (video.current) video.current.playbackRate = r },
    setVolume: (x) => {
      const val = Math.min(1, Math.max(0, x))
      volumeRef.current = val
      setVolumeState(val)
      if (video.current) { video.current.muted = false; if (!dubTrack) video.current.volume = val }
    },
    toggleMute: () => { if (video.current) video.current.muted = !video.current.muted },
    setCaptionLang: (c) => {
      setCaptionLang(c)
      if (c && lecture) track(lecture.id, 'caption_select', c)
      try { if (c) localStorage.setItem(CAPTION_LANG_KEY, c) } catch { /* private mode */ }
    },
    setAudioLang: (c) => { setAudioLangState(c); if (c !== 'ar' && lecture) track(lecture.id, 'dubbing_select', c) },
    setKeepOriginal,
    setCaptionPrefs: (p) => { setPrefs(p); saveCaptionPrefs(p) },
    retry: () => {
      const v = video.current
      if (!v) return
      setError(false)
      pendingSeek.current = v.currentTime || current
      if (source?.kind === 'hls') setAttempt((n) => n + 1)
      else v.load()
      void v.play().catch(() => {})
    },
    switchToAudio: () => { pendingSeek.current = current; setError(false); setPreferAudio(true) },
    close: () => { video.current?.pause(); setLecture(null); setStarted(false) },
  }

  // keep the clock when switching video → audio
  useEffect(() => { if (resume.current || (preferAudio && started)) void video.current?.play().catch(() => {}); resume.current = false }, [preferAudio]) // eslint-disable-line react-hooks/exhaustive-deps

  const caps = lecture?.language_tracks.filter((x) => x.captions) ?? []
  return (
    <Ctx.Provider value={engine}>
      {children}
      {/* Parking spot for the shared media element while no lecture page shows it (audio keeps playing). */}
      <div id="player-host" hidden>
        <video
          ref={video}
          src={source?.kind === 'hls' ? undefined : url}
          poster={lecture?.poster_url ?? undefined}
          preload="metadata"
          playsInline
          className="size-full bg-[#000] object-contain"
        >
          {lecture && caps.map((c) => (
            <track key={`${lecture.id}-${c.code}`} kind="subtitles" srcLang={c.code} label={c.code} src={`/api/lectures/${lecture.id}/captions/${c.code}.vtt`} />
          ))}
        </video>
        <audio ref={dub} src={dubTrack?.url} preload="auto" />
      </div>
    </Ctx.Provider>
  )
}
