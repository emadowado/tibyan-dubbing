import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SlidersHorizontal } from 'lucide-react'
import {
  BottomSheet, Button, ContentSkeleton, EmptyState, ErrorState, FilterChip, LectureCard, LoadMore, RemovableChip, SearchField,
  SegmentedControl, TopicChip,
} from '../components'
import { usePageTitle } from '../app/usePageTitle'
import { pick, useLang } from '../i18n'
import { getJson, useApi, type HomeData, type LanguagesData, type LecturePage, type LectureSummary, type SheikhSummary } from '../lib/api'
import { formatNumber } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { useMediaQuery } from '../lib/useMediaQuery'
import { langName } from '../player/langName'
import { useCardData } from './cards'

/** Filters live in the URL (prompt §6.1): shareable, back button works, survives reload. */
const KEYS = ['topic', 'sheikh', 'place', 'lang', 'type', 'sort'] as const
type Key = (typeof KEYS)[number]
type Filters = Partial<Record<Key, string>>
const PAGE = 24

const read = (sp: URLSearchParams): Filters => Object.fromEntries(KEYS.flatMap((k) => (sp.get(k) ? [[k, sp.get(k)!]] : [])))
const query = (f: Filters, q: string, page = 1, size = PAGE) => {
  const sp = new URLSearchParams({ ...f, page: String(page), page_size: String(size) })
  if (q.trim()) sp.set('q', q.trim())
  return `/api/lectures?${sp}`
}

/** Option lists for the filter sheet, from the same lecture data source as everything else. */
function useOptions() {
  const { t, lang } = useLang()
  const home = useApi<HomeData>('/api/home')
  const sheikhs = useApi<SheikhSummary[]>('/api/sheikhs')
  const langs = useApi<LanguagesData>('/api/languages')
  const published = [...new Set([...(langs.data?.captions ?? []), ...(langs.data?.dubbing ?? [])].map((l) => l.code))]
  return {
    topic: (home.data?.topics ?? []).map((x) => ({ value: x.slug, label: pick(x.name_ar, x.name_translations, lang).text })),
    sheikh: (sheikhs.data ?? []).map((x) => ({ value: String(x.id), label: pick(x.name_ar, x.name_translations, lang).text })),
    place: [{ value: 'makkah', label: t('lectures.makkah') }, { value: 'madinah', label: t('lectures.madinah') }],
    lang: published.map((c) => ({ value: c, label: langName(c) })),
    type: (['live', 'recorded', 'clips'] as const).map((v) => ({ value: v, label: t(`lectures.type_${v}`) })),
    sort: [{ value: 'newest', label: t('lectures.newest') }, { value: 'oldest', label: t('lectures.oldest') }],
  } satisfies Record<Key, { value: string; label: string }[]>
}

function FilterSheet({ open, onClose, applied, q, onApply }: { open: boolean; onClose: () => void; applied: Filters; q: string; onApply: (f: Filters) => void }) {
  const { t, lang } = useLang()
  const opts = useOptions()
  const [draft, setDraft] = useState<Filters>(applied)
  useEffect(() => { if (open) setDraft(applied) }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = useApi<LecturePage>(open ? query(draft, q, 1, 1) : null)
  const toggle = (k: Key, v: string) => setDraft((d) => ({ ...d, [k]: d[k] === v ? undefined : v }))
  const group = (k: Exclude<Key, 'sort'>) =>
    !!opts[k].length && (
      <fieldset key={k}>
        <legend className="mb-1 text-label text-text-secondary">{t(`lectures.${k}`)}</legend>
        <div className="flex flex-wrap gap-x-2">
          {opts[k].map((o) => <FilterChip key={o.value} selected={draft[k] === o.value} onClick={() => toggle(k, o.value)}>{o.label}</FilterChip>)}
        </div>
      </fieldset>
    )
  const n = count.data?.total
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('lectures.filters')}
      closeLabel={t('shell.close')}
      footer={
        <>
          <Button variant="ghost" onClick={() => setDraft({})}>{t('lectures.clearAll')}</Button>
          <Button onClick={() => { onApply(draft); onClose() }}>
            {n === undefined ? t('lectures.showResultsPlain') : t('lectures.showResults', { n: formatNumber(n, lang) })}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {(['topic', 'sheikh', 'place', 'lang', 'type'] as const).map(group)}
        <SegmentedControl label={t('lectures.sort')} value={draft.sort ?? 'newest'} onChange={(v) => setDraft((d) => ({ ...d, sort: v === 'newest' ? undefined : v }))} options={opts.sort} />
      </div>
    </BottomSheet>
  )
}

