import { useState, type ReactNode } from 'react'
import { ChevronDown, CircleExclamationPoint, Copy, Flag, Info, Lock, Share2, ThumbsDown, ThumbsUp, TriangleAlert } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatNumber, type UiLang } from '../lib/format'
import { Button } from './Button'
import { CitationChip, type Citation } from './citations'
import { Icon, MaajimMark } from './Icon'

/** Default (Arabic) labels of C-32/C-33; pass translated ones from i18n. */
export type MaajemLabels = {
  you: string; name: string; typing: string; slow: string; uncited: string; moreSources: (n: string) => string; retry: string
  copy: string; share: string; helpful: string; notHelpful: string; report: string
}
export const MAAJEM_AR: MaajemLabels = {
  you: 'أنت', name: 'معاجم', typing: 'معاجم يكتب…', slow: 'يستغرق الرد وقتاً أطول من المعتاد…', uncited: 'لم يُرفق مصدر لهذه الإجابة.',
  moreSources: (n) => `+${n} مصادر`, retry: 'إعادة المحاولة', copy: 'نسخ', share: 'مشاركة', helpful: 'مفيد', notHelpful: 'غير مفيد', report: 'إبلاغ عن خطأ',
}

/** C-32 User bubble: primary-soft (tint in dark), inline-end bottom corner 6, max 80%. */
export function UserBubble({ children, you = MAAJEM_AR.you }: { children: ReactNode; you?: string }) {
  return (
    <div className="max-w-[80%] self-end whitespace-pre-wrap break-words rounded-lg rounded-ee-[6px] bg-primary-soft px-4 py-3 text-body-lg text-text-primary dark:bg-surface-tint">
      <span className="sr-only">{you}: </span>
      {children}
    </div>
  )
}

/** C-32 Typing indicator: three 8px dots, sequential opacity 1.2s; static «…» under reduced motion. */
export function TypingIndicator({ slow, labels }: { slow?: boolean; labels?: Partial<MaajemLabels> }) {
  const L = { ...MAAJEM_AR, ...labels }
  return (
    <div role="status" className="space-y-1">
      <span className="sr-only">{L.typing}</span>
      <span aria-hidden="true" className="t-dots inline-flex gap-1 py-2 reduced:hidden">
        {[0, 1, 2].map((i) => <span key={i} className="size-2 rounded-pill bg-primary" />)}
      </span>
      <span aria-hidden="true" className="hidden text-body-lg text-text-secondary reduced:inline">…</span>
      {slow && <p className="text-caption text-text-tertiary">{L.slow}</p>}
    </div>
  )
}

export type AssistantKind = 'answer' | 'streaming' | 'not_found' | 'refusal' | 'referral' | 'error'

/** C-32 Assistant bubble (spec §5.4–5.6): answer text, ≤3 citation chips («+N مصادر» for the rest), actions row,
 *  disclaimer. An answer with no citations gets the warning line (spec §5.11). Errors are honest: icon + text + retry,
 *  never a canned religious answer. */
