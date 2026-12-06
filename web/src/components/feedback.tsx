import type { ReactNode } from 'react'
import { CircleExclamationPoint } from 'lucide-react'
import { cx } from '../lib/cx'
import { ArchIllustration, Icon } from './Icon'

/** C-17 base skeleton block: sunken, 1.4s shimmer, static under reduced motion. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('t-skel rounded-sm', className)} />
}

const Lines = ({ widths }: { widths: string[] }) => (
  <div className="space-y-2">{widths.map((w, i) => <Skeleton key={i} className={cx('h-3.5', w)} />)}</div>
)

const SHAPES = {
  /** lecture card: media + 2 lines (70%, 40%) */
  card: () => (
    <div className="w-full space-y-3">
      <Skeleton className="arch-mask aspect-[260/164] w-full rounded-none" />
      <Lines widths={['w-[70%]', 'w-[40%]']} />
    </div>
  ),
  /** list row: thumb + 2 lines */
  row: () => (
    <div className="flex items-center gap-3 p-2">
      <Skeleton className="h-[72px] w-28 shrink-0 rounded-thumb" />
      <div className="flex-1"><Lines widths={['w-[70%]', 'w-[40%]']} /></div>
    </div>
  ),
  /** chat bubble: 3 lines */
  bubble: () => (
    <div className="max-w-[92%] space-y-2 rounded-lg bg-surface p-4 shadow-0">
      <Lines widths={['w-full', 'w-[90%]', 'w-[60%]']} />
    </div>
  ),
  /** KPI card: number + label */
  kpi: () => (
    <div className="space-y-3 rounded-lg bg-surface p-4 shadow-0">
      <Skeleton className="h-8 w-24" />
      <Skeleton className="h-3.5 w-32" />
    </div>
  ),
  /** table: rows of bars */
  table: () => (
    <div className="space-y-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex gap-4">
          <Skeleton className="h-4 flex-[3]" />
          <Skeleton className="h-4 flex-[2]" />
          <Skeleton className="h-4 flex-1" />
        </div>
      ))}
    </div>
  ),
}

/** C-17 Skeleton shaped like the content, announced once («جارٍ التحميل»). Gate with useDelayed(loading, 300). */
export function ContentSkeleton({ shape, count = 1, label = 'جارٍ التحميل', className }: {
  shape: keyof typeof SHAPES
  count?: number
  label?: string
  className?: string
}) {
  const S = SHAPES[shape]
  return (
    // relative: keeps the sr-only label inside horizontal scrollers
    <div role="status" className={cx('relative', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => <S key={i} />)}
    </div>
  )
}

type StateProps = { title: string; body?: ReactNode; action?: ReactNode; className?: string }

/** C-18 Empty state: arch-outline illustration, reason, one action. */
export function EmptyState({ title, body, action, className }: StateProps) {
  return (
    <div className={cx('mx-auto flex max-w-[360px] flex-col items-center gap-3 py-8 text-center', className)}>
      <ArchIllustration />
      <h2 className="text-h3">{title}</h2>
      {body && <p className="text-body-sm text-text-secondary">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

/** C-19 Error state: alert icon + title (never colour alone), explanation, retry. `refCode` for admin support. */
export function ErrorState({ title, body, action, refCode, refLabel = 'رمز المرجع', className }: StateProps & { refCode?: string; refLabel?: string }) {
  return (
    <div role="alert" className={cx('mx-auto flex max-w-[360px] flex-col items-center gap-3 py-8 text-center', className)}>
      <Icon icon={CircleExclamationPoint} size={32} className="text-error" />
      <h2 className="text-h3">{title}</h2>
      {body && <p className="text-body-sm text-text-secondary">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
      {refCode && (
        <p className="text-caption text-text-tertiary">
          {refLabel}: <bdi dir="ltr" className="font-mono">{refCode}</bdi>
        </p>
      )}
    </div>
  )
}
