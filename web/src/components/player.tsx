import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import {
  Captions, CircleAlert, Clock, Globe, Headphones, Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, RotateCw, X, Check,
} from 'lucide-react'
import { cx } from '../lib/cx'
import { formatDuration } from '../lib/format'
import { LogoSymbol } from './brand/Logo'
import { ExampleBadge, LiveLabel } from './badges'
import { Button } from './Button'
import { Icon, Spinner } from './Icon'
import { useLang } from '../i18n'
import { SPEEDS } from '../player/keys'

/* ──────────────────────────────────────────────────────────────────────────
   C-22 Floating elements policy (spec C-22, prompt §5.3)
   The mini player is the ONLY persistent floater (z-miniplayer). There is no floating voice mic
   (voice input is an optional mic inside the معاجم composer) and no sign-language PiP (sign language
   is a player language option «لغة الإشارة» only when a real interpreter track exists).
   Anything else that floats is transient and dismissible: toast, sheet, dialog, popover.
   ────────────────────────────────────────────────────────────────────────── */

const media = 't-media text-on-scrim'
/** 44px round control on dark media (player chrome). */
function MediaButton({ label, icon, onClick, pressed, size = 44, iconSize = 24, className, children }: {
  label: string
  icon?: typeof Play
  onClick?: () => void
  pressed?: boolean
  size?: 44 | 48 | 64
  iconSize?: number
  className?: string
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        'relative inline-flex shrink-0 items-center justify-center rounded-pill transition-colors duration-fast hover:bg-[rgb(255_255_255/0.12)] active:bg-[rgb(255_255_255/0.2)]',
        { 44: 'size-11', 48: 'size-12', 64: 'size-16' }[size],
        className,
      )}
    >
      {icon && <Icon icon={icon} size={iconSize} filled={pressed} />}
      {children}
      {pressed && <span aria-hidden="true" className="absolute bottom-1 h-0.5 w-4 rounded-pill bg-current" />}
    </button>
  )
}

export type MiniPlayerProps = {
  title: string
  sheikh: string
  thumb?: string
  playing: boolean
  /** 0–1 */
  progress: number
  onToggle: () => void
  onClose: () => void
  /** tap on the body: open the lecture page (container transform is the route transition, M4) */
  onExpand: () => void
  example?: boolean
  /** «استماع فقط» when only the audio plays */
  audioLabel?: string
  /** 'fixed' in the app (docks above the tab bar, sets --toast-offset); 'static' for previews */
  position?: 'fixed' | 'static'
}

/** C-20 Mini player: the only persistent floater. Docked above the bottom tab bar (<1024) or a 400×72 card at the
 *  bottom inline-end (≥1024). 2px progress line (always LTR), body expands, swipe down or × dismisses. */
