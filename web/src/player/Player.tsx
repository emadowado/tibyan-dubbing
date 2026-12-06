import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Headphones, Play, RotateCcw, TextSelect, Video } from 'lucide-react'
import { ArchIllustration, Button, ExampleBadge, Icon, PlayerControls } from '../components'
import { pick, useLang } from '../i18n'
import { cx } from '../lib/cx'
import { formatDuration } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { DESKTOP, useMediaQuery } from '../lib/useMediaQuery'
import { keyAction, stepSpeed } from './keys'
import { captionStyle } from './prefs'
import { usePlayer } from './PlayerProvider'

const EDITABLE = 'input, textarea, select, [contenteditable], [role=tab], [role=slider], dialog[open] *'

/** Lecture player frame (spec §6.1/§6.10): borrows the global media element, draws chrome, captions and states.
 *  Keyboard (§6.9) works anywhere on the lecture page except in fields; ↑/↓ volume only while focus is in the player. */
export function Player({ onLanguage, onReadTranscript, vertical }: { onLanguage: () => void; onReadTranscript: () => void; vertical?: boolean }) {
  const { t, lang } = useLang()
  const p = usePlayer()
  const l = p.lecture
  const wrap = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const desktop = useMediaQuery(DESKTOP)
  const [fs, setFs] = useState(false)
  const [announce, setAnnounce] = useState('')
  const buffering = useDelayed(p.waiting && p.playing, 500)
  const src = p.source
  const { setHosted } = p
  const r = p.range // clip: the scrubber shows only its own span

  // while a frame shows the media element the docked mini player stays away
  useEffect(() => { setHosted(true); return () => setHosted(false) }, [setHosted])

  // Borrow the shared <video> into this frame; give it back to the hidden host on leave (playback continues).
  useLayoutEffect(() => {
    const v = p.video
    const s = slot.current
    if (!v || !s) return
    s.appendChild(v)
    return () => { document.getElementById('player-host')?.appendChild(v) }
  }, [p.video, src?.kind])

  useEffect(() => {
    const on = () => setFs(document.fullscreenElement === wrap.current)
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  // polite announcement of play/pause (spec §6.9), only after the visitor started playback
  useEffect(() => { if (p.started) setAnnounce(p.playing ? t('player.playing') : t('player.paused')) }, [p.playing]) // eslint-disable-line react-hooks/exhaustive-deps

  const fullscreen = () => (document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen?.())

  useEffect(() => {
    if (!src || src.kind === 'youtube') return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const a = keyAction(e)
      if (!a || el.closest?.(EDITABLE)) return
      const inPlayer = !!wrap.current?.contains(el)
      if (a === 'toggle' && !inPlayer && el.closest?.('button, a, summary')) return // let Space press the focused control
      if ((a === 'volUp' || a === 'volDown') && !inPlayer) return // arrows keep scrolling the page
      e.preventDefault()
      const caps = p.lecture?.language_tracks.find((x) => x.captions)
      ;({
        toggle: p.toggle,
        back5: () => p.skip(-5), fwd5: () => p.skip(5), back10: () => p.skip(-10), fwd10: () => p.skip(10),
        volUp: () => p.setVolume(p.volume + 0.1), volDown: () => p.setVolume(p.volume - 0.1),
        captions: () => p.setCaptionLang(p.captionLang ? null : caps?.code ?? null),
        mute: p.toggleMute, fullscreen,
        faster: () => p.setRate(stepSpeed(p.rate, 1)), slower: () => p.setRate(stepSpeed(p.rate, -1)),
      })[a]()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  if (!l) return null
  const title = pick(l.title_ar, l.title_translations, lang)
  const audioOnly = src?.kind === 'audio'
  const sheikh = l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang) : null
  const canVideo = p.audioOnly && l.media.some((m) => m.type === 'video' && m.url)
  const hasAudio = l.media.some((m) => m.type === 'audio' && m.url)

  const frame = cx('relative w-full overflow-hidden bg-[#0B1917] text-on-scrim', fs ? 'h-full' : vertical ? 'aspect-[9/16]' : cx('aspect-video', audioOnly && 'min-h-[300px]'))

  if (src?.kind === 'youtube')
    return (
      <div className={frame}>
        <iframe
          className="absolute inset-0 size-full"
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(src.id)}?start=${Math.floor(p.current)}&cc_load_policy=${p.captionLang ? 1 : 0}`}
          title={title.text}
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      </div>
    )

  // Live ended (spec §6.10): a live lecture with no stream any more.
  if (l.kind === 'live' && !l.live && !src)
    return (
      <PosterState title={t('player.liveEnded')} example={l.is_example}>
        {null}
      </PosterState>
    )

  // Media missing (D6): arch placeholder + alternatives.
  if (!src)
    return (
      <PosterState title={t('player.unavailable')} example={l.is_example}>
        <Button variant="secondary" leadingIcon={TextSelect} onClick={onReadTranscript}>{t('player.readTranscript')}</Button>
      </PosterState>
    )

  const cue = p.cue && (
    <p
      lang={p.captionLang ?? undefined}
      dir="auto"
      className={cx('mx-auto line-clamp-2 w-fit max-w-[90%] whitespace-pre-line rounded-xs px-2 text-center', p.captionLang === 'ur' && 'font-urdu')}
      style={captionStyle(p.captionPrefs, p.captionLang)}
    >
      {p.cue}
    </p>
  )
  const top = p.captionPrefs.position === 'top'

  return (
    <div ref={wrap} className={frame} tabIndex={-1} aria-label={t('player.region')} role="region">
      <div ref={slot} className="absolute inset-0" />
      {audioOnly && (
        // «استماع فقط» stage (§6.3): deep green, arch outline, label + sheikh; the title and controls are drawn over it
        <div className="absolute inset-0 flex flex-col items-center justify-end gap-1 bg-[#0D604A] pb-[72px]">
          <svg viewBox="0 0 64 80" aria-hidden="true" className="absolute top-[16%] h-[44%] opacity-40">
            <path d="M4 78V34C4 16 20 4 32 2c12 2 28 14 28 32v44Z" fill="none" stroke="currentColor" strokeWidth="2.5" />
          </svg>
          <p className="flex items-center gap-1.5 text-label"><Icon icon={Headphones} size={18} />{t('player.audioOnly')}</p>
          {sheikh && <p lang={sheikh.lang} className="max-w-[80%] truncate text-caption opacity-80">{sheikh.text}</p>}
        </div>
      )}

      {!p.started ? (
        // poster-first: nothing beyond metadata loads before the visitor taps play (prompt §6.2)
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" style={{ background: 'var(--scrim-media)' }}>
          {l.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="absolute top-3 start-3" />}
          <button
            type="button"
            onClick={p.play}
            aria-label={t('player.play')}
            className="inline-flex size-16 items-center justify-center rounded-pill bg-primary text-on-primary dark:bg-saffron dark:text-on-saffron"
          >
            <Icon icon={Play} size={32} />
          </button>
          {p.current > 0 && (
            <p className="text-caption">{t('player.startsAt')} <bdi dir="ltr" className="tabular">{formatDuration(p.current)}</bdi></p>
          )}
        </div>
      ) : p.error ? (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[rgb(7_19_16/0.85)] p-4 text-center">
          <p className="text-body font-semibold">{t('player.error')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="saffron" leadingIcon={RotateCcw} onClick={p.retry}>{t('common.retry')}</Button>
            {!audioOnly && hasAudio && <Button variant="secondary" leadingIcon={Headphones} onClick={p.switchToAudio}>{t('player.listenAudio')}</Button>}
          </div>
        </div>
      ) : (
        <>
          {top && cue && <div className="pointer-events-none absolute inset-x-0 top-14 z-[1] px-4">{cue}</div>}
          <PlayerControls
            playing={p.playing}
            current={r ? Math.max(0, p.current - r.start) : p.current}
            duration={r ? r.end - r.start : p.duration || l.duration_seconds || 0}
            buffered={r ? Math.max(0, p.buffered - r.start) : p.buffered}
            chapters={r ? [] : l.chapters.map((c) => c.start_ms / 1000)}
            onPlayPause={p.toggle}
            onSeek={r ? (x) => p.seek(Math.min(r.end, r.start + x)) : p.seek}
            onSkip={r ? (d) => p.seek(Math.min(r.end, Math.max(r.start, p.current + d))) : p.skip}
            captions={!!p.captionLang}
            onCaptions={l.language_tracks.some((x) => x.captions) ? () => p.setCaptionLang(p.captionLang ? null : l.language_tracks.find((x) => x.captions)!.code) : undefined}
            onLanguage={onLanguage}
            speed={p.rate}
            onSpeed={p.setRate}
            onPip={!audioOnly && document.pictureInPictureEnabled ? () => void p.video?.requestPictureInPicture().catch(() => {}) : undefined}
            fullscreen={fs}
            onFullscreen={document.fullscreenEnabled ? fullscreen : undefined}
            overlay={!desktop || !p.playing}
            live={l.live ? { behind: p.behind, onGoLive: p.goLive } : undefined}
            buffering={buffering}
            top={
              <>
                <p lang={title.lang} className="min-w-0 flex-1 truncate px-2 text-body-sm font-semibold">{title.text}</p>
                {canVideo && (
                  <button type="button" onClick={() => p.setAudioOnly(false)} className="t-layer inline-flex min-h-touch shrink-0 items-center gap-1 rounded-pill bg-[rgb(0_0_0/0.6)] px-3 text-caption">
                    <Icon icon={Video} size={16} />{t('player.showVideo')}
                  </button>
                )}
                {p.ended && <span className="shrink-0 rounded-pill bg-[rgb(0_0_0/0.6)] px-2.5 py-1 text-caption">{t('player.ended')}</span>}
                {l.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
              </>
            }
            captionsSlot={!top ? cue || undefined : undefined}
          />
        </>
      )}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </div>
  )
}

function PosterState({ title, example, children }: { title: string; example: boolean; children: React.ReactNode }) {
  const { t } = useLang()
  return (
    <div className="arch-mask relative flex aspect-video w-full flex-col items-center justify-center gap-3 bg-surface-tint p-4 text-center">
      {example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} className="absolute top-[22%] start-4" />}
      <ArchIllustration size={72} />
      <p className="text-body font-semibold text-text-primary">{title}</p>
      {children}
    </div>
  )
}
