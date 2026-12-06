import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChartCard, SegmentedControl, SEQ, Slider } from '../../components'
import { cx } from '../../lib/cx'
import { useQ } from '../api'
import { MAAJEM_TABS, SubNav, useMetricFmt } from '../dash'
import { Example, Loaded, Page } from '../ui'
import { useChartLabels } from './Performance'

type MapData = { rows: { topic_id: number | null; name: string; name_en: string | null }[]; values: (number | null)[][]
  buckets: ({ from: string; to: string; segments: number } | null)[]; segments: number; excluded: number; def: string; example: boolean }
type Mode = 'gt' | 'lt' | 'none'

const shade = (v: number) => SEQ[Math.min(5, Math.floor(v / (100 / 6)))]

/** A-15 «خريطة المعرفة» (old T7-a…e): topic × 40 equal buckets of published segments. Colour is backed by the value in
 *  every cell's label, a pattern above 75, the table view and CSV. The threshold filter dims non-matches and outlines
 *  matches. Arrow keys move between cells (one tab stop for the grid). */
export default function KnowledgeMap() {
  const { t, n, lang, pct } = useMetricFmt()
  const labels = useChartLabels()
  const q = useQ<MapData>('/api/admin/knowledge/matrix')
  const [mode, setMode] = useState<Mode>('none')
  const [th, setTh] = useState(50)
  const [pos, setPos] = useState<[number, number]>([0, 0])
  const grid = useRef<HTMLDivElement>(null)
  const name = (r: MapData['rows'][number]) => (lang === 'en' && r.name_en) || r.name
  const match = (v: number | null) => v !== null && (mode === 'gt' ? v > th : mode === 'lt' ? v < th : false)
  const cols = useMemo(() => Array.from({ length: 40 }, (_, i) => i), [])

  const onKey = (e: KeyboardEvent, rowsN: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const step: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, rtl ? 1 : -1], ArrowRight: [0, rtl ? -1 : 1], Home: [0, -99], End: [0, 99] }
    const d = step[e.key]
    if (!d) return
    e.preventDefault()
    const next: [number, number] = [Math.max(0, Math.min(rowsN - 1, pos[0] + d[0])), Math.max(0, Math.min(39, pos[1] + d[1]))]
    setPos(next)
    grid.current?.querySelector<HTMLElement>(`[data-cell="${next[0]}-${next[1]}"]`)?.focus()
  }

  return (
    <Page title={t('k.mapTitle')} wide>
      <div className="mx-auto max-w-[1440px] space-y-6">
        <SubNav label={t('sub.maajem')} items={[...MAAJEM_TABS]} />
        <details className="max-w-prose rounded-md border border-border-subtle bg-surface p-3 text-body-sm">
          <summary className="cursor-pointer font-semibold">{t('d.howRead')}</summary>
          <p className="mt-2 text-text-secondary">{t('k.mapHelp')}</p>
        </details>
        <Loaded q={q}>{(d) => (
          <>
            <p className="text-body-sm text-text-secondary">{t('k.segmentsLine', { n: n(d.segments), x: n(d.excluded) })} <Example on={d.example} /></p>
            <div className="flex flex-wrap items-end gap-4">
              <SegmentedControl<Mode> label={t('k.mode')} value={mode} onChange={setMode}
                options={(['gt', 'lt', 'none'] as const).map((m) => ({ value: m, label: t(`k.${m}`) }))} />
              <div className="w-64"><Slider label={t('k.threshold')} format={(v) => pct(v)} min={0} max={100} step={5} value={th} disabled={mode === 'none'} onChange={setTh} /></div>
            </div>
            <ChartCard title={t('k.mapTitle')} lang={lang} labels={labels} csvName="tibyan-knowledge-map" state={d.segments ? 'ready' : 'empty'}
              summary={t('k.mapHelp')}
              table={{ head: [t('k.rowHeader'), ...cols.map((c) => t('k.bucket', { n: n(c + 1) }))], rows: d.rows.map((r, i) => [name(r), ...d.values[i].map((v) => v ?? '—')]) }}>
              <div ref={grid} role="grid" aria-label={t('k.mapTitle')} aria-rowcount={d.rows.length} className="overflow-x-auto pb-2" onKeyDown={(e) => onKey(e, d.rows.length)}>
                <div className="grid min-w-[960px] gap-[3px]" style={{ gridTemplateColumns: 'minmax(8rem,auto) repeat(40, minmax(18px,1fr))' }}>
                  {d.rows.map((r, i) => (
                    <div role="row" key={`${r.topic_id}-${r.name}`} className="contents">
                      <span role="rowheader" className="truncate self-center pe-2 text-caption text-text-secondary">{name(r)}</span>
                      {cols.map((j) => {
                        const v = d.values[i][j]
                        const on = mode !== 'none' && match(v)
                        const dim = mode !== 'none' && !on
                        return (
                          <span key={j} role="gridcell" data-cell={`${i}-${j}`} tabIndex={pos[0] === i && pos[1] === j ? 0 : -1}
                            onFocus={() => setPos([i, j])} title={`${name(r)} · ${t('k.bucket', { n: n(j + 1) })} · ${v === null ? t('k.noSegments') : pct(v)}`}
                            aria-label={t('k.cell', { topic: name(r), n: n(j + 1), v: v === null ? t('k.noSegments') : pct(v) })}
                            style={{ '--m-i': Math.min(i, 8) } as React.CSSProperties}
                            className={cx('m-reveal-row h-7 rounded-xs outline-offset-1 transition-opacity duration-[var(--motion-press)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus',
                              v === null ? 'border border-dashed border-border-subtle' : shade(v), v !== null && v > 75 && 't-pat-1',
                              dim && 'opacity-25', on && 'ring-2 ring-text-primary')} />
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
              <div aria-hidden="true" className="mt-2 flex items-center gap-1 text-caption text-text-tertiary">
                {t('k.legend')}: {pct(0)}{SEQ.map((s) => <span key={s} className={cx('h-3 w-6 rounded-xs', s)} />)}{pct(100)}
                <span className="ms-3 inline-block h-3 w-6 rounded-xs bg-seq-6 t-pat-1" /> &gt; {pct(75)}
              </div>
            </ChartCard>
          </>
        )}</Loaded>
      </div>
    </Page>
  )
}