export function MiniPlayer({ title, sheikh, thumb, playing, progress, onToggle, onClose, onExpand, example, audioLabel, position = 'fixed' }: MiniPlayerProps) {
  const { t } = useLang()
  const fixed = position === 'fixed'
  const startY = useRef<number | null>(null)

  // Toasts sit above the tab bar + this player while it is docked (C-15 reads --toast-offset), and above the
  // desktop card (--toast-offset-xl). Media Session (lock-screen controls) belongs to the player engine.
  useEffect(() => {
    if (!fixed) return
    const s = document.documentElement.style
    s.setProperty('--toast-offset', 'calc(var(--tabbar-h) + var(--miniplayer-h))')
    s.setProperty('--toast-offset-xl', 'calc(var(--miniplayer-h) + 12px)')
    return () => { s.removeProperty('--toast-offset'); s.removeProperty('--toast-offset-xl') }
  }, [fixed])

  // Swipe down to dismiss (touch only); the close button is always there too.
  const onPointerDown = (e: PointerEvent) => { if (e.pointerType === 'touch') startY.current = e.clientY }
  const onPointerUp = (e: PointerEvent) => {
    if (startY.current !== null && e.clientY - startY.current > 48) onClose()
    startY.current = null
  }

  return (
    <aside
      aria-label={t('player.mini')}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      className={cx(
        't-enter flex h-miniplayer touch-pan-x flex-col overflow-hidden bg-surface-raised shadow-2',
        fixed
          ? 'fixed start-0 end-0 bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))] z-miniplayer xl:start-auto xl:end-6 xl:bottom-6 xl:w-[400px] xl:rounded-lg'
          : 'relative w-full rounded-md',
      )}
    >
      <div dir="ltr" aria-hidden="true" className="h-0.5 shrink-0 bg-border-subtle">
        <div className="h-full bg-primary" style={{ width: `${Math.min(1, Math.max(0, progress)) * 100}%` }} />
      </div>
      <div className="flex min-h-0 flex-1 items-center gap-1 ps-2 pe-1">
        <button type="button" onClick={onExpand} className="t-layer flex min-h-touch min-w-0 flex-1 items-center gap-3 rounded-sm p-1 text-start">
          <span className="relative size-12 shrink-0 overflow-hidden rounded-sm bg-surface-tint">
            {thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center opacity-60"><LogoSymbol height={28} /></span>}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className="truncate text-[0.9375rem] font-medium leading-snug">{title}</span>
              {example && <ExampleBadge />}
            </span>
            <span className="flex items-center gap-1.5 text-caption text-text-tertiary">
              <span className="truncate">{sheikh}</span>
              {audioLabel && <span className="inline-flex shrink-0 items-center gap-1 text-text-secondary"><Icon icon={Headphones} size={14} />{audioLabel}</span>}
            </span>
          </span>
        </button>
        <button type="button" onClick={onToggle} aria-label={playing ? t('player.pause') : t('player.play')} className="t-layer inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-link">
          <Icon icon={playing ? Pause : Play} />
        </button>
        <button type="button" onClick={onClose} aria-label={t('player.closeMini')} className="t-layer inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-text-secondary">
          <Icon icon={X} />
        </button>
      </div>
    </aside>
  )
}



export type PlayerControlsProps = {
  playing: boolean
  /** seconds */
  current: number
  duration: number
  /** seconds buffered ahead of 0 */
  buffered?: number
  /** chapter start times in seconds (drawn as 3px gaps) */
  chapters?: number[]
  onPlayPause: () => void
  onSeek: (seconds: number) => void
  /** −15 / +15 */
  onSkip: (delta: number) => void
  captions?: boolean
  onCaptions?: () => void
  onLanguage?: () => void
  speed?: number
  onSpeed?: (speed: number) => void
  /** only when the browser supports PiP */
  onPip?: () => void
  fullscreen?: boolean
  onFullscreen?: () => void
  /** mobile centre overlay (−15 · play 64 · +15) */
  overlay?: boolean
  /** live: seconds behind the live edge; «العودة للمباشر» when > 30 */
  live?: { behind: number; onGoLive: () => void }
  buffering?: boolean
  /** top row: back · title · «استماع فقط» (M4 passes it in) */
  top?: ReactNode
  /** captions/transcript layer: pushed up 64px while the bar is visible */
  captionsSlot?: ReactNode
}

/** C-21 Player controls (spec §6.1): presentational chrome over the video. The media engine is M4.
 *  Scrubber is a native range in dir="ltr" (time runs left → right in RTL and LTR); auto-hides after 3s while
 *  playing, never while paused or while focus is inside. */
export function PlayerControls(p: PlayerControlsProps) {
  const { t } = useLang()
  const { playing, current, duration, buffered = 0, chapters = [], overlay, live } = p
  const [shown, setShown] = useState(true)
  const [focusIn, setFocusIn] = useState(false)
  const [poke, setPoke] = useState(0)

  useEffect(() => {
    setShown(true)
    if (!playing || focusIn) return
    const t = setTimeout(() => setShown(false), 3000)
    return () => clearTimeout(t)
  }, [playing, focusIn, poke])

  const pct = (s: number) => `${duration ? (Math.min(s, duration) / duration) * 100 : 0}%`
  const time = `${formatDuration(current)} / ${formatDuration(duration)}`
  const nextSpeed = () => p.onSpeed?.(SPEEDS[(SPEEDS.indexOf(p.speed ?? 1) + 1) % SPEEDS.length])

  return (
    <div
      className={cx(media, 'absolute inset-0 flex flex-col justify-end')}
      onPointerMove={() => setPoke((n) => n + 1)}
      onPointerDown={() => setPoke((n) => n + 1)}
      onFocus={() => setFocusIn(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setFocusIn(false) }}
    >
      {p.buffering && <Spinner size={48} className="absolute inset-0 m-auto" />}

      <div className={cx('transition-opacity duration-base', shown ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        {p.top && <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-[rgb(7_19_16/0.7)] p-2">{p.top}</div>}
        {live && <LiveLabel label={t('player.live')} className="absolute top-3 start-3" />}
        {overlay && !p.buffering && (
          // dir=ltr: −15 sits on the backward side of the LTR timeline in both directions (spec §6.9)
          <div dir="ltr" className="absolute inset-0 m-auto flex h-16 items-center justify-center gap-6">
            <MediaButton label={t('player.back15')} icon={RotateCcw} size={48} iconSize={28} onClick={() => p.onSkip(-15)} />
            <button
              type="button"
              aria-label={playing ? t('player.pause') : t('player.play')}
              onClick={p.onPlayPause}
              className="inline-flex size-16 items-center justify-center rounded-pill bg-primary text-on-primary dark:bg-saffron dark:text-on-saffron"
            >
              <Icon icon={playing ? Pause : Play} size={32} />
            </button>
            <MediaButton label={t('player.fwd15')} icon={RotateCw} size={48} iconSize={28} onClick={() => p.onSkip(15)} />
          </div>
        )}
      </div>

      {/* captions sit above the bar while it is visible so the controls never cover them */}
      {p.captionsSlot && <div className={cx('pointer-events-none px-4 pb-4 transition-transform duration-base', shown && '-translate-y-[5.5rem]')}>{p.captionsSlot}</div>}

      <div
        role="group"
        aria-label={t('player.controls')}
        className={cx('absolute inset-x-0 bottom-0 transition-opacity duration-base', shown ? 'opacity-100' : 'opacity-0')}
        style={{ background: 'var(--scrim-media)' }}
      >
        <div dir="ltr" className="relative px-3">
          <input
            type="range"
            className="t-scrub block"
            min={0}
            max={Math.max(1, duration)}
            step={1}
            value={Math.min(current, duration)}
            onChange={(e) => p.onSeek(Number(e.target.value))}
            aria-label={t('player.position')}
            aria-valuetext={t('player.positionOf', { a: formatDuration(current), b: formatDuration(duration) })}
            style={{ '--played': pct(current), '--buffered': pct(Math.max(buffered, current)) } as CSSProperties}
          />
          {chapters.filter((c) => c > 0 && c < duration).map((c) => (
            // chapter marker = a 3px gap in the track
            <span key={c} aria-hidden="true" className="pointer-events-none absolute top-[9px] h-1.5 w-[3px] bg-[rgb(7_19_16)]" style={{ left: `calc(12px + (100% - 24px) * ${c / duration})` }} />
          ))}
        </div>
        {/* narrow non-overlay bars drop speed + PiP so nothing clips (the settings menu holds speed in M4) */}
        <div className="flex h-16 items-center gap-1 px-2">
          {!overlay && (
            <div dir="ltr" className="flex">
              <MediaButton label={t('player.back15')} icon={RotateCcw} onClick={() => p.onSkip(-15)} />
              <MediaButton label={playing ? t('player.pause') : t('player.play')} icon={playing ? Pause : Play} onClick={p.onPlayPause} />
              <MediaButton label={t('player.fwd15')} icon={RotateCw} onClick={() => p.onSkip(15)} />
            </div>
          )}
          <bdi dir="ltr" className="tabular whitespace-nowrap px-1 text-caption">{time}</bdi>
          {live && live.behind > 30 && <Button size="sm" variant="tonal" onClick={live.onGoLive}>{t('player.goLive')}</Button>}
          <span className="flex-1" />
          {p.onCaptions && <MediaButton label={t('player.captions')} icon={Captions} pressed={!!p.captions} onClick={p.onCaptions} />}
          {p.onLanguage && <MediaButton label={t('player.language')} icon={Globe} onClick={p.onLanguage} />}
          {p.onSpeed && (
            <MediaButton label={t('player.speed', { s: p.speed ?? 1 })} onClick={nextSpeed} className={overlay ? undefined : 'max-md:hidden'}>
              <bdi dir="ltr" className="tabular text-caption font-semibold">{p.speed ?? 1}×</bdi>
            </MediaButton>
          )}
          {p.onPip && <MediaButton label={t('player.pip')} icon={PictureInPicture2} onClick={p.onPip} className={overlay ? undefined : 'max-md:hidden'} />}
          {p.onFullscreen && <MediaButton label={p.fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')} icon={p.fullscreen ? Minimize : Maximize} onClick={p.onFullscreen} />}
        </div>
      </div>
    </div>
  )
}

export type TranslationState = 'sync' | 'delayed' | 'interrupted' | 'reconnecting'

/** Live translation status pill (spec §6.7), top inline-end of the player, only while translation is active.
 *  `delayLabel` is the real measured delay, pre-formatted («تأخر الترجمة ٤ ثوانٍ»). */
export function TranslationStatus({ state, delayLabel, onReconnect, className }: {
  state: TranslationState
  delayLabel?: string
  onReconnect?: () => void
  className?: string
}) {
  const [tone, icon, text] = {
    sync: ['bg-success-tint text-success', <Icon icon={Check} size={16} />, 'الترجمة متزامنة'],
    delayed: ['bg-warning-tint text-warning', <Icon icon={Clock} size={16} />, delayLabel ?? 'تأخر الترجمة'],
    interrupted: ['bg-error-tint text-error', <Icon icon={CircleAlert} size={16} />, 'انقطعت الترجمة'],
    reconnecting: ['bg-info-tint text-info', <Spinner size={16} />, 'جارٍ إعادة الاتصال…'],
  }[state] as [string, ReactNode, string]
  return (
    <span role="status" className={cx('inline-flex items-center gap-1', className)}>
      <span className={cx('inline-flex h-7 items-center gap-1.5 rounded-pill px-2.5 text-caption font-semibold', tone)}>
        {icon}
        {text}
      </span>
      {state === 'interrupted' && onReconnect && <Button size="sm" variant="tonal" onClick={onReconnect}>إعادة الاتصال</Button>}
    </span>
  )
}
