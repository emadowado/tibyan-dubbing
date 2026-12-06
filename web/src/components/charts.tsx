import { useId, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { ChartBarBig, Download, Table } from 'lucide-react'
import { cx } from '../lib/cx'
import { ChartReveal } from '../lib/motion'
import { formatNumber, type UiLang } from '../lib/format'
import { Button } from './Button'
import { EmptyState, ErrorState, Skeleton } from './feedback'

/* C-29 Charts — hand-rolled, no chart library. Bars and heatmap are HTML (they follow `dir` by themselves: bars
   grow from inline-start); the line chart is an SVG with no text inside, mirrored in RTL by .t-flip-x so time runs
   right → left, with HTML labels around it. Colours are the viz/seq tokens; series also differ by pattern. */

export type ChartTable = { head: string[]; rows: (string | number)[][] }

const VIZ = ['bg-viz-1', 'bg-viz-2', 'bg-viz-3', 'bg-viz-4', 'bg-viz-5', 'bg-viz-6']
const PAT = ['', 't-pat-1', 't-pat-2', 't-pat-3', 't-pat-1', 't-pat-2']
export const SEQ = ['bg-seq-1 text-on-seq-1', 'bg-seq-2 text-on-seq-2', 'bg-seq-3 text-on-seq-3', 'bg-seq-4 text-on-seq-4', 'bg-seq-5 text-on-seq-5', 'bg-seq-6 text-on-seq-6']
const fill = (i: number) => cx(VIZ[i % 6], PAT[i % 6])

/** CSV (UTF-8 with BOM so Excel reads Arabic) generated in the browser from the table view's data. */
export function downloadCsv(name: string, t: ChartTable) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
  const csv = '﻿' + [t.head, ...t.rows].map((r) => r.map(esc).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` })
  a.click()
  URL.revokeObjectURL(url)
}

/** Legend with pattern swatches — only for multi-series charts. */
export function ChartLegend({ series, line }: { series: string[]; line?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-text-secondary">
      {series.map((s, i) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          {line ? (
            <svg width="20" height="8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={i ? '4 3' : undefined} className={i ? 'text-text-tertiary' : 'text-viz-1'} /></svg>
          ) : (
            <span aria-hidden="true" className={cx('size-3.5 rounded-xs', fill(i))} />
          )}
          {s}
        </li>
      ))}
    </ul>
  )
}

export type ChartLabels = { asTable: string; asChart: string; csv: string; loading: string; empty: string; changePeriod: string; error: string; retry: string }
const AR_LABELS: ChartLabels = { asTable: 'عرض كجدول', asChart: 'عرض كرسم', csv: 'تصدير CSV', loading: 'جارٍ التحميل', empty: 'لا توجد بيانات لهذه الفترة', changePeriod: 'تغيير الفترة', error: 'تعذّر تحميل الرسم', retry: 'إعادة المحاولة' }

/** C-29 frame: title, visible summary (aria-describedby), «عرض كجدول» toggle, «تصدير CSV», loading/empty/error. */
export function ChartCard({ title, summary, table, csvName = 'tibyan-chart', state = 'ready', onRetry, onChangePeriod, legend, lang = 'ar', labels = AR_LABELS, children }: {
  title: string
  /** one sentence a screen reader gets instead of the picture, e.g. «أعلى محاضرة حضوراً: … بعدد …» */
  summary: string
  table: ChartTable
  csvName?: string
  state?: 'ready' | 'loading' | 'empty' | 'error'
  onRetry?: () => void
  onChangePeriod?: () => void
  legend?: ReactNode
  lang?: UiLang
  /** UI strings (Arabic by default) */
  labels?: ChartLabels
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  const id = useId()
  const ready = state === 'ready'
  return (
    <section aria-labelledby={`${id}-t`} className="min-w-0 space-y-3 rounded-lg bg-surface p-4 shadow-0">
      <header className="flex flex-wrap items-center gap-x-2">
        <h3 id={`${id}-t`} className="me-auto text-h3">{title}</h3>
        <Button size="sm" variant="ghost" leadingIcon={asTable ? ChartBarBig : Table} aria-pressed={asTable} disabled={!ready} onClick={() => setAsTable(!asTable)}>
          {asTable ? labels.asChart : labels.asTable}
        </Button>
        <Button size="sm" variant="ghost" leadingIcon={Download} disabled={!ready} onClick={() => downloadCsv(csvName, table)}>{labels.csv}</Button>
      </header>
      {ready && <p id={`${id}-s`} className="text-caption text-text-secondary">{summary}</p>}
      {state === 'loading' && (
        <div role="status" className="space-y-3 py-2">
          <span className="sr-only">{labels.loading}</span>
          {['w-[90%]', 'w-[70%]', 'w-[55%]', 'w-[40%]', 'w-[25%]'].map((w) => <Skeleton key={w} className={cx('h-6', w)} />)}
        </div>
      )}
      {state === 'empty' && <EmptyState title={labels.empty} action={onChangePeriod && <Button variant="tonal" onClick={onChangePeriod}>{labels.changePeriod}</Button>} className="py-4" />}
      {state === 'error' && <ErrorState title={labels.error} action={onRetry && <Button onClick={onRetry}>{labels.retry}</Button>} className="py-4" />}
      {ready && !asTable && (
        <ChartReveal>
          <figure aria-describedby={`${id}-s`} className="space-y-3">
            {legend}
            {children}
          </figure>
        </ChartReveal>
      )}
      {ready && asTable && (
        <div className="overflow-x-auto" role="group" aria-label={title} tabIndex={0}>
          <table className="w-full border-collapse text-admin-table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="h-11 bg-surface-sunken">
                {table.head.map((h, i) => <th key={h} scope="col" className={cx('px-3 text-caption font-semibold text-text-secondary', i ? 'text-end' : 'text-start')}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="h-10 border-b border-border-subtle">
                  {r.map((v, j) => {
                    const C = j ? 'td' : 'th'
                    return <C key={j} scope={j ? undefined : 'row'} className={cx('px-3 font-normal', j ? 'tabular text-end' : 'text-start')}>{typeof v === 'number' ? formatNumber(v, lang) : v}</C>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export type BarDatum = { label: string; values: number[]; prior?: number; /** row click (e.g. open the lecture) */ onOpen?: () => void }

/** Horizontal (stacked when `values` has several series) bars: label at inline-start (2 lines), bar grows from
 *  inline-start, direct total label at the bar end, optional prior-period marker. */
export function BarChart({ data, lang = 'ar', priorLabel = 'الفترة السابقة' }: { data: BarDatum[]; lang?: UiLang; priorLabel?: string }) {
  const total = (d: BarDatum) => d.values.reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...data.map((d) => Math.max(total(d), d.prior ?? 0))) * 1.12 // headroom for the end label
  return (
    <ol className="space-y-2">
      {data.map((d, row) => (
        <li key={d.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3" style={{ '--m-i': row } as CSSProperties}>
          {d.onOpen
            ? <button type="button" onClick={d.onOpen} className="t-layer line-clamp-2 min-h-touch rounded-xs text-start text-body-sm text-link underline-offset-4 hover:underline">{d.label}</button>
            : <span className="line-clamp-2 text-body-sm">{d.label}</span>}
          <span className="relative flex h-7 items-center">
            {d.values.map((v, i) => <span key={i} aria-hidden="true" className={cx('m-reveal-bar h-full', i === 0 && 'rounded-s-xs', i === d.values.length - 1 && 'rounded-e-xs', fill(i))} style={{ width: `${(v / max) * 100}%` }} />)}
            <span className="tabular ps-2 text-label font-medium">{formatNumber(total(d), lang)}</span>
            {d.prior !== undefined && (
              <span aria-hidden="true" title={priorLabel} className="absolute -inset-y-1 w-0.5 rounded-pill bg-text-primary" style={{ insetInlineStart: `${(d.prior / max) * 100}%` }} />
            )}
          </span>
        </li>
      ))}
    </ol>
  )
}

export type LinePoint = { label: string; /** short x-axis text (defaults to label) */ axis?: string; value: number; prior?: number }

/** Line over time: current solid (Sidr), prior dashed (tertiary). Hover or focus + arrow keys show the tooltip
 *  (period · value · prior · source). Time runs in the reading direction. */
export function LineChart({ points, source, lang = 'ar', label, height = 200, priorLabel = 'الفترة السابقة' }: {
  points: LinePoint[]
  source: string
  lang?: UiLang
  /** accessible name of the interactive plot */
  label: string
  height?: number
  priorLabel?: string
}) {
  const [active, setActive] = useState<number | null>(null)
  const n = points.length
  const max = Math.max(1, ...points.flatMap((p) => [p.value, p.prior ?? 0])) * 1.1
  const x = (i: number) => ((i + 0.5) / n) * 100
  const y = (v: number) => 100 - (v / max) * 100
  const path = (get: (p: LinePoint) => number | undefined) =>
    points.map((p, i) => (get(p) === undefined ? '' : `${x(i)},${y(get(p)!)}`)).filter(Boolean).join(' ')
  const step = Math.ceil(n / 6)
  const hasPrior = points.some((p) => p.prior !== undefined)

  const onKey = (e: KeyboardEvent) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const d = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, Home: -n, End: n }[e.key]
    if (d === undefined) return
    e.preventDefault()
    setActive((a) => Math.min(n - 1, Math.max(0, (a ?? 0) + d)))
  }

  return (
    <div className="flex gap-2">
      <div aria-hidden="true" className="tabular flex flex-col justify-between pb-6 text-end text-caption text-text-tertiary" style={{ height }}>
        {[1, 0.5, 0].map((f) => <span key={f} className="-my-2">{formatNumber(Math.round(max * f), lang)}</span>)}
      </div>
      <div className="min-w-0 flex-1">
        <div
          role="group"
          aria-label={`${label} — استخدم الأسهم للتنقل بين النقاط`}
          tabIndex={0}
          onKeyDown={onKey}
          onFocus={() => setActive((a) => a ?? n - 1)}
          onBlur={() => setActive(null)}
          onMouseLeave={() => setActive(null)}
          className="relative rounded-xs border-b border-border-strong"
          style={{ height: height - 24 }}
        >
          {[0, 50].map((t) => <span key={t} aria-hidden="true" className="absolute inset-x-0 border-t border-border-subtle" style={{ top: `${t}%` }} />)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="t-flip-x absolute inset-0 size-full overflow-visible">
            {hasPrior && <polyline points={path((p) => p.prior)} fill="none" stroke="currentColor" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" className="text-text-tertiary" />}
            <polyline points={path((p) => p.value)} pathLength={1} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="m-reveal-line text-viz-1" />
          </svg>
          <div className="absolute inset-0 flex">
            {points.map((p, i) => (
              <div key={i} onMouseEnter={() => setActive(i)} className="relative flex-1">
                <span aria-hidden="true" className={cx('absolute start-1/2 size-2 -translate-y-1/2 rounded-pill bg-viz-1 ring-2 ring-surface ltr:-translate-x-1/2 rtl:translate-x-1/2', active === i && 'size-3')} style={{ top: `${y(p.value)}%` }} />
                {active === i && <span aria-hidden="true" className="absolute inset-y-0 start-1/2 w-px bg-border-strong" />}
              </div>
            ))}
          </div>
          {active !== null && (
            <div
              role="status"
              className={cx('pointer-events-none absolute top-0 z-popover w-max max-w-[220px] rounded-sm bg-surface-raised p-2 text-caption shadow-2', active < n / 2 ? 'start-[var(--x)]' : 'end-[calc(100%-var(--x))]')}
              style={{ '--x': `${x(active)}%` } as CSSProperties}
            >
              <p className="font-semibold">{points[active].label}</p>
              <p className="tabular">{formatNumber(points[active].value, lang)}</p>
              {points[active].prior !== undefined && <p className="tabular text-text-secondary">{priorLabel}: {formatNumber(points[active].prior!, lang)}</p>}
              <p className="text-text-tertiary">المصدر: {source}</p>
            </div>
          )}
        </div>
        <div aria-hidden="true" className="flex h-6 items-end text-caption text-text-tertiary">
          {points.map((p, i) => <span key={i} className="flex flex-1 justify-center whitespace-nowrap">{i % step === 0 ? (p.axis ?? p.label) : ''}</span>)}
        </div>
      </div>
    </div>
  )
}

/** Heatmap (day × slot) on the sequential scale; every cell also prints its number (colour is never the only signal). */
export function Heatmap({ rows, cols, values, lang = 'ar', lowLabel = 'أقل', highLabel = 'أكثر', label }: {
  /** names the scrollable region for assistive tech */
  label?: string
  rows: string[]
  cols: string[]
  values: number[][]
  lang?: UiLang
  lowLabel?: string
  highLabel?: string
}) {
  const max = Math.max(1, ...values.flat())
  const bucket = (v: number) => Math.min(5, Math.max(0, Math.ceil((v / max) * 6) - 1))
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto" role="group" aria-label={label ?? `${lowLabel} – ${highLabel}`} tabIndex={0}>
        <div className="grid min-w-[480px] gap-1" style={{ gridTemplateColumns: `minmax(64px,auto) repeat(${cols.length}, minmax(44px,1fr))` }}>
          <span />
          {cols.map((c) => <span key={c} className="truncate text-center text-caption text-text-tertiary">{c}</span>)}
          {rows.map((r, i) => [
            <span key={r} className="self-center text-caption text-text-secondary">{r}</span>,
            ...cols.map((c, j) => (
              <span key={`${r}-${c}`} style={{ '--m-i': i } as CSSProperties} className={cx('m-reveal-row tabular flex h-11 items-center justify-center rounded-xs text-caption font-medium', SEQ[bucket(values[i][j])])}>
                {formatNumber(values[i][j], lang)}
              </span>
            )),
          ])}
        </div>
      </div>
      <div aria-hidden="true" className="flex items-center gap-1 text-caption text-text-tertiary">
        {lowLabel}
        {SEQ.map((s) => <span key={s} className={cx('h-3 w-6 rounded-xs', s)} />)}
        {highLabel}
      </div>
    </div>
  )
}

export type ColumnDatum = { label: string; values: number[] }

/** Stacked columns over time (e.g. answered vs unanswered per day); the legend carries the pattern swatches. */
export function ColumnChart({ data, lang = 'ar', height = 160, every }: { data: ColumnDatum[]; lang?: UiLang; height?: number; every?: number }) {
  const total = (d: ColumnDatum) => d.values.reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...data.map(total))
  const step = every ?? Math.ceil(data.length / 6)
  return (
    <div className="flex gap-2">
      <div aria-hidden="true" className="tabular flex flex-col justify-between pb-6 text-end text-caption text-text-tertiary" style={{ height }}>
        {[1, 0.5, 0].map((f) => <span key={f} className="-my-2">{formatNumber(Math.round(max * f), lang)}</span>)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-end gap-px border-b border-border-strong" style={{ height: height - 24 }}>
          {data.map((d, i) => (
            <span key={i} title={`${d.label}: ${formatNumber(total(d), lang)}`} style={{ '--m-i': i } as CSSProperties} className="m-reveal-col flex h-full min-w-0 flex-1 flex-col-reverse">
              {d.values.map((v, k) => <span key={k} aria-hidden="true" className={fill(k)} style={{ height: `${(v / max) * 100}%` }} />)}
            </span>
          ))}
        </div>
        <div aria-hidden="true" className="flex h-6 items-end text-caption text-text-tertiary">
          {data.map((d, i) => <span key={i} className="flex flex-1 justify-center whitespace-nowrap">{i % step === 0 ? d.label : ''}</span>)}
        </div>
      </div>
    </div>
  )
}
