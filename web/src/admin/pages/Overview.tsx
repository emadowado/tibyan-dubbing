import { Link } from 'react-router-dom'
import { LinkButton } from '../../components'
import { useAuth, useQ, type Cap } from '../api'
import { useAT, type AKey } from '../i18n'
import { HealthStatus, type Check } from './Health'
import { Example, LectureBadge, Loaded, Page, When } from '../ui'

type Overview = {
  today: { lecture_id: number; title: string; sheikh: string | null; place: string | null; starts_at: string; status: string; live: boolean; is_example: boolean } | null
  counts: { draft: number; in_review: number; languages_waiting: number; unanswered: number; ready: number }
  health: Check[]
  activity: { id: number; actor: string | null; action: string; entity: string; entity_id: string | null; created_at: string }[]
  active_visitors?: { value: number | null; example?: boolean }
}

const TILES: { key: keyof Overview['counts']; label: AKey; to: string; cap: Cap }[] = [
  { key: 'draft', label: 'ov.draft', to: '/admin/lectures?status=draft', cap: 'content_view' },
  { key: 'in_review', label: 'ov.inReview', to: '/admin/lectures?status=in_review', cap: 'content_view' },
  { key: 'languages_waiting', label: 'ov.langs', to: '/admin/languages?tab=waiting', cap: 'languages' },
  { key: 'unanswered', label: 'ov.unanswered', to: '/admin/maajem', cap: 'maajem_view' },
  { key: 'ready', label: 'ov.ready', to: '/admin/lectures?status=ready', cap: 'content_view' },
]

/** A-02 Overview: today · 5 pipeline tiles · service health strip · recent activity (10). */
export default function Overview() {
  const { t, n, lang } = useAT()
  const { can } = useAuth()
  const q = useQ<Overview>('/api/admin/overview')
  return (
    <Page title={t('nav.overview')}>
      <Loaded q={q}>{(d) => (
        <>
          <div className="grid gap-4 xl:grid-cols-12">
            <section aria-labelledby="ov-today" className="space-y-3 rounded-lg border border-border-subtle bg-surface p-5 xl:col-span-5">
              <h2 id="ov-today" className="text-h3">{t('ov.today')}</h2>
              {d.today ? (
                <>
                  <p className="flex flex-wrap items-center gap-2 text-body-lg font-semibold">{d.today.title}<Example on={d.today.is_example} /></p>
                  <p className="text-body-sm text-text-secondary">{[d.today.sheikh, d.today.place].filter(Boolean).join(' · ')}</p>
                  <div className="flex flex-wrap items-center gap-3 text-body-sm"><When iso={d.today.starts_at} time /><LectureBadge status={d.today.status} />{d.today.live && <span className="font-semibold text-live-text">{t('ov.live')}</span>}</div>
                  {can('content_view') && <LinkButton to={`/admin/lectures/${d.today.lecture_id}`} variant="secondary">{t('ov.open')}</LinkButton>}
                </>
              ) : <p className="text-body-sm text-text-secondary">{t('ov.noToday')}</p>}
            </section>
            <section aria-labelledby="ov-pipe" className="xl:col-span-7">
              <h2 id="ov-pipe" className="sr-only">{t('ov.pipeline')}</h2>
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5">
                {TILES.filter((x) => can(x.cap)).map((x) => (
                  <li key={x.key}>
                    <Link to={x.to} className="t-layer flex h-full min-h-24 flex-col justify-between gap-2 rounded-lg border border-border-subtle bg-surface p-4">
                      <span className="text-body-sm text-text-secondary">{t(x.label)}</span>
                      <span className="tabular text-admin-kpi">{n(d.counts[x.key])}</span>
                    </Link>
                  </li>
                ))}
                {can('analytics_view') && d.active_visitors && (
                  <li>
                    <Link to="/admin/analytics/performance" className="t-layer flex h-full min-h-24 flex-col justify-between gap-2 rounded-lg border border-border-subtle bg-surface p-4">
                      <span className="text-body-sm text-text-secondary">{t('p.q17')} <Example on={!!d.active_visitors.example} /></span>
                      <span className="tabular text-admin-kpi">{d.active_visitors.value === null ? '—' : n(d.active_visitors.value)}</span>
                      <span className="text-caption text-text-tertiary">{t('def.active_15m')}</span>
                    </Link>
                  </li>
                )}
              </ul>
            </section>
          </div>

          <section aria-labelledby="ov-health" className="space-y-2">
            <div className="flex items-center justify-between"><h2 id="ov-health" className="text-h3">{t('nav.health')}</h2><Link className="min-h-touch content-center text-body-sm text-link underline" to="/admin/health">{t('ov.details')}</Link></div>
            <ul className="grid gap-2 md:grid-cols-2 2xl:grid-cols-5">
              {d.health.filter((c) => c.service !== 'database' && c.service !== 'storage').map((c) => (
                <li key={c.service} className="flex min-h-touch items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface px-4 py-2">
                  <span className="text-body-sm font-medium">{t(`svc.${c.service}` as AKey)}</span>
                  <HealthStatus status={c.status} />
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="ov-act" className="space-y-2">
            <h2 id="ov-act" className="text-h3">{t('ov.activity')}</h2>
            {d.activity.length ? (
              <ol className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
                {d.activity.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body-sm">
                    <span><span className="font-semibold">{a.actor ?? t('ov.system')}</span> · {actionText(t, a.action)}{a.entity === 'lecture' && a.entity_id && <> · <Link className="text-link underline" to={`/admin/lectures/${a.entity_id}`}>#{lang === 'ar' ? n(Number(a.entity_id)) : a.entity_id}</Link></>}</span>
                    <span className="text-caption text-text-tertiary"><When iso={a.created_at} time /></span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-body-sm text-text-secondary">{t('ov.noActivity')}</p>}
          </section>
        </>
      )}</Loaded>
    </Page>
  )
}

export function actionText(t: (k: AKey) => string, action: string) {
  const k = `act.${action}` as AKey
  const s = t(k)
  return s === k ? action : s
}
