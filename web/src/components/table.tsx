import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { cx } from '../lib/cx'
import { formatNumber, type UiLang } from '../lib/format'
import { Button, IconButton } from './Button'
import { EmptyState, ErrorState, Skeleton } from './feedback'
import { Checkbox, Select } from './forms'
import { Icon } from './Icon'

export type Column<T> = {
  key: string
  header: string
  cell: (row: T) => ReactNode
  sortable?: boolean
  /** end-aligned, tabular figures (in RTL the end is the left) */
  numeric?: boolean
}
export type Sort = { key: string; dir: 'asc' | 'desc' }

type DataTableProps<T> = {
  /** accessible name (visually hidden caption) */
  caption: string
  /** first column is the title: sticky on horizontal scroll and the card heading on mobile */
  columns: Column<T>[]
  rows: T[]
  rowId: (row: T) => string
  /** plain-text row name for the selection checkbox label */
  rowLabel?: (row: T) => string
  sort?: Sort
  onSort?: (key: string) => void
  /** selection column + batch bar when set */
  selected?: string[]
  onSelectedChange?: (ids: string[]) => void
  /** rendered in the batch bar when ≥1 row is selected */
  batchActions?: ReactNode
  /** mobile card: keys shown under the title (title + 3 key fields + status) */
  cardKeys?: string[]
  state?: 'ready' | 'loading' | 'empty' | 'error'
  empty?: ReactNode
  error?: ReactNode
  compact?: boolean
  /** e.g. "60vh": scroll inside with a sticky header row */
  maxHeight?: string
  lang?: UiLang
  /** chrome strings for non-Arabic UIs (defaults are Arabic) */
  labels?: Partial<typeof TABLE_AR>
}

const TABLE_AR = {
  selected: (n: string) => `تم تحديد ${n}`, clear: 'إلغاء التحديد', all: 'تحديد الكل', select: 'تحديد', batch: 'إجراءات جماعية',
}

const SORT_ICON = { asc: ArrowUp, desc: ArrowDown }

/** C-26 Data table (admin): sticky header + first column, sortable headers with aria-sort, row selection with a
 *  batch bar, numeric columns end-aligned; stacked cards under 768px; skeleton / empty / error inside the body. */
