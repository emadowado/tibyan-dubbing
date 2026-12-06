import { useEffect, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, ContentSkeleton, ErrorState, ExampleBadge, StatusBadge, type LectureStatus, type TrackStatus } from '../components'
import { formatDateParts, formatDuration, formatNumber } from '../lib/format'
export { fmtTs, parseTs } from './logic'
import { AdminError, useAuth, type Cap } from './api'
import { useAT, type AKey } from './i18n'

/** Page title «… · بوابة الإدارة · تبيان» + h1 + actions. */
export function Page({ title, actions, children, wide }: { title: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  const { t } = useAT()
  useEffect(() => { document.title = `${title} · ${t('portal')} · ${t('app')}` }, [title, t])
  return (
    <div className={wide ? 'space-y-6' : 'mx-auto max-w-[1200px] space-y-6'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-h2">{title}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

/** A-12 «غير مصرّح»: never a silent redirect. */
export function Unauthorized() {
  const { t } = useAT()
  const nav = useNavigate()
  const { signOut } = useAuth()
  useEffect(() => { document.title = `${t('unauth.title')} · ${t('portal')} · ${t('app')}` }, [t])
  return (
    <div className="mx-auto max-w-[520px] space-y-4 py-16 text-center">
      <h1 className="text-h2">{t('unauth.title')}</h1>
      <p className="text-body text-text-secondary">{t('unauth.body')}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => nav('/admin')}>{t('unauth.back')}</Button>
        <Button variant="secondary" onClick={() => void signOut().then(() => nav('/admin/login'))}>{t('nav.logout')}</Button>
      </div>
    </div>
  )
}

/** Route guard by capability: the role matrix is enforced by the API; the UI mirrors it. */
export function Gate({ cap, children }: { cap: Cap; children: ReactNode }) {
  const { can } = useAuth()
  return can(cap) ? <>{children}</> : <Unauthorized />
}

/** loading → skeleton, 403 → A-12, other errors → retry with a support reference. */
export function Loaded<T>({ q, children }: { q: { data?: T; error?: AdminError; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  const { t } = useAT()
  if (q.error?.status === 403) return <Unauthorized />
  if (q.error) return <ErrorState title={t('err.load')} refCode={`HTTP-${q.error.status}`} refLabel={t('err.ref')} action={<Button variant="secondary" onClick={q.reload}>{t('retry')}</Button>} />
  if (q.data === undefined) return <ContentSkeleton shape="table" label={t('loading')} />
  return <>{children(q.data)}</>
}

export const LECTURE_BADGE: Record<string, LectureStatus> = { draft: 'draft', in_review: 'review', published: 'published', archived: 'archived' }
export const TRACK_BADGE: Record<string, TrackStatus> = { not_available: 'none', machine_draft: 'machine', in_review: 'review', approved: 'approved', published: 'published' }

export function LectureBadge({ status }: { status: string }) {
  const { t } = useAT()
  return <StatusBadge kind="lecture" status={LECTURE_BADGE[status] ?? 'draft'} label={t(`ls.${status}` as AKey)} />
}

export function TrackBadge({ status }: { status: string }) {
  const { t } = useAT()
  return <StatusBadge kind="track" status={TRACK_BADGE[status] ?? 'none'} label={t(`ts.${status}` as AKey)} />
}

export function Example({ on }: { on?: boolean }) {
  const { t } = useAT()
  return on ? <ExampleBadge label={t('example')} srLabel={t('exampleSr')} /> : null
}

/** Hijri primary + Gregorian small. */
export function When({ iso, time }: { iso: string | null | undefined; time?: boolean }) {
  const { lang } = useAT()
  if (!iso) return <span className="text-text-tertiary">—</span>
  const p = formatDateParts(new Date(iso), lang, false)
  return (
    <span className="inline-flex flex-col leading-tight">
      <span>{p.hijri}{time && ` · ${p.time}`}</span>
      <span className="text-caption text-text-tertiary">{p.gregorian}</span>
    </span>
  )
}

/** Media timestamps: always Western digits in an LTR isolate (spec §8.4). */
export const Ts = ({ ms }: { ms: number }) => <bdi dir="ltr" className="tabular">{formatDuration(ms / 1000)}</bdi>

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** «تم الحفظ ١٢:٠٤» / «جارٍ الحفظ…» / «تعذّر الحفظ — إعادة المحاولة». */
export function SaveIndicator({ state, at, onRetry }: { state: SaveState; at?: Date; onRetry?: () => void }) {
  const { t, lang } = useAT()
  if (state === 'idle') return null
  return (
    <p role="status" className="inline-flex min-h-touch items-center gap-2 text-caption text-text-secondary">
      {state === 'saving' && t('save.saving')}
      {state === 'saved' && at && t('save.saved', { time: new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en', { hour: 'numeric', minute: '2-digit' }).format(at) })}
      {state === 'error' && (
        <>
          <span className="text-error">{t('save.error')}</span>
          {onRetry && <button type="button" className="min-h-touch font-semibold text-link underline" onClick={onRetry}>{t('retry')}</button>}
        </>
      )}
    </p>
  )
}

/** Error code from the API → readable sentence. */
export function useErrText() {
  const { t } = useAT()
  return (e: unknown) => {
    if (!(e instanceof AdminError)) return t('err.network')
    if (e.status === 403 && e.detail?.code === 'self_approval') return t('err.self_approval')
    if (e.status === 403) return e.detail?.code === 'csrf' ? t('err.csrf') : t('unauth.title')
    const k = `err.${e.detail?.code ?? ''}` as AKey
    const msg = t(k)
    return msg === k ? t('err.generic', { code: String(e.status) }) : msg
  }
}

export const num = (n: number, lang: 'ar' | 'en') => formatNumber(n, lang)
