import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Headphones, Languages, Link2, Pause, Play, Send } from 'lucide-react'
import '@fontsource/noto-sans/cyrillic-400.css'
import '@fontsource/noto-sans-bengali/bengali-400.css'
import '@fontsource/noto-sans-devanagari/devanagari-400.css'
import { Banner, Button, EmptyState, ExampleBadge, QuranBlock, Slider, Switch, TextArea, TextField, useToast } from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { useLang } from '../i18n'
import { cueAt, dubCue, rateFor, seeked, type DubCue } from '../dub/sync'

type Lang = { code: string; native: string; ar: string; tier: number; rtl: boolean; dub: boolean; voice: string | null }
type Cue = DubCue & {
  ar: string
  heard: string | null
  text: string
  kind: string
  origin: string
  quran: { ref: string | null; surah: string | null; verified: boolean; uthmani: string | null; credit: string | null } | null
  mt: boolean
  lower_confidence: boolean
}
type Job = {
  id: number
  source_id: number
  status: string
  progress: number
  lang: string
  rtl: boolean
  mode: string
  kind: string
  title: string | null
  duration_s: number | null
  youtube_id: string | null
  media_url: string | null
  mock: boolean
  lower_confidence: boolean
  providers: { stt: string | null; mt: string | null; tts: string | null; voice: string | null }
  delay_s: number | null
  error: { code: string; message_ar: string; message_en: string } | null
  cues: Cue[]
  labels: { mt_ar: string; mt_en: string; voice_ar: string; voice_en: string }
}
type Yt = {
  getCurrentTime: () => number
  getPlayerState: () => number
  playVideo: () => void
  pauseVideo: () => void
  seekTo: (s: number, allow: boolean) => void
  setVolume: (n: number) => void
  destroy: () => void
}

declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: Record<string, unknown>) => Yt }
    onYouTubeIframeAPIReady?: () => void
  }
}

const LANG_KEY = 'tibyan_dub_lang'

function shape(data: Omit<Job, 'cues'> & { cues?: Array<Partial<Cue> & { audio_url?: string | null; ar?: string; text?: string }> }): Job {
  const cues = (data.cues ?? []).map((c) => ({
    id: c.id ?? 0,
    start: c.start ?? 0,
    end: c.end ?? 0,
    duck: c.duck !== false,
    audioUrl: c.audio_url ?? c.audioUrl ?? null,
    tts: (c.tts || 'none') as Cue['tts'],
    ar: c.ar ?? '',
    heard: c.heard ?? null,
    text: c.text ?? '',
    kind: c.kind ?? 'speech',
    origin: c.origin ?? 'stt',
    quran: c.quran ?? null,
    mt: !!c.mt,
    lower_confidence: !!c.lower_confidence,
  }))
  return { ...data, cues }
}
const FONT: Record<string, string> = {
  ur: 'var(--font-urdu)',
  bn: '"Noto Sans Bengali", var(--font-body)',
  hi: '"Noto Sans Devanagari", var(--font-body)',
  ru: '"Noto Sans", var(--font-body)',
}

function browserLang(langs: Lang[]): string {
  let saved: string | null = null
  try { saved = localStorage.getItem(LANG_KEY) } catch { /* private mode */ }
  if (saved && langs.some((l) => l.code === saved)) return saved
  const nav = navigator.languages.map((l) => l.toLowerCase())
  for (const raw of nav) {
    const code = raw.startsWith('fil') || raw.startsWith('tl') ? 'fil' : raw.slice(0, 2)
    if (langs.some((l) => l.code === code && l.code !== 'ar')) return code
  }
  return langs.find((l) => l.tier === 1)?.code ?? 'en'
}