export function AssistantBubble({ kind = 'answer', children, citations = [], disclaimer, feedback, onCopy, onShare, onHelpful, onNotHelpful, onReport, onRetry, lang = 'ar', labels, slow, cited = kind === 'answer', citationLabel, excerptLabel, footer }: {
  kind?: AssistantKind
  /** server text (sanitised Markdown rendered by the caller); empty while streaming shows the typing dots */
  children?: ReactNode
  citations?: Citation[]
  disclaimer?: string
  feedback?: 'up' | 'down'
  onCopy?: () => void
  onShare?: () => void
  onHelpful?: () => void
  onNotHelpful?: () => void
  onReport?: () => void
  onRetry?: () => void
  lang?: UiLang
  labels?: Partial<MaajemLabels>
  /** streaming: no first token after 10s */
  slow?: boolean
  /** a substantive lesson answer: no citations → warning line (spec §5.11) */
  cited?: boolean
  citationLabel?: string
  excerptLabel?: string
  /** extra content under the citations (source cards, quiz, suggestions) */
  footer?: ReactNode
}) {
  const L = { ...MAAJEM_AR, ...labels }
  const [all, setAll] = useState(false)
  const shown = all ? citations : citations.slice(0, 3)
  const more = citations.length - 3
  const lead = { error: [CircleExclamationPoint, 'text-error'], referral: [Info, 'text-info'], refusal: [Info, 'text-text-secondary'] }[kind as 'error'] as [typeof Info, string] | undefined
  const actions = [
    [onCopy, Copy, L.copy, undefined], [onShare, Share2, L.share, undefined],
    [onHelpful, ThumbsUp, L.helpful, feedback === 'up'], [onNotHelpful, ThumbsDown, L.notHelpful, feedback === 'down'], [onReport, Flag, L.report, undefined],
  ] as const

  return (
    <div
      aria-busy={kind === 'streaming' || undefined}
      className={cx('max-w-[92%] self-start rounded-lg rounded-es-[6px] border bg-surface px-4 py-3', kind === 'error' ? 'border-error' : 'border-border-subtle')}
    >
      <p className="mb-1 flex items-center gap-1.5 text-caption font-semibold text-text-secondary">
        <MaajimMark size={16} aria-hidden="true" className="text-link" />
        {L.name}
      </p>
      {kind === 'streaming' && !children ? (
        <TypingIndicator slow={slow} labels={L} />
      ) : (
        <div className={cx('text-body-lg', lead && 'flex gap-2')}>
          {lead && <Icon icon={lead[0]} className={cx('mt-1', lead[1])} />}
          <div className="min-w-0 flex-1 space-y-2">{children}</div>
        </div>
      )}
      {cited && kind !== 'streaming' && citations.length === 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-caption text-warning">
          <Icon icon={TriangleAlert} size={16} />
          {L.uncited}
        </p>
      )}
      {citations.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-2">
          {shown.map((c) => <CitationChip key={`${c.lectureId}-${c.start}`} citation={c} lang={lang} label={citationLabel} excerptLabel={excerptLabel} />)}
          {more > 0 && !all && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>{L.moreSources(formatNumber(more, lang))}</Button>}
        </div>
      )}
      {footer}
      {kind === 'error' && onRetry && <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry}>{L.retry}</Button>}
      {kind !== 'streaming' && kind !== 'error' && actions.some(([fn]) => fn) && (
        <div className="mt-2 flex flex-wrap gap-x-1 border-t border-border-subtle pt-1">
          {actions.map(([fn, icon, label, pressed]) => fn && (
            <Button key={label} size="sm" variant="ghost" leadingIcon={icon} aria-pressed={pressed} onClick={fn} className={pressed ? '[&_svg]:fill-current' : undefined}>{label}</Button>
          ))}
        </div>
      )}
      {disclaimer && <p className="mt-2 text-caption text-text-tertiary">{disclaimer}</p>}
    </div>
  )
}

/** C-33 Scope chip: «النطاق: كل الدروس» / «النطاق: درس [العنوان]». Locked after the first message (lock + tooltip). */
export type ScopeLabels = { prefix: string; all: string; lesson: string; locked: string }
const SCOPE_AR: ScopeLabels = { prefix: 'النطاق', all: 'كل الدروس', lesson: 'درس', locked: 'النطاق ثابت لهذه المحادثة. ابدأ محادثة جديدة لتغييره.' }

export function ScopeChip({ lectureTitle, locked, onClick, labels }: { lectureTitle?: string; locked?: boolean; onClick?: () => void; labels?: Partial<ScopeLabels> }) {
  const L = { ...SCOPE_AR, ...labels }
  const why = L.locked
  return (
    <button
      type="button"
      aria-disabled={locked || undefined}
      aria-haspopup={locked ? undefined : 'dialog'}
      data-tip={locked ? why : undefined}
      onClick={locked ? undefined : onClick}
      className={cx('t-hit group inline-flex min-h-touch max-w-full items-center', locked && 't-tip cursor-default')}
    >
      <span className="t-visual t-layer inline-flex h-8 min-w-0 items-center gap-1.5 rounded-pill bg-surface-tint px-3 text-caption font-medium text-link">
        {locked && <Icon icon={Lock} size={14} />}
        <span className="truncate">{L.prefix}: {lectureTitle ? <>{L.lesson} <bdi>{lectureTitle}</bdi></> : L.all}</span>
        {!locked && <Icon icon={ChevronDown} size={16} />}
        {locked && <span className="sr-only"> — {why}</span>}
      </span>
    </button>
  )
}
