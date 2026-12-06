import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { Ban, CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react'
import { cx } from '../lib/cx'
import { ChartReveal } from '../lib/motion'
import { useAuth, type Cap } from './api'
import { useAT, type AKey } from './i18n'
import { Example } from './ui'

/* Building blocks for the screens migrated from the old «منظومة مَقَام» (A-13…A-16, A-11 tabs). Everything reads tokens:
   no slate/neon/glow, no monospace numbers, no emoji, nothing pulses. Every number is text; every bar has a pattern. */

export type Metric = { value: number | null; def: string; example?: boolean; n?: number | null }
export type Retired = { retired: true }
export const isRetired = (x: unknown): x is Retired => !!x && typeof x === 'object' && (x as Retired).retired === true

/** In-page sub-navigation of a side-nav group (admin prompt §6.1): links styled as secondary tabs, never new nav items. */
export function SubNav({ label, items }: { label: string; items: { to: string; key: AKey; cap: Cap; end?: boolean }[] }) {
  const { t } = useAT()
  const { can } = useAuth()
  const shown = items.filter((i) => can(i.cap))
  if (shown.length < 2) return null
  return (
    <nav aria-label={label} className="t-fade-end -mx-1 overflow-x-auto print:hidden">
      <ul className="flex min-w-max gap-1 border-b border-border-subtle px-1">
        {shown.map((i) => (
          <li key={i.to}>
            <NavLink to={i.to} end={i.end}
              className={({ isActive }) => cx('relative inline-flex min-h-touch items-center px-3 text-body-sm transition-colors duration-fast ease-standard',
                isActive ? 'font-semibold text-link after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-pill after:bg-saffron' : 'text-text-secondary hover:text-text-primary')}>
              {t(i.key)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export function useMetricFmt() {
  const { t, n, lang } = useAT()
  const pctSign = lang === 'ar' ? '٪' : '%'
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? t('d.noData') : `${n(v)}${pctSign}`)
  const num = (v: number | null | undefined) => (v === null || v === undefined ? t('d.noData') : n(v))
  const def = (d: string) => t(`def.${d}` as AKey)
  return { t, n, lang, pct, num, def, pctSign }
}

/** Neutral «لا يوجد مصدر بيانات…» state + «خارج النطاق» chip: the widget stays in place (admin prompt §6.9). */
export function RetiredState({ title, compact }: { title: string; compact?: boolean }) {
  const { t } = useAT()
  return (
    <div className={cx('flex h-full flex-col gap-2 rounded-lg border border-dashed border-border-strong bg-surface p-4', compact && 'p-3')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-semibold">{title}</h3>
        <span className="inline-flex items-center gap-1 rounded-pill bg-surface-sunken px-2 py-0.5 text-caption text-text-secondary"><Ban size={14} aria-hidden="true" />{t('d.retiredChip')}</span>
      </div>
      <p className="text-body-sm text-text-secondary">{t('d.retiredTitle')}</p>
      {!compact && <p className="text-caption text-text-tertiary">{t('d.retiredBody')}</p>}
    </div>
  )
}

/** KPI card: optional Q-code chip (traceability to the old indicators), value with unit, definition, sample size, «مثال». */
export function MetricCard({ title, m, code, unit = 'pct', extra, note }: { title: string; m: Metric; code?: string; unit?: 'pct' | 'num' | 'raw'; extra?: ReactNode; note?: string }) {
  const { t, pct, num, def, n } = useMetricFmt()
  const v = m.value === null ? null : unit === 'pct' ? pct(m.value) : num(m.value)
  return (
    <li className="m-rise relative flex flex-col gap-1.5 rounded-lg bg-surface p-4 shadow-0" style={{ '--m-i': 0 } as CSSProperties}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-body-sm text-text-secondary">{title}</p>
        <span className="flex shrink-0 items-center gap-1">
          {code && <span className="rounded-xs bg-surface-sunken px-1.5 text-caption font-medium text-text-secondary" dir="ltr">{code}</span>}
          <Example on={m.example} />
        </span>
      </div>
      <p className={cx('tabular', v === null ? 'text-body text-text-tertiary' : 'text-admin-kpi')}>{v ?? t('d.noData')}</p>
      {extra}
      <p className="text-caption text-text-tertiary">{def(m.def)}{m.n ? ` · ${t('d.n', { n: n(m.n) })}` : ''}</p>
      {note && <p className="text-caption text-text-tertiary">{note}</p>}
    </li>
  )
}

const PAT = ['', 't-pat-1', 't-pat-2', 't-pat-3']

/** Progress row: label (start), value as text (end), 8px track with a pattern fill that grows from inline-start. */
export function ProgressRow({ label, m, i = 0 }: { label: string; m: Metric; i?: number }) {
  const { pct, def, t, n } = useMetricFmt()
  const v = m.value
  return (
    <li className="space-y-1">
      <div className="flex items-baseline justify-between gap-3 text-body-sm">
        <span>{label} <Example on={m.example} /></span>
        <span className={cx('tabular font-semibold', v === null && 'font-normal text-text-tertiary')}>{pct(v)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-pill bg-surface-sunken" aria-hidden="true">
        {v !== null && <div className={cx('m-reveal-bar h-full rounded-pill bg-viz-1', PAT[i % 4])} style={{ width: `${Math.min(100, v)}%`, '--m-i': i } as CSSProperties} />}
      </div>
      <p className="text-caption text-text-tertiary">{def(m.def)}{m.n ? ` · ${t('d.n', { n: n(m.n) })}` : ''}</p>
    </li>
  )
}

export type PanelData = { headline: Metric; rows: (Metric & { key: string })[]; footer: Metric & { key: string } }

/** The old MQ-01…MQ-04 panel: code, tag, title, headline %, four progress rows, one footer line. */
export function Panel({ code, title, tag, headlineLabel, d, footer }: { code: string; title: string; tag: string; headlineLabel: string; d: PanelData | Retired; footer?: string }) {
  const { pct, t } = useMetricFmt()
  if (isRetired(d)) return <RetiredState title={`${code} · ${title}`} />
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-0" aria-label={title}>
      <header className="flex flex-wrap items-center gap-2">
        <span className="rounded-xs bg-surface-sunken px-1.5 text-caption font-medium text-text-secondary" dir="ltr">{code}</span>
        <h3 className="me-auto text-h3">{title}</h3>
        <span className="rounded-pill bg-primary-soft px-2 py-0.5 text-caption text-link">{tag}</span>
      </header>
      <div>
        <p className={cx('tabular', d.headline.value === null ? 'text-body text-text-tertiary' : 'text-admin-kpi')}>{pct(d.headline.value)} <Example on={d.headline.example} /></p>
        <p className="text-caption text-text-secondary">{headlineLabel}</p>
      </div>
      <ChartReveal><ul className="space-y-3">{d.rows.map((r, i) => <ProgressRow key={r.key} label={t(`p.r.${r.key}` as AKey)} m={r} i={i} />)}</ul></ChartReveal>
      {footer && <p className="mt-auto border-t border-border-subtle pt-2 text-body-sm text-text-secondary">{footer}</p>}
    </section>
  )
}

/** Radial gauge (the old SLA dials): value in the middle as text, ring with a pattern-free stroke + dashed track. */
export function Gauge({ value, label }: { value: number | null; label: string }) {
  const { pct } = useMetricFmt()
  const r = 26, c = 2 * Math.PI * r
  return (
    <div className="relative size-24 shrink-0" role="img" aria-label={`${label}: ${pct(value)}`}>
      <svg viewBox="0 0 64 64" className="size-full -rotate-90 rtl:scale-y-[-1]" aria-hidden="true">
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--color-surface-sunken)" strokeWidth="7" />
        {value !== null && <circle cx="32" cy="32" r={r} fill="none" stroke="var(--color-viz-1)" strokeWidth="7" strokeLinecap="round"
          className="m-reveal-donut" strokeDasharray={`${(Math.min(100, value) / 100) * c} ${c}`} />}
      </svg>
      <span className="tabular absolute inset-0 flex items-center justify-center text-body font-semibold">{pct(value)}</span>
    </div>
  )
}

/** Donut, max 5 slices + «أخرى»: starts at the top, runs clockwise in LTR and counter-clockwise in RTL; the legend
 *  carries the same pattern swatches and the numbers. */
export function Donut({ rows, label }: { rows: { name: string; count: number }[]; label: string }) {
  const { n } = useMetricFmt()
  const total = rows.reduce((a, r) => a + r.count, 0) || 1
  const r = 15.9155, c = 100
  let acc = 0
  const colors = ['var(--color-viz-1)', 'var(--color-viz-2)', 'var(--color-viz-3)', 'var(--color-viz-4)', 'var(--color-viz-5)', 'var(--color-viz-6)']
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 42 42" className="size-36 -rotate-90 rtl:scale-y-[-1]" role="img" aria-label={label}>
        <defs>
          <pattern id={`${id}-p1`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.2" height="3" fill="var(--color-surface)" opacity=".6" /></pattern>
          <pattern id={`${id}-p2`} width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".6" fill="var(--color-surface)" opacity=".7" /></pattern>
        </defs>
        {rows.map((row, i) => {
          const len = (row.count / total) * c
          const seg = (
            <g key={row.name}>
              <circle cx="21" cy="21" r={r} fill="none" stroke={colors[i % 6]} strokeWidth="7" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} className="m-reveal-donut" />
              {i % 3 > 0 && <circle cx="21" cy="21" r={r} fill="none" stroke={`url(#${id}-p${i % 3})`} strokeWidth="7" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} />}
            </g>
          )
          acc += len
          return seg
        })}
      </svg>
      <ul className="space-y-1.5 text-body-sm">
        {rows.map((row, i) => (
          <li key={row.name} className="flex items-center gap-2">
            <span aria-hidden="true" className={cx('size-3.5 rounded-xs', ['bg-viz-1', 'bg-viz-2', 'bg-viz-3', 'bg-viz-4', 'bg-viz-5', 'bg-viz-6'][i % 6], ['', 't-pat-1', 't-pat-2'][i % 3])} />
            <span className="me-2">{row.name}</span>
            <span className="tabular font-semibold">{n(Math.round((row.count / total) * 100))}٪</span>
            <span className="tabular text-text-tertiary">({n(row.count)})</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const STATUS: Record<string, [LucideIcon, string]> = {
  up: [CircleCheck, 'text-success'], degraded: [TriangleAlert, 'text-warning'], down: [CircleX, 'text-error'], idle: [CircleDashed, 'text-text-tertiary'],
}

/** Status by icon + word + colour, never colour alone (يعمل / متدهور / متوقف). */
export function ChannelStatus({ status }: { status: string }) {
  const { t } = useAT()
  const [Icon, cls] = STATUS[status] ?? STATUS.idle
  return <span className={cx('inline-flex items-center gap-1.5 text-body-sm font-semibold', cls)}><Icon size={18} aria-hidden="true" />{t(`ch.${status}` as AKey)}</span>
}

/** «آخر تحديث hh:mm» + auto refresh every 60s while the tab is visible (wall mode only). */
export function useAutoRefresh(on: boolean, reload: () => void) {
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => { if (document.visibilityState === 'visible') reload() }, 60_000)
    return () => clearInterval(id)
  }, [on, reload])
}

export function useClock(stamp: string | undefined) {
  const { lang } = useAT()
  const [s, set] = useState('')
  useEffect(() => {
    if (stamp) set(new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Riyadh' }).format(new Date(stamp)))
  }, [stamp, lang])
  return s
}

export const ANALYTICS_TABS = [
  { to: '/admin/analytics', key: 'nav.dashboard', cap: 'analytics_view', end: true },
  { to: '/admin/analytics/performance', key: 'nav.performance', cap: 'analytics_view' },
  { to: '/admin/analytics/control-room', key: 'nav.controlRoom', cap: 'analytics_view' },
  { to: '/admin/analytics/report', key: 'nav.report', cap: 'analytics_view' },
  { to: '/admin/analytics/dubbing', key: 'nav.dubUsage', cap: 'analytics_view' },
] as const satisfies readonly { to: string; key: AKey; cap: Cap; end?: boolean }[]

export const MAAJEM_TABS = [
  { to: '/admin/maajem', key: 'nav.maajemOps', cap: 'maajem_view', end: true },
  { to: '/admin/maajem/knowledge-map', key: 'nav.knowledgeMap', cap: 'maajem_view' },
  { to: '/admin/maajem/knowledge-search', key: 'nav.knowledgeSearch', cap: 'maajem_view' },
] as const satisfies readonly { to: string; key: AKey; cap: Cap; end?: boolean }[]