/** V-02 Lectures list: search (server-side Arabic normalisation), filter sheet, active chips, «عرض المزيد». */
export default function Lectures() {
  const { t, lang } = useLang()
  usePageTitle(t('pages.lectures'))
  const [sp, setSp] = useSearchParams()
  const filters = read(sp)
  const q = sp.get('q') ?? ''
  const opts = useOptions()
  const { toCard, labels } = useCardData()
  const wide = useMediaQuery('(min-width: 768px)')
  const [sheet, setSheet] = useState(false)

  const [items, setItems] = useState<LectureSummary[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const key = query(filters, q, 1)
  // back to page 1 whenever search/filters change; «عرض المزيد» appends the next page
  const [pager, setPager] = useState({ key, page: 1 })
  const page = pager.key === key ? pager.page : 1
  const showSkel = useDelayed(state === 'loading' && page === 1)

  useEffect(() => {
    const ac = new AbortController()
    setState('loading')
    getJson<LecturePage>(query(filters, q, page), ac.signal).then(
      (r) => { setItems((xs) => (page === 1 ? r.items : [...xs, ...r.items])); setTotal(r.total); setState('ready') },
      () => { if (!ac.signal.aborted) setState('error') },
    )
    return () => ac.abort()
  }, [key, page, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (next: Filters, nextQ = q) => {
    const out = new URLSearchParams(Object.entries(next).filter(([, v]) => v) as [string, string][])
    if (nextQ.trim()) out.set('q', nextQ.trim())
    setSp(out, { replace: true })
  }
  const active = KEYS.filter((k) => k !== 'sort' && filters[k])
  const labelOf = (k: Key) => opts[k].find((o) => o.value === filters[k])?.label ?? filters[k]!
  const activeCount = active.length + (filters.sort ? 1 : 0)

  return (
    <div className="mx-auto max-w-content space-y-4 px-gutter py-6">
      <h1 className="text-h1">{t('pages.lectures')}</h1>
      <div className="flex items-center gap-2">
        <SearchField
          label={t('lectures.search')}
          placeholder={t('shell.searchPlaceholder')}
          clearLabel={t('shell.clearSearch')}
          defaultValue={q}
          onSearch={(v) => set(filters, v)}
          onSubmit={(v) => set(filters, v)}
          loading={state === 'loading' && !!q}
          className="min-w-0 flex-1"
        />
        <Button variant="secondary" leadingIcon={SlidersHorizontal} onClick={() => setSheet(true)} aria-label={t('lectures.filtersCount', { count: activeCount, n: formatNumber(activeCount, lang) })}>
          <span className="max-sm:sr-only">{t('lectures.filters')}</span>
          {activeCount > 0 && <span className="tabular rounded-pill bg-primary px-1.5 text-caption text-on-primary">{formatNumber(activeCount, lang)}</span>}
        </Button>
      </div>

      {(active.length > 0 || filters.sort) && (
        <div className="flex flex-wrap gap-x-2">
          {active.map((k) => (
            <RemovableChip key={k} removeLabel={t('lectures.remove')} onClick={() => set({ ...filters, [k]: undefined })}>{labelOf(k)}</RemovableChip>
          ))}
          {filters.sort && <RemovableChip removeLabel={t('lectures.remove')} onClick={() => set({ ...filters, sort: undefined })}>{labelOf('sort')}</RemovableChip>}
        </div>
      )}

      {total !== null && state !== 'error' && (
        <p role="status" className="text-caption text-text-secondary">{t('lectures.count', { count: total, n: formatNumber(total, lang) })}</p>
      )}

      {state === 'error' && page === 1 ? (
        <ErrorState title={t('lectures.error')} action={<Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>{t('common.retry')}</Button>} />
      ) : state === 'loading' && page === 1 && !items.length ? (
        showSkel && <ContentSkeleton shape={wide ? 'card' : 'row'} count={6} label={t('common.loading')} className={wide ? 'grid grid-cols-2 gap-4 xl:grid-cols-3 3xl:grid-cols-4' : ''} />
      ) : !items.length && state === 'ready' ? (
        <EmptyState
          title={t('lectures.empty')}
          body={t('lectures.emptyBody')}
          action={
            <div className="flex flex-col items-center gap-3">
              {(activeCount > 0 || q) && <Button variant="secondary" onClick={() => set({}, '')}>{t('lectures.clearFilters')}</Button>}
              {!!opts.topic.length && (
                <div className="flex flex-wrap justify-center gap-x-2">
                  {opts.topic.slice(0, 4).map((o) => <TopicChip key={o.value} onClick={() => set({ topic: o.value }, '')}>{o.label}</TopicChip>)}
                </div>
              )}
            </div>
          }
        />
      ) : (
        <>
          <ul className={wide ? 'grid grid-cols-2 gap-x-4 gap-y-6 xl:grid-cols-3 3xl:grid-cols-4' : 'divide-y divide-border-subtle'} aria-busy={state === 'loading'}>
            {items.map((l) => (
              <li key={l.id}>
                <LectureCard headingLevel={2} data={toCard(l)} variant={wide ? 'grid' : 'list'} labels={labels} />
              </li>
            ))}
          </ul>
          {state === 'error' && <p role="alert" className="text-center text-body-sm text-error">{t('lectures.error')}</p>}
          <LoadMore
            label={t('lectures.loadMore')}
            doneLabel={t('lectures.noMore')}
            loading={state === 'loading'}
            done={total !== null && items.length >= total}
            onClick={() => (state === 'error' ? setAttempt((n) => n + 1) : setPager({ key, page: page + 1 }))}
          />
        </>
      )}
      <FilterSheet open={sheet} onClose={() => setSheet(false)} applied={filters} q={q} onApply={(f) => set(f)} />
    </div>
  )
}
