import { Calendar, Cog } from 'lucide-react'
import { cx } from '../lib/cx'
import { Icon } from './Icon'

/** C-09 Live label: static 8px dot (never pulses) + «مباشر الآن». Only when a real live stream exists. */
export function LiveLabel({ label = 'مباشر الآن', className }: { label?: string; className?: string }) {
  return (
    <span className={cx('inline-flex h-7 items-center gap-1.5 rounded-pill bg-live-tint px-2.5 text-caption font-semibold text-live-text', className)}>
      <span aria-hidden="true" className="size-2 rounded-pill bg-live" />
      {label}
    </span>
  )
}

/** C-09 Next label: calendar + «الدرس القادم» + Hijri date/time (pass it pre-formatted). */
export function NextLabel({ when, label = 'الدرس القادم', className }: { when: string; label?: string; className?: string }) {
  return (
    <span className={cx('inline-flex min-h-7 items-center gap-1.5 rounded-pill bg-surface-saffron-tint px-2.5 text-caption font-semibold text-saffron-text', className)}>
      <Icon icon={Calendar} size={16} />
      {label}
      <span className="font-medium">· {when}</span>
    </span>
  )
}

/** C-10 «مثال» badge: dashed = "not real". Place it next to the datum it qualifies. */
export function ExampleBadge({ label = 'مثال', srLabel = 'بيانات توضيحية غير حقيقية', className }: { label?: string; srLabel?: string; className?: string }) {
  return (
    // role=img + label instead of an sr-only child: no absolute descendant to escape scroll containers
    <span role="img" aria-label={srLabel} className={cx('inline-flex h-6 shrink-0 items-center rounded-pill border border-dashed border-example bg-surface-saffron-tint px-2 text-caption font-semibold text-example', className)}>
      <span aria-hidden="true">{label}</span>
    </span>
  )
}

type Tone = 'neutral' | 'warning' | 'success' | 'info'
type Shape = 'hollow' | 'half' | 'filled-check' | 'square' | 'dash' | 'gear' | 'check-circle'

export type LectureStatus = 'draft' | 'review' | 'published' | 'archived'
export type TrackStatus = 'none' | 'machine' | 'review' | 'approved' | 'published'

const LECTURE: Record<LectureStatus, [string, Shape, Tone]> = {
  draft: ['مسودة', 'hollow', 'neutral'],
  review: ['قيد المراجعة', 'half', 'warning'],
  published: ['منشور', 'filled-check', 'success'],
  archived: ['مؤرشف', 'square', 'neutral'],
}
const TRACK: Record<TrackStatus, [string, Shape, Tone]> = {
  none: ['غير متوفرة', 'dash', 'neutral'],
  machine: ['آلية (مسودة)', 'gear', 'warning'],
  review: ['قيد المراجعة', 'half', 'warning'],
  approved: ['معتمدة', 'check-circle', 'success'],
  published: ['منشورة', 'filled-check', 'info'],
}
const TONE: Record<Tone, string> = {
  neutral: 'bg-surface-sunken text-text-secondary',
  warning: 'bg-warning-tint text-warning',
  success: 'bg-success-tint text-success',
  info: 'bg-info-tint text-info',
}
const TINT: Record<Tone, string> = {
  neutral: 'var(--color-surface-sunken)', warning: 'var(--color-warning-tint)', success: 'var(--color-success-tint)', info: 'var(--color-info-tint)',
}

function StatusShape({ shape, tint }: { shape: Shape; tint: string }) {
  if (shape === 'gear') return <Icon icon={Cog} size={14} />
  const check = <path d="M4.8 8.2l2.2 2.2 4.2-4.6" fill="none" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
  return (
    <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" focusable="false" stroke="currentColor" fill="none" strokeWidth={1.75} className="shrink-0">
      {shape === 'hollow' && <circle cx={8} cy={8} r={6} />}
      {shape === 'half' && <><circle cx={8} cy={8} r={6} /><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" stroke="none" /></>}
      {shape === 'filled-check' && <><circle cx={8} cy={8} r={6.5} fill="currentColor" stroke="none" /><g stroke={tint}>{check}</g></>}
      {shape === 'check-circle' && <><circle cx={8} cy={8} r={6} />{check}</>}
      {shape === 'square' && <rect x={3} y={3} width={10} height={10} rx={1.5} fill="currentColor" stroke="none" />}
      {shape === 'dash' && <path d="M3.5 8h9" strokeLinecap="round" />}
    </svg>
  )
}

/** C-11 Status badge: colour + shape + label (never colour alone). */
export function StatusBadge(props: ({ kind: 'lecture'; status: LectureStatus } | { kind: 'track'; status: TrackStatus }) & { label?: string; className?: string }) {
  const [text, shape, tone] = props.kind === 'lecture' ? LECTURE[props.status] : TRACK[props.status]
  return (
    <span className={cx('inline-flex h-[26px] shrink-0 items-center gap-1 rounded-xs px-2 text-caption', TONE[tone], props.className)}>
      <StatusShape shape={shape} tint={TINT[tone]} />
      {props.label ?? text}
    </span>
  )
}
