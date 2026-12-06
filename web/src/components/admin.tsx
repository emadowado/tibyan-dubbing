import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Check, CircleCheck, CircleExclamationPoint, Upload } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatNumber, localDigits, type UiLang } from '../lib/format'
import { StatusBadge, type TrackStatus } from './badges'
import { Button } from './Button'
import { Icon } from './Icon'

/* ── C-27 Pipeline stepper ─────────────────────────────────────────────── */

export const PIPELINE_STEPS = ['البيانات', 'الوسائط', 'النص المفرّغ', 'الزبدة', 'اللغات', 'المراجعة', 'النشر'] as const
export type StepState = 'done' | 'current' | 'upcoming'
export type PipelineStep = { label: string; state: StepState; badge?: ReactNode; hint?: string }

/** C-27 Pipeline stepper (admin lecture): vertical on mobile, horizontal from 1024px. Markers: done = success fill +
 *  check, current = primary ring + number, upcoming = border-strong ring + number. Connectors 2px. */
export function PipelineStepper({ steps, label = 'مراحل إعداد المحاضرة', lang = 'ar' }: { steps: PipelineStep[]; label?: string; lang?: UiLang }) {
  return (
    <ol aria-label={label} className="flex flex-col xl:flex-row">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === 'current' ? 'step' : undefined} className="relative flex flex-1 gap-3 pb-6 xl:flex-col xl:pb-0 xl:pe-3">
          {i < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={cx(
                'absolute start-[13px] top-8 bottom-1 w-0.5 xl:start-9 xl:end-1 xl:top-[13px] xl:bottom-auto xl:h-0.5 xl:w-auto',
                s.state === 'done' ? 'bg-success' : 'bg-border-strong',
              )}
            />
          )}
          <span
            aria-hidden="true"
            className={cx(
              'tabular relative inline-flex size-7 shrink-0 items-center justify-center rounded-pill text-caption font-semibold',
              s.state === 'done' && 'bg-success text-canvas',
              s.state === 'current' && 'border-2 border-primary bg-surface text-link',
              s.state === 'upcoming' && 'border-2 border-border-strong bg-surface text-text-secondary',
            )}
          >
            {s.state === 'done' ? <Icon icon={Check} size={16} strokeWidth={3} /> : localDigits(i + 1, lang)}
          </span>
          <div className="min-w-0 space-y-1">
            <p className={cx('text-body-sm', s.state === 'current' ? 'font-semibold' : 'text-text-secondary')}>
              {s.label}
              <span className="sr-only"> — {{ done: 'مكتملة', current: 'المرحلة الحالية', upcoming: 'لم تبدأ' }[s.state]}</span>
            </p>
            {s.badge}
            {s.hint && <p className="text-caption text-text-tertiary">{s.hint}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

/* ── C-28 Upload dropzone ──────────────────────────────────────────────── */

export type UploadState =
  | { status: 'idle' }
  | { status: 'uploading' | 'paused'; fileName: string; progress: number }
  | { status: 'error'; fileName: string; message: string }
  | { status: 'done'; fileName: string; sizeLabel: string }

/** C-28 Upload dropzone: drag & drop or «اختيار ملف»; progress with pause / resume / cancel; resume after error.
 *  `constraints` must state the real backend limits (e.g. «فيديو MP4 حتى ٢ جيجابايت»). The upload itself is the caller's. */
const DROP_AR = { drop: 'اسحب الملف هنا أو اختر ملفاً', choose: 'اختيار ملف', retry: 'إعادة المحاولة', failed: 'تعذّر رفع', done: 'اكتمل الرفع' }

export function UploadDropzone({ state, onFiles, constraints, accept, onPause, onResume, onCancel, lang = 'ar', labels }: {
  state: UploadState
  onFiles: (files: FileList) => void
  constraints: string
  accept?: string
  onPause?: () => void
  onResume?: () => void
  onCancel?: () => void
  lang?: UiLang
  labels?: Partial<typeof DROP_AR>
}) {
  const L = { ...DROP_AR, ...labels }
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const drag = (on: boolean) => (e: DragEvent) => { e.preventDefault(); setOver(on) }

  if (state.status === 'done')
    return (
      <div className="flex min-h-touch items-center gap-3 rounded-lg border border-border-subtle bg-surface p-4">
        <Icon icon={CircleCheck} className="text-success" />
        <bdi className="min-w-0 flex-1 truncate text-body-sm font-medium">{state.fileName}</bdi>
        <span className="text-caption text-text-tertiary">{state.sizeLabel}</span>
        <span className="sr-only" role="status">{L.done}</span>
      </div>
    )

  const busy = state.status === 'uploading' || state.status === 'paused'
  const error = state.status === 'error'
  return (
    <div
      onDragEnter={drag(true)}
      onDragOver={drag(true)}
      onDragLeave={drag(false)}
      onDrop={(e) => { drag(false)(e); if (!busy && e.dataTransfer.files.length) onFiles(e.dataTransfer.files) }}
      className={cx(
        'flex min-h-40 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors duration-fast',
        over ? 'border-primary bg-primary-soft' : error ? 'border-error bg-error-tint' : 'border-border-strong bg-surface',
      )}
    >
      {busy ? (
        <div className="w-full max-w-md space-y-2 text-start">
          <div className="flex items-baseline gap-2">
            <bdi className="min-w-0 flex-1 truncate text-body-sm font-medium">{state.fileName}</bdi>
            <span className="tabular text-caption text-text-secondary">{formatNumber(Math.round(state.progress), lang)}٪</span>
          </div>
          <div
            role="progressbar"
            aria-label={`رفع ${state.fileName}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(state.progress)}
            aria-valuetext={state.status === 'paused' ? 'متوقف مؤقتاً' : undefined}
            className="h-1.5 overflow-hidden rounded-pill bg-surface-sunken"
          >
            <div className={cx('h-full rounded-pill transition-[width] duration-base', state.status === 'paused' ? 'bg-text-tertiary' : 'bg-primary')} style={{ width: `${state.progress}%` }} />
          </div>
          <div className="flex flex-wrap gap-2">
            {state.status === 'paused'
              ? onResume && <Button size="sm" variant="secondary" onClick={onResume}>استئناف</Button>
              : onPause && <Button size="sm" variant="secondary" onClick={onPause}>إيقاف مؤقت</Button>}
            {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>إلغاء</Button>}
          </div>
        </div>
      ) : (
        <>
          <Icon icon={error ? CircleExclamationPoint : Upload} size={32} className={error ? 'text-error' : 'text-text-secondary'} />
          {error ? (
            <p role="alert" className="text-body-sm">
              {L.failed} <bdi className="font-medium">{state.fileName}</bdi>: {state.message}
            </p>
          ) : (
            <p className="text-body-sm">{L.drop}</p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {error && onResume && <Button onClick={onResume}>{L.retry}</Button>}
            <Button variant={error ? 'secondary' : 'primary'} onClick={() => input.current?.click()}>{L.choose}</Button>
          </div>
          <p className="text-caption text-text-tertiary">{constraints}</p>
          <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => e.target.files?.length && onFiles(e.target.files)} />
        </>
      )}
    </div>
  )
}

/* ── C-30 Language track row ───────────────────────────────────────────── */

/** Raw diarisation ids → friendly labels. Never show `spk:0` (spec C-30). */
export const SPEAKER_LABELS: Record<string, string> = { 'spk:0': 'الشيخ', 'spk:1': 'المترجم', 'spk:2': 'السائل' }
export const speakerLabel = (raw: string, map: Record<string, string> = SPEAKER_LABELS, lang: UiLang = 'ar') =>
  map[raw] ?? `متحدث ${formatNumber((Number(raw.replace(/\D/g, '')) || 0) + 1, lang)}`

export type LanguageTrack = {
  /** BCP-47 code, unique per lecture */
  code: string
  native: string
  transcript: TrackStatus
  captions: TrackStatus
  translation: TrackStatus
  dubbing: TrackStatus
  reviewer?: string
  overall: TrackStatus
  /** raw speaker ids from the transcript; shown with friendly labels */
  speakers?: string[]
}

export const TRACK_COLUMNS = ['اللغة', 'التفريغ العربي', 'الترجمة النصية', 'الترجمة', 'الدبلجة', 'المراجِع', 'الحالة', 'الإجراءات']

/** C-30 One row per lecture × language. Use inside <LanguageTrackTable>, which guarantees one row per language. */
export function LanguageTrackRow({ track: t, actions }: { track: LanguageTrack; actions?: ReactNode }) {
  const dir = ['ar', 'ur', 'fa', 'he'].includes(t.code.split('-')[0]) ? 'rtl' : 'ltr'
  return (
    <tr className="h-12 border-b border-border-subtle bg-surface">
      <th scope="row" className="px-4 text-start font-normal">
        <span lang={t.code} dir={dir} className="block text-body-sm font-medium">{t.native}</span>
        <bdi dir="ltr" className="text-caption uppercase text-text-tertiary">{t.code}</bdi>
        {!!t.speakers?.length && <span className="block text-caption text-text-tertiary">المتحدثون: {t.speakers.map((s) => speakerLabel(s)).join('، ')}</span>}
      </th>
      {[t.transcript, t.captions, t.translation, t.dubbing].map((s, i) => <td key={i} className="px-4"><StatusBadge kind="track" status={s} /></td>)}
      <td className="px-4 text-body-sm">{t.reviewer ?? <span className="text-text-tertiary">—</span>}</td>
      <td className="px-4"><StatusBadge kind="track" status={t.overall} /></td>
      <td className="px-2"><div className="flex gap-1">{actions}</div></td>
    </tr>
  )
}

/** C-30 container: dedupes by language code (never two rows for one language); horizontal scroll on small screens. */
export function LanguageTrackTable({ tracks, caption, actions }: { tracks: LanguageTrack[]; caption: string; actions?: (t: LanguageTrack) => ReactNode }) {
  const seen = new Set<string>()
  const unique = tracks.filter((t) => !seen.has(t.code) && !!seen.add(t.code))
  if (import.meta.env.DEV && unique.length !== tracks.length) console.warn('LanguageTrackTable: duplicate language rows dropped — merge versions into one row')
  return (
    <div className="overflow-x-auto rounded-md border border-border-subtle" role="group" aria-label={caption} tabIndex={0}>
      <table className="w-full min-w-[960px] border-collapse text-admin-table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="h-11 bg-surface-sunken">
            {TRACK_COLUMNS.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-4 text-start text-caption font-semibold text-text-secondary">{h}</th>)}
          </tr>
        </thead>
        <tbody>{unique.map((t) => <LanguageTrackRow key={t.code} track={t} actions={actions?.(t)} />)}</tbody>
      </table>
    </div>
  )
}
