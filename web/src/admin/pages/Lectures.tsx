import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Archive, Copy, Eye, Plus } from 'lucide-react'
import { Button, DataTable, downloadCsv, EmptyState, IconButton, LinkButton, Pagination, SearchField, Select, TextField, useToast, type Column } from '../../components'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { Example, LectureBadge, Loaded, Page, TRACK_BADGE, useErrText, When } from '../ui'
import { StatusBadge } from '../../components'

export type Meta = {
  sheikhs: { id: number; name: string; is_example: boolean }[]
  topics: { id: number; slug: string; name: string; name_en: string | null }[]
  places: { id: number; name: string; mosque: string; is_example: boolean }[]
  languages: { code: string; native_name: string; english_name: string; direction: 'rtl' | 'ltr'; font: string | null; enabled: boolean; order: number; usage: string[] }[]
  staff: { id: number; name: string; role: string }[]
}
type Row = { id: number; title: string; sheikh: string | null; place: string | null; scheduled_at: string | null; status: string; languages: { code: string; status: string }[]; updated_at: string; is_example: boolean }
type PageData = { items: Row[]; total: number; page: number; page_size: number }

const FILTERS = ['q', 'status', 'sheikh', 'topic', 'place', 'date_from', 'date_to'] as const

/** A-03 Lectures & content: search, filters, table (C-26), batch actions, CSV, row actions. */
export default function Lectures() {
  const { t, lang } = useAT()
  const { can } = useAuth()
  const nav = useNavigate()
  const toast = useToast()
  const err = useErrText()
  const [sp, setSp] = useSearchParams()
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const page = Number(sp.get('page') || 1)
  const size = Number(sp.get('page_size') || 25)
  const sort = sp.get('sort') || 'updated'
  const qs = new URLSearchParams([...sp].filter(([k, v]) => v && (FILTERS as readonly string[]).concat(['page', 'page_size', 'sort']).includes(k)))
  for (const k of ['date_from', 'date_to'] as const) if (qs.get(k)) qs.set(k, `${qs.get(k)}T${k === 'date_from' ? '00:00:00' : '23:59:59'}+03:00`)
  const q = useQ<PageData>(`/api/admin/lectures?${qs}`)
  const meta = useQ<Meta>('/api/admin/meta')
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== 'page') n.delete('page'); setSp(n, { replace: true }); setSelected([]) }
  const filtered = FILTERS.some((k) => sp.get(k))

  const batch = async (action: 'submit-review' | 'publish' | 'archive') => {
    setBusy(true)
    let ok = 0
    const failed: string[] = []
    for (const id of selected) {
      try { await call('POST', `/api/admin/lectures/${id}/${action}`); ok++ } catch (e) { failed.push(`#${id}: ${err(e)}`) }
    }
    setBusy(false)
    setSelected([])
    q.reload()
    toast({ message: failed.length ? t('lec.batchPartial', { ok: String(ok), failed: failed.join('، ') }) : t('lec.batchDone', { ok: String(ok) }) })
  }

  const rowAction = async (id: number, action: 'duplicate' | 'archive') => {
    try {
      const r = await call<{ id?: number }>('POST', `/api/admin/lectures/${id}/${action}`)
      if (action === 'duplicate' && r.id) nav(`/admin/lectures/${r.id}`)
      else { q.reload(); toast({ message: t('lec.archived') }) }
    } catch (e) { toast({ message: err(e) }) }
  }

  const csv = (rows: Row[]) => downloadCsv('tibyan-lectures', {
    head: [t('lec.title'), t('lec.sheikh'), t('lec.place'), t('lec.date'), t('lec.status'), t('lec.languages'), t('lec.updated')],
    rows: rows.map((r) => [r.title, r.sheikh ?? '', r.place ?? '', r.scheduled_at ?? '', t(`ls.${r.status}` as AKey), r.languages.map((l) => `${l.code}:${l.status}`).join(' '), r.updated_at]),
  })

  const columns: Column<Row>[] = [
    { key: 'title', header: t('lec.title'), sortable: true, cell: (r) => <span className="inline-flex flex-wrap items-center gap-2"><Link to={`/admin/lectures/${r.id}`} className="text-link underline-offset-4 hover:underline">{r.title}</Link><Example on={r.is_example} /></span> },
    { key: 'sheikh', header: t('lec.sheikh'), cell: (r) => r.sheikh ?? '—' },
    { key: 'place', header: t('lec.place'), cell: (r) => r.place ?? '—' },
    { key: 'date', header: t('lec.date'), sortable: true, cell: (r) => <When iso={r.scheduled_at} /> },
    { key: 'status', header: t('lec.status'), cell: (r) => <LectureBadge status={r.status} /> },
    { key: 'languages', header: t('lec.languages'), cell: (r) => <span className="flex flex-wrap gap-1">{r.languages.length ? r.languages.map((l) => <StatusBadge key={l.code} kind="track" status={TRACK_BADGE[l.status] ?? 'none'} label={l.code.toUpperCase()} />) : '—'}</span> },
    { key: 'updated', header: t('lec.updated'), sortable: true, cell: (r) => <When iso={r.updated_at} /> },
    {
      key: 'actions', header: t('actions'), cell: (r) => (
        <span className="flex">
          <IconButton icon={Eye} label={t('lec.preview', { title: r.title })} onClick={() => window.open(`/lecture/${r.id}?preview=1`, '_blank', 'noopener')} />
          {can('content_edit') && <IconButton icon={Copy} label={t('lec.duplicate', { title: r.title })} onClick={() => void rowAction(r.id, 'duplicate')} />}
          {can('publish') && r.status !== 'archived' && <IconButton icon={Archive} label={t('lec.archive', { title: r.title })} onClick={() => void rowAction(r.id, 'archive')} />}
        </span>
      ),
    },
  ]
  const sortKey = { updated: 'updated', title: 'title', date: 'date' }[sort] ?? 'updated'

  return (
    <Page title={t('nav.lectures')} actions={can('content_edit') && <LinkButton to="/admin/lectures/new" leadingIcon={Plus}>{t('lec.new')}</LinkButton>}>
      <div className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="md:col-span-2"><SearchField defaultValue={sp.get('q') ?? ''} onSearch={(v) => set('q', v)} onSubmit={(v) => set('q', v)} placeholder={t('lec.search')} label={t('lec.search')} clearLabel={t('clear')} /></div>
        <Select label={t('lec.status')} value={sp.get('status') ?? ''} onChange={(e) => set('status', e.target.value)}>
          <option value="">{t('all')}</option>
          {['draft', 'in_review', 'ready', 'published', 'archived'].map((s) => <option key={s} value={s}>{t(`ls.${s}` as AKey)}</option>)}
        </Select>
        <Select label={t('lec.sheikh')} value={sp.get('sheikh') ?? ''} onChange={(e) => set('sheikh', e.target.value)}>
          <option value="">{t('all')}</option>
          {meta.data?.sheikhs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Select label={t('lec.topic')} value={sp.get('topic') ?? ''} onChange={(e) => set('topic', e.target.value)}>
          <option value="">{t('all')}</option>
          {meta.data?.topics.map((x) => <option key={x.id} value={x.slug}>{lang === 'en' && x.name_en ? x.name_en : x.name}</option>)}
        </Select>
        <Select label={t('lec.place')} value={sp.get('place') ?? ''} onChange={(e) => set('place', e.target.value)}>
          <option value="">{t('all')}</option>
          {meta.data?.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <TextField label={t('lec.from')} type="date" dir="ltr" value={sp.get('date_from') ?? ''} onChange={(e) => set('date_from', e.target.value)} />
        <TextField label={t('lec.to')} type="date" dir="ltr" value={sp.get('date_to') ?? ''} onChange={(e) => set('date_to', e.target.value)} />
      </div>
      <Loaded q={q}>{(d) => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-body-sm text-text-secondary" aria-live="polite">{t('lec.count', { n: new Intl.NumberFormat(lang === 'ar' ? 'ar-SA-u-nu-arab' : 'en').format(d.total) })}</p>
            <Button size="sm" variant="ghost" onClick={() => csv(d.items)} disabled={!d.items.length}>{t('csv')}</Button>
          </div>
          <DataTable<Row>
            caption={t('nav.lectures')}
            columns={columns}
            rows={d.items}
            rowId={(r) => String(r.id)}
            rowLabel={(r) => r.title}
            sort={{ key: sortKey, dir: sortKey === 'title' ? 'asc' : 'desc' }}
            onSort={(k) => set('sort', k)}
            selected={can('content_edit') ? selected : undefined}
            onSelectedChange={can('content_edit') ? setSelected : undefined}
            cardKeys={['sheikh', 'date', 'status', 'actions']}
            lang={lang}
            labels={{ selected: (x: string) => t('table.selected', { n: x }), clear: t('table.clear'), all: t('table.all'), select: t('table.select'), batch: t('table.batch') }}
            state={q.loading ? 'loading' : d.items.length ? 'ready' : 'empty'}
            empty={filtered
              ? <EmptyState title={t('lec.noResults')} action={<Button variant="secondary" onClick={() => setSp(new URLSearchParams(), { replace: true })}>{t('clear')}</Button>} />
              : <EmptyState title={t('lec.empty')} action={can('content_edit') && <LinkButton to="/admin/lectures/new">{t('lec.new')}</LinkButton>} />}
            batchActions={<>
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void batch('submit-review')}>{t('lec.submit')}</Button>
              {can('publish') && <Button size="sm" variant="secondary" loading={busy} onClick={() => void batch('publish')}>{t('lec.publish')}</Button>}
              {can('publish') && <Button size="sm" variant="secondary" loading={busy} onClick={() => void batch('archive')}>{t('lec.archiveShort')}</Button>}
              <Button size="sm" variant="ghost" onClick={() => csv(d.items.filter((r) => selected.includes(String(r.id))))}>{t('csv')}</Button>
            </>}
          />
          {d.total > d.page_size || size !== 25 ? (
            <Pagination page={page} pageCount={Math.max(1, Math.ceil(d.total / d.page_size))} onPage={(p) => set('page', String(p))} pageSize={size} onPageSize={(s) => set('page_size', String(s))} lang={lang} />
          ) : null}
        </div>
      )}</Loaded>
    </Page>
  )
}