export function DataTable<T>(p: DataTableProps<T>) {
  const { columns, rows, rowId, sort, selected, onSelectedChange, state = 'ready', compact, lang = 'ar' } = p
  const L = { ...TABLE_AR, ...p.labels }
  const selectable = !!(selected && onSelectedChange)
  const ids = rows.map(rowId)
  const all = selectable && ids.length > 0 && ids.every((id) => selected.includes(id))
  const some = selectable && !all && ids.some((id) => selected.includes(id))
  const allRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (allRef.current) allRef.current.indeterminate = !!some }, [some])

  const toggle = (id: string) => onSelectedChange?.(selected!.includes(id) ? selected!.filter((x) => x !== id) : [...selected!, id])
  const [first, ...rest] = columns
  const cardCols = p.cardKeys ? rest.filter((c) => p.cardKeys!.includes(c.key)) : rest.slice(0, 4)
  const span = columns.length + (selectable ? 1 : 0)

  const body =
    state === 'loading' ? (
      Array.from({ length: 6 }, (_, i) => (
        <tr key={i} className="border-b border-border-subtle">
          {Array.from({ length: span }, (_, j) => <td key={j} className="h-12 px-4"><Skeleton className="h-3.5 w-full" /></td>)}
        </tr>
      ))
    ) : state === 'ready' ? null : (
      <tr><td colSpan={span}>{state === 'empty' ? p.empty ?? <EmptyState title="لا توجد بيانات" /> : p.error ?? <ErrorState title="تعذّر تحميل البيانات" />}</td></tr>
    )

  return (
    <div className="space-y-2">
      {selectable && selected.length > 0 && (
        <div role="region" aria-label={L.batch} className="t-enter flex min-h-12 flex-wrap items-center gap-2 rounded-sm bg-surface-tint px-4 py-1">
          <span className="text-label font-semibold" aria-live="polite">{L.selected(formatNumber(selected.length, lang))}</span>
          <span className="flex-1" />
          {p.batchActions}
          <Button size="sm" variant="ghost" onClick={() => onSelectedChange([])}>{L.clear}</Button>
        </div>
      )}

      {/* ≥768: table */}
      <div className="hidden overflow-auto rounded-md border border-border-subtle lg:block" style={{ maxHeight: p.maxHeight }}>
        <table className="w-full border-collapse text-admin-table">
          <caption className="sr-only">{p.caption}</caption>
          <thead className="sticky top-0 z-[2]">
            <tr className="h-11 bg-surface-sunken text-start">
              {selectable && (
                <th scope="col" className="sticky start-0 z-[1] w-12 bg-surface-sunken px-0.5">
                  <Checkbox className="min-w-touch justify-center" ref={allRef} label={<span className="sr-only">{L.all}</span>} checked={all} onChange={() => onSelectedChange(all ? [] : ids)} disabled={state !== 'ready'} />
                </th>
              )}
              {columns.map((c, i) => {
                const active = sort?.key === c.key
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={c.sortable ? (active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                    className={cx(
                      'whitespace-nowrap bg-surface-sunken px-4 text-caption font-semibold text-text-secondary',
                      c.numeric ? 'text-end' : 'text-start',
                      i === 0 && cx('sticky z-[1]', selectable ? 'start-12' : 'start-0'),
                    )}
                  >
                    {c.sortable && p.onSort ? (
                      <button type="button" onClick={() => p.onSort!(c.key)} className={cx('t-layer -mx-2 inline-flex min-h-touch items-center gap-1 rounded-xs px-2', active && 'text-text-primary')}>
                        {c.header}
                        <Icon icon={active ? SORT_ICON[sort!.dir] : ArrowUpDown} size={16} className={active ? '' : 'text-text-tertiary'} />
                      </button>
                    ) : c.header}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {body ??
              rows.map((r) => {
                const id = rowId(r)
                const on = selectable && selected.includes(id)
                const bg = on ? 'bg-surface-tint' : 'bg-surface'
                return (
                  <tr key={id} aria-selected={selectable ? on : undefined} className={cx('t-layer border-b border-border-subtle', bg, compact ? 'h-10' : 'h-12')}>
                    {selectable && (
                      <td className={cx('sticky start-0 z-[1] w-12 px-0.5', bg)}>
                        <Checkbox className="min-w-touch justify-center" label={<span className="sr-only">{L.select}: {p.rowLabel?.(r) ?? id}</span>} checked={on} onChange={() => toggle(id)} />
                      </td>
                    )}
                    {columns.map((c, i) => {
                      const Cell = i === 0 ? 'th' : 'td'
                      return (
                        <Cell
                          key={c.key}
                          scope={i === 0 ? 'row' : undefined}
                          className={cx(
                            'px-4 text-start font-normal',
                            c.numeric && 'tabular text-end',
                            i === 0 && cx('sticky z-[1] font-medium', bg, selectable ? 'start-12' : 'start-0'),
                          )}
                        >
                          {c.cell(r)}
                        </Cell>
                      )
                    })}
                  </tr>
                )
              })}
          </tbody>
        </table>
      </div>

      {/* <768: stacked cards */}
      <ul aria-label={p.caption} className="space-y-2 lg:hidden">
        {state !== 'ready' ? (
          <li>{state === 'loading' ? <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div> : <table className="w-full"><tbody>{body}</tbody></table>}</li>
        ) : (
          rows.map((r) => {
            const id = rowId(r)
            const on = selectable && selected.includes(id)
            return (
              <li key={id} className={cx('rounded-md border border-border-subtle p-4', on ? 'bg-surface-tint' : 'bg-surface')}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 text-body-sm font-semibold">{first.cell(r)}</div>
                  {selectable && <Checkbox label={<span className="sr-only">{L.select}: {p.rowLabel?.(r) ?? id}</span>} checked={on} onChange={() => toggle(id)} className="-my-2.5 min-w-touch justify-center" />}
                </div>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body-sm">
                  {cardCols.map((c) => (
                    <div key={c.key} className="contents">
                      <dt className="text-caption text-text-tertiary">{c.header}</dt>
                      <dd className={cx(c.numeric && 'tabular')}>{c.cell(r)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            )
          })
        )}
      </ul>
    </div>
  )
}

/** C-36 Visitor lists: «عرض المزيد» (secondary) instead of infinite scroll. */
export function LoadMore({ onClick, loading, done, label = 'عرض المزيد', doneLabel = 'لا مزيد من النتائج' }: { onClick: () => void; loading?: boolean; done?: boolean; label?: string; doneLabel?: string }) {
  return (
    <div className="flex justify-center py-4">
      {done ? <p className="text-caption text-text-tertiary">{doneLabel}</p> : <Button variant="secondary" loading={loading} onClick={onClick}>{label}</Button>}
    </div>
  )
}

/** Page window of at most 5 numbers around `page` (1-based). */
export function pageWindow(page: number, count: number, max = 5) {
  const start = Math.max(1, Math.min(page - Math.floor(max / 2), count - max + 1))
  return Array.from({ length: Math.min(max, count) }, (_, i) => start + i)
}

/** C-36 Admin pagination: previous · ≤5 page numbers · next (44px), page size 25/50/100. */
export function Pagination({ page, pageCount, onPage, pageSize, onPageSize, lang = 'ar' }: {
  page: number
  pageCount: number
  onPage: (p: number) => void
  pageSize?: number
  onPageSize?: (n: number) => void
  lang?: UiLang
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <nav aria-label="ترقيم الصفحات">
        <ul className="flex items-center gap-1">
          <li><IconButton icon={ChevronLeft} mirror label="الصفحة السابقة" disabled={page <= 1} onClick={() => onPage(page - 1)} /></li>
          {pageWindow(page, pageCount).map((n) => (
            <li key={n}>
              <button
                type="button"
                aria-current={n === page ? 'page' : undefined}
                aria-label={`الصفحة ${formatNumber(n, lang)}`}
                onClick={() => onPage(n)}
                className={cx('tabular inline-flex size-11 items-center justify-center rounded-sm text-label', n === page ? 'bg-primary font-semibold text-on-primary' : 't-layer text-text-secondary')}
              >
                {formatNumber(n, lang)}
              </button>
            </li>
          ))}
          <li><IconButton icon={ChevronRight} mirror label="الصفحة التالية" disabled={page >= pageCount} onClick={() => onPage(page + 1)} /></li>
        </ul>
      </nav>
      {pageSize && onPageSize && (
        <div className="w-36">
          <Select label="عدد الصفوف" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {[25, 50, 100].map((n) => <option key={n} value={n}>{formatNumber(n, lang)}</option>)}
          </Select>
        </div>
      )}
    </div>
  )
}