export default function DubPage() {
  const { t, lang: ui } = useLang()
  usePageTitle(t('dub.title'))
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [langs, setLangs] = useState<Lang[]>([])
  const [lang, setLang] = useState(params.get('lang') || '')
  const [query, setQuery] = useState('')
  const [url, setUrl] = useState(params.get('src') || '')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [localUrl, setLocalUrl] = useState<string | null>(null)
  const [job, setJob] = useState<Job | null>(null)
  const [busy, setBusy] = useState(false)
  const [awake, setAwake] = useState(true)
  const [showAr, setShowAr] = useState(true)
  const [dubOn, setDubOn] = useState(true)
  const [capsOn, setCapsOn] = useState(true)
  const [mix, setMix] = useState(0)
  const [size, setSize] = useState(1)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [audioOn, setAudioOn] = useState(false)
  const [question, setQuestion] = useState('')
  const [asked, setAsked] = useState(false)
  const ytRef = useRef<Yt | null>(null)
  const ytHost = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const lastTime = useRef(0)
  const dubId = useRef<number | null>(null)
  const booted = useRef('')

  useEffect(() => {
    let stop = false
    const ping = () => {
      fetch('/api/health', { cache: 'no-store' })
        .then((r) => { if (!stop) setAwake(r.ok); if (!r.ok) setTimeout(ping, 3000) })
        .catch(() => { if (!stop) { setAwake(false); setTimeout(ping, 3000) } })
    }
    ping()
    return () => { stop = true }
  }, [])

  useEffect(() => {
    fetch('/api/dub/languages').then((r) => r.json()).then((d: { languages: Lang[] }) => {
      setLangs(d.languages)
      setLang((cur) => cur || browserLang(d.languages))
    }).catch(() => setLangs([]))
  }, [])

  const start = useCallback(async (input: { url?: string; text?: string; file?: File | null; mock?: boolean; lang: string }) => {
    setBusy(true)
    setAsked(false)
    setJob(null)
    setTime(0)
    dubId.current = null
    try {
      try { localStorage.setItem(LANG_KEY, input.lang) } catch { /* private mode */ }
      let response: Response
      if (input.file) {
        const body = new FormData()
        body.set('lang', input.lang)
        body.set('file', input.file)
        if (input.mock) body.set('mock', 'true')
        const blob = URL.createObjectURL(input.file)
        setLocalUrl(blob)
        response = await fetch('/api/dub/uploads', { method: 'POST', body })
      } else {
        response = await fetch('/api/dub/jobs', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: input.url || null, text: input.text || null, lang: input.lang, mock: !!input.mock }),
        })
      }
      const data = await response.json()
      if (!response.ok) {
        const detail = data.detail || {}
        setJob({
          id: 0, source_id: 0, status: 'failed', progress: 0, lang: input.lang, rtl: false, mode: 'vod', kind: 'page',
          title: null, duration_s: null, youtube_id: null, media_url: null, mock: false, lower_confidence: false,
          providers: { stt: null, mt: null, tts: null, voice: null }, delay_s: null,
          error: { code: detail.code || 'internal', message_ar: detail.message_ar || t('dub.errorTitle'), message_en: detail.message_en || '' },
          cues: [], labels: { mt_ar: '', mt_en: '', voice_ar: '', voice_en: '' },
        })
        return
      }
      setJob(shape(data))
      if (input.url) setParams({ src: input.url, lang: input.lang }, { replace: true })
    } catch {
      toast({ message: t('dub.errorTitle') })
    } finally {
      setBusy(false)
    }
  }, [setParams, t, toast])

  useEffect(() => {
    const src = params.get('src')
    const wanted = params.get('lang')
    if (!src || !wanted || !langs.length) return
    const key = `${src}|${wanted}`
    if (booted.current === key) return
    booted.current = key
    setLang(wanted)
    setUrl(src)
    void start({ url: src, lang: wanted })
  }, [params, langs.length, start])

  useEffect(() => {
    if (!job || job.status === 'ready' || job.status === 'failed' || !job.id) return
    const id = window.setInterval(() => {
      fetch(`/api/dub/jobs/${job.id}`).then((r) => r.json()).then((d) => setJob(shape(d))).catch(() => undefined)
    }, job.mode === 'live' ? 2000 : 1500)
    return () => window.clearInterval(id)
  }, [job?.id, job?.status, job?.mode])

  useEffect(() => {
    if (!job?.youtube_id || !ytHost.current) return
    const videoId = job.youtube_id
    let dead = false
    const boot = () => {
      if (dead || !ytHost.current || !window.YT?.Player) return
      ytRef.current?.destroy?.()
      ytRef.current = new window.YT.Player(ytHost.current, {
        videoId,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, origin: location.origin },
        events: { onStateChange: (e: { data: number }) => setPlaying(e.data === 1) },
      })
    }
    if (window.YT?.Player) boot()
    else {
      const prev = window.onYouTubeIframeAPIReady
      window.onYouTubeIframeAPIReady = () => { prev?.(); boot() }
      if (!document.querySelector('script[src*="iframe_api"]')) {
        const s = document.createElement('script')
        s.src = 'https://www.youtube.com/iframe_api'
        document.body.appendChild(s)
      }
    }
    return () => { dead = true; ytRef.current?.destroy?.(); ytRef.current = null }
  }, [job?.youtube_id])

  useEffect(() => {
    const video = videoRef.current
    const src = localUrl || job?.media_url
    if (!video || !src) return
    if (src.includes('.m3u8')) {
      if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = src; return }
      let dead = false
      let player: { destroy: () => void } | null = null
      void import('hls.js').then(({ default: Hls }) => {
        if (dead) return
        const hls = new Hls()
        player = hls
        hls.loadSource(src)
        hls.attachMedia(video)
      })
      return () => { dead = true; player?.destroy() }
    }
    video.src = src
  }, [localUrl, job?.media_url])

  const readTime = useCallback(() => {
    try {
      if (ytRef.current?.getCurrentTime) return ytRef.current.getCurrentTime() || 0
    } catch { /* player not ready */ }
    if (videoRef.current && (localUrl || job?.media_url)) return videoRef.current.currentTime || 0
    return time
  }, [localUrl, job?.media_url, time])

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = readTime()
      if (seeked(lastTime.current, next)) dubId.current = null
      lastTime.current = next
      setTime(next)
      const audio = audioRef.current
      const cues = (job?.cues ?? []) as Cue[]
      const active = dubOn && audioOn ? dubCue(cues, next) : null
      const yt = ytRef.current
      const quran = cueAt(cues, next)
      const leaveOriginal = !dubOn || !active || (quran && !quran.duck)
      try { if (yt?.setVolume) yt.setVolume(leaveOriginal ? 100 : mix) } catch { /* player not ready */ }
      if (videoRef.current) videoRef.current.volume = leaveOriginal ? 1 : mix / 100
      if (!audio) return
      if (!active) {
        if (!audio.paused) audio.pause()
        dubId.current = null
        window.speechSynthesis?.cancel()
        return
      }
      if (dubId.current === active.id) return
      dubId.current = active.id
      const offset = Math.max(0, next - active.start)
      if (active.audioUrl) {
        audio.src = active.audioUrl
        const begin = () => {
          audio.currentTime = Math.min(offset, Math.max(0, (audio.duration || offset) - 0.05))
          audio.playbackRate = rateFor(active.end - active.start, audio.duration || (active.end - active.start), offset)
          void audio.play().catch(() => setAudioOn(false))
        }
        if (audio.readyState >= 1) begin()
        else audio.onloadedmetadata = begin
      } else if (active.tts === 'browser' && active.text) {
        window.speechSynthesis?.cancel()
        const utter = new SpeechSynthesisUtterance(active.text)
        utter.lang = job?.lang || 'en'
        window.speechSynthesis?.speak(utter)
      }
    }, 250)
    return () => window.clearInterval(id)
  }, [job?.cues, job?.lang, dubOn, audioOn, mix, readTime])

  useEffect(() => {
    if (!playing || job?.youtube_id || job?.media_url || localUrl) return
    let last = performance.now()
    let raf = 0
    const loop = (now: number) => {
      setTime((c) => c + (now - last) / 1000)
      last = now
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, job?.youtube_id, job?.media_url, localUrl])

  useEffect(() => {
    if (!job?.source_id || !audioOn) return
    const send = () => {
      const position = readTime()
      void fetch('/api/dub/events', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source_id: job.source_id, lang: job.lang, type: 'watch_progress', position_s: position, duration_s: job.duration_s, watch_s: 20, mode: job.mode }),
      })
    }
    const id = window.setInterval(send, 20000)
    return () => window.clearInterval(id)
  }, [job?.source_id, job?.lang, job?.duration_s, job?.mode, audioOn, readTime])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return langs.filter((l) => !q || `${l.native} ${l.ar} ${l.code}`.toLowerCase().includes(q))
  }, [langs, query])
  const cue = job ? cueAt(job.cues, time) : null
  const selected = langs.find((l) => l.code === lang)

  const submitQuestion = async () => {
    const r = await fetch('/api/dub/questions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: question, lang: ui, source_id: job?.source_id || null }),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) { toast({ message: data.detail?.message_ar || t('dub.errorTitle') }); return }
    setAsked(true)
    setQuestion('')
  }

  return (
    <div className="mx-auto max-w-content space-y-6 px-gutter py-4 xl:py-8">
      <header className="space-y-2">
        <h1 className="text-h1">{t('dub.title')}</h1>
        <p className="max-w-prose text-body text-text-secondary">{t('dub.intro')}</p>
      </header>
      {!awake && <Banner kind="service-down" message={t('dub.waking')} />}
      {job?.mock && (
        <Banner kind="demo" message={t('dub.mockBanner')} />
      )}

      <form className="space-y-4 rounded-lg bg-surface p-4 shadow-0" onSubmit={(e) => { e.preventDefault(); void start({ url: text.trim() ? undefined : url, text: text.trim() || undefined, file, lang }) }}>
        <TextField label={t('dub.url')} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t('dub.urlPh')} dir="ltr" disabled={busy} />
        <TextArea label={t('dub.text')} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('dub.textPh')} disabled={busy} />
        <label className="flex min-h-touch cursor-pointer flex-col gap-1">
          <span className="text-label">{t('dub.file')}</span>
          <input type="file" accept="audio/*,video/*" className="text-body-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="text-caption text-text-tertiary">{t('dub.fileHelp')}</span>
        </label>
        <div className="space-y-2">
          <TextField label={t('dub.langSearch')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2" aria-label={t('dub.lang')}>
            {shown.map((l) => (
              <li key={l.code}>
                <button type="button" onClick={() => setLang(l.code)} aria-pressed={lang === l.code}
                  className={`flex min-h-touch w-full items-center justify-between gap-2 rounded-sm px-3 text-start ${lang === l.code ? 'bg-primary-soft font-semibold text-link' : 'bg-surface-sunken text-text-primary'}`}>
                  <span lang={l.code} dir={l.rtl ? 'rtl' : 'ltr'} style={FONT[l.code] ? { fontFamily: FONT[l.code] } : undefined}>{l.native}</span>
                  <span className="text-caption text-text-secondary">{l.ar}{l.dub ? '' : ` · ${t('dub.noDub')}`}</span>
                </button>
              </li>
            ))}
          </ul>
          {!shown.length && <EmptyState title={t('dub.emptyLang')} />}
        </div>
        <Button type="submit" variant="primary" disabled={busy || !lang || (!url.trim() && !text.trim() && !file)} leadingIcon={Languages}>
          {busy ? t('dub.uploading') : t('dub.submit')}
        </Button>
      </form>

      {job && (
        <section className="space-y-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2 text-body-sm text-text-secondary">
            <span>{t(`dub.mode.${job.mode}`)}</span>
            {job.title && <span className="font-semibold text-text-primary">{job.title}</span>}
            {job.duration_s ? <bdi dir="ltr">{Math.round(job.duration_s / 60)}′</bdi> : null}
            {job.mode === 'live' && <span>{t('dub.liveDelay', { n: job.delay_s ?? '…' })}</span>}
            {job.mock && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
          </div>
          {job.status !== 'ready' && job.status !== 'failed' && (
            <p className="text-body-sm">{t('dub.progress', { n: job.progress })}</p>
          )}
          <div className="h-2 overflow-hidden rounded-pill bg-surface-sunken" aria-hidden="true">
            <div className="h-full rounded-pill bg-viz-1" style={{ width: `${job.status === 'ready' ? 100 : job.progress}%` }} />
          </div>
          {job.error && (
            <div className="space-y-2 rounded-md bg-warning-tint p-4 text-body-sm">
              <p>{job.error.message_ar}</p>
              <p dir="ltr" className="text-text-secondary">{job.error.message_en}</p>
              {job.error.code === 'stt_unavailable' && (
                <Button type="button" variant="secondary" onClick={() => void start({ url, lang, mock: true })}>{t('dub.sample')}</Button>
              )}
            </div>
          )}

          <div className="overflow-hidden rounded-lg bg-surface shadow-1">
            {job.youtube_id ? <div ref={ytHost} className="aspect-video w-full" /> : null}
            {!job.youtube_id && (localUrl || job.media_url) ? (
              <video ref={videoRef} className="aspect-video w-full bg-surface-sunken" controls playsInline onPlay={() => { setPlaying(true); setAudioOn(true) }} onPause={() => setPlaying(false)} />
            ) : null}
            {!job.youtube_id && !localUrl && !job.media_url ? (
              <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-surface-tint">
                <Button type="button" variant="primary" leadingIcon={playing ? Pause : Play} onClick={() => { setAudioOn(true); setPlaying((p) => !p) }}>
                  {playing ? t('dub.pause') : t('dub.play')}
                </Button>
              </div>
            ) : null}
            {capsOn && cue && (
              <div className="space-y-2 px-4 py-3" style={{ fontSize: `${size}rem` }}>
                {cue.kind === 'quran' && cue.quran?.verified && cue.quran.uthmani ? (
                  <QuranBlock text={cue.quran.uthmani} surah={cue.quran.surah || ''} ayah={cue.quran.ref || ''} lang={ui}
                    translation={cue.text ? { text: cue.text, source: cue.quran.credit || t('dub.meaningLabel'), lang: job.lang } : undefined} />
                ) : (
                  <>
                    {showAr && <p lang="ar" dir="rtl" className="font-quran text-body-lg">{cue.ar}</p>}
                    {cue.kind === 'quran' && !cue.quran?.verified && <p className="text-caption text-warning">{t('dub.quranUnverified')}</p>}
                    {cue.text && <p lang={job.lang} dir={job.rtl ? 'rtl' : 'ltr'} style={{ fontFamily: FONT[job.lang] }}>{cue.text}</p>}
                    {cue.kind === 'unclear' && <p className="text-caption">{t('dub.unclear')}</p>}
                  </>
                )}
                {cue.lower_confidence && <p className="text-caption text-text-tertiary">{t('dub.lower')}</p>}
              </div>
            )}
          </div>
          <p className="text-caption text-text-secondary">{job.labels.mt_ar} · {job.labels.voice_ar}</p>
          <p dir="ltr" className="text-caption text-text-tertiary">{job.labels.mt_en} · {job.labels.voice_en}</p>
          {selected && !selected.dub && <p className="text-body-sm text-text-secondary">{t('dub.noDub')}</p>}

          <div className="grid gap-3 rounded-lg bg-surface p-4 shadow-0 sm:grid-cols-2">
            {!audioOn && (
              <Button type="button" variant="primary" leadingIcon={Headphones} onClick={() => { setAudioOn(true); ytRef.current?.playVideo(); videoRef.current?.play() }}>
                {t('dub.enableAudio')}
              </Button>
            )}
            <Switch label={t('dub.dub')} checked={dubOn} onChange={(e) => setDubOn(e.target.checked)} />
            <Switch label={t('dub.captions')} checked={capsOn} onChange={(e) => setCapsOn(e.target.checked)} />
            <Switch label={t('dub.arabic')} checked={showAr} onChange={(e) => setShowAr(e.target.checked)} />
            <Slider label={t('dub.mix')} min={0} max={100} value={mix} onChange={setMix} format={(v) => `${v}`} />
            <Slider label={t('dub.size')} min={0.85} max={1.6} step={0.05} value={size} onChange={setSize} format={(v) => v.toFixed(2)} />
            <Button type="button" variant="secondary" leadingIcon={Link2} onClick={() => { void navigator.clipboard?.writeText(location.href); toast({ message: t('dub.copied') }) }}>{t('dub.share')}</Button>
            {job.id > 0 && (
              <a className="inline-flex min-h-touch items-center gap-2 text-link" href={`/api/dub/jobs/${job.id}/subtitles.vtt`} download>
                <Download size={18} aria-hidden="true" />{t('dub.download')}
              </a>
            )}
          </div>
          <audio ref={audioRef} preload="auto" />

          <form className="space-y-3 rounded-lg bg-surface p-4 shadow-0" onSubmit={(e) => { e.preventDefault(); void submitQuestion() }}>
            <h2 className="text-h3">{t('dub.ask')}</h2>
            <p className="text-body-sm text-text-secondary">{t('dub.askHelp')}</p>
            {asked ? <p className="text-body">{t('dub.askDone')}</p> : (
              <>
                <TextArea label={t('dub.ask')} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('dub.askPh')} />
                <Button type="submit" variant="secondary" leadingIcon={Send} disabled={question.trim().length < 3}>{t('dub.askSend')}</Button>
              </>
            )}
          </form>
        </section>
      )}
    </div>
  )
}
