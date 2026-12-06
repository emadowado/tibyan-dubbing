import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EyeOff, Link2, RotateCcw, Search, Shapes, X } from 'lucide-react'
import { Button, ConfirmDialog, EmptyState, Select, TextField, useToast } from '../../components'
import { cx } from '../../lib/cx'
import { call, useAuth } from '../api'
import { MAAJEM_TABS, SubNav, useMetricFmt } from '../dash'
import { Example, Page, Ts, useErrText } from '../ui'

type Hit = { id: number; lecture_id: number; lecture: string; start_ms: number; text: string; score: number; excluded: boolean; excluded_at: string | null; example: boolean }
type Cluster = { id: number; terms: string[]; vector: number[]; size: number; segments: Hit[] }

/** A-16 «البحث في المعرفة» (old T7-f…n): lexical (TF-IDF) search over the same published segments معاجم answers from.
 *  Select results to link them, exclude them from indexing (reversible; was «حذف البيانات»), or cluster them. */
export default function KnowledgeSearch() {
  const { t, n } = useMetricFmt()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const [query, setQuery] = useState('')
  const [res, setRes] = useState<{ query: string; results: Hit[] } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [k, setK] = useState(8)
  const [clusters, setClusters] = useState<Cluster[] | null>(null)
  const [ask, setAsk] = useState(false)
  const [reason, setReason] = useState('')
  const edit = can('maajem_edit')

  const run = async (q = query) => {
    if (!q.trim()) return
    setBusy('search')
    try { setRes(await call('GET', `/api/admin/knowledge/search?q=${encodeURIComponent(q.trim())}&limit=800`)); setSel(new Set()); setClusters(null) }
    catch (e) { toast({ message: err(e) }) } finally { setBusy(null) }
  }
  const toggle = (id: number) => setSel((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x })
  const ids = [...sel]
  const post = async (what: string, path: string, body: unknown, done: (r: never) => string) => {
    setBusy(what)
    try { const r = await call<never>('POST', path, body); toast({ message: done(r) }); return r } catch (e) { toast({ message: err(e) }) } finally { setBusy(null) }
  }
  const exclude = async (undo: boolean) => {
    const r = await post(undo ? 'restore' : 'exclude', `/api/admin/knowledge/exclude${undo ? '?undo=true' : ''}`, { segment_ids: ids, reason: reason.trim() || null },
      (x: { changed: number }) => t('k.changed', { n: n(x.changed) }))
    setAsk(false); setReason('')
    if (r) void run(res?.query)
  }

  return (
    <Page title={t('k.searchTitle')} wide>
      <div className="mx-auto max-w-[1440px] space-y-6">
        <SubNav label={t('sub.maajem')} items={[...MAAJEM_TABS]} />
        <p className="max-w-prose text-body-sm text-text-secondary">{t('k.searchHelp')}</p>
        <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run() }}>
          <div className="min-w-[16rem] flex-1"><TextField label={t('k.query')} placeholder={t('k.placeholder')} value={query} maxLength={200} onChange={(e) => setQuery(e.target.value)} /></div>
          <Button type="submit" leadingIcon={Search} loading={busy === 'search'} disabled={!query.trim()}>{t('k.go')}</Button>
        </form>

        {res && (res.results.length ? (
          <>
            <p className="text-body-sm text-text-secondary" aria-live="polite">{t('k.results', { n: n(res.results.length) })}</p>
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-md border border-border-subtle bg-surface-raised p-3 shadow-1">
              <span className="me-auto text-body-sm font-semibold" aria-live="polite">{t('k.selected', { n: n(sel.size) })}</span>
              {edit && <Button size="sm" variant="secondary" leadingIcon={Link2} disabled={sel.size < 2 || sel.size > 40} loading={busy === 'link'}
                onClick={() => void post('link', '/api/admin/knowledge/link', { segment_ids: ids }, (x: { links: number }) => t('k.linked', { n: n(x.links) }))}>{t('k.link')}</Button>}
              {edit && <Button size="sm" variant="secondary" leadingIcon={EyeOff} disabled={!sel.size} onClick={() => setAsk(true)}>{t('k.exclude')}</Button>}
              {edit && <Button size="sm" variant="ghost" leadingIcon={RotateCcw} disabled={!res.results.some((h) => sel.has(h.id) && h.excluded)} loading={busy === 'restore'}
                onClick={() => void exclude(true)}>{t('k.restore')}</Button>}
              <div className="w-28"><Select label={t('k.k')} value={k} onChange={(e) => setK(Number(e.target.value))}>{[4, 6, 8, 12, 16, 24].map((x) => <option key={x} value={x}>{n(x)}</option>)}</Select></div>
              <Button size="sm" variant="secondary" leadingIcon={Shapes} loading={busy === 'cluster'} disabled={(sel.size || res.results.length) < 4}
                onClick={async () => {
                  const r = await post('cluster', '/api/admin/knowledge/cluster', { segment_ids: (sel.size ? ids : res.results.map((h) => h.id)).slice(0, 800), k },
                    () => t('k.clusters'))
                  if (r) setClusters((r as { clusters: Cluster[] }).clusters)
                }}>{t('k.cluster')}</Button>
              {!!sel.size && <Button size="sm" variant="ghost" leadingIcon={X} onClick={() => setSel(new Set())}>{t('k.clear')}</Button>}
            </div>

            {clusters && (
              <section aria-labelledby="kc-h" className="space-y-3">
                <h2 id="kc-h" className="text-title-sm font-semibold">{t('k.clusters')}</h2>
                <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {clusters.map((c, i) => (
                    <li key={c.id} className="m-rise space-y-2 rounded-md border border-border-subtle bg-surface p-4" style={{ '--m-i': Math.min(i, 6) } as React.CSSProperties}>
                      <p className="font-semibold"><bdi>{c.terms.join('، ')}</bdi></p>
                      <p className="text-caption text-text-secondary">{t('k.clusterSize', { n: n(c.size) })}</p>
                      <ul className="space-y-1 text-body-sm">{c.segments.slice(0, 3).map((s) => <li key={s.id} className="line-clamp-2 text-text-secondary">«{s.text}»</li>)}</ul>
                      <details className="text-caption text-text-tertiary"><summary className="cursor-pointer">{t('k.tech')}</summary>
                        <p className="mt-1">{t('k.method')}</p><p><bdi dir="ltr" className="tabular">{t('k.vector', { v: c.vector.join(' · ') })}</bdi></p></details>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {res.results.map((h, i) => {
                const on = sel.has(h.id)
                return (
                  <li key={h.id} className={cx('m-rise relative flex flex-col gap-2 rounded-md border bg-surface p-3', on ? 'border-primary ring-2 ring-primary' : 'border-border-subtle', h.excluded && 'opacity-70')}
                    style={{ '--m-i': Math.min(i, 6) } as React.CSSProperties}>
                    <label className="flex cursor-pointer items-start gap-2">
                      <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[var(--color-primary)]" checked={on} onChange={() => toggle(h.id)} />
                      <span lang="ar" className="line-clamp-4 text-body-sm">{h.text}</span>
                    </label>
                    <p className="mt-auto flex flex-wrap items-center gap-x-3 text-caption text-text-secondary">
                      <span className="tabular">{t('k.score', { v: n(h.score) })}</span>
                      <Link className="text-link underline" to={`/lecture/${h.lecture_id}?t=${Math.floor(h.start_ms / 1000)}`} target="_blank" aria-label={`${t('k.open')}: ${h.lecture}`}>
                        {h.lecture} · <Ts ms={h.start_ms} /></Link>
                      {h.excluded && <span className="font-semibold text-warning">{t('k.excluded')}</span>}
                      <Example on={h.example} />
                    </p>
                  </li>
                )
              })}
            </ul>
          </>
        ) : <EmptyState title={t('k.noResults')} />)}
      </div>
      <ConfirmDialog open={ask} onClose={() => setAsk(false)} onConfirm={() => void exclude(false)} danger loading={busy === 'exclude'}
        title={t('k.excludeTitle', { n: n(sel.size) })} confirmLabel={t('k.exclude')} cancelLabel={t('cancel')}
        body={<>{t('k.excludeBody')}<span className="mt-3 block"><TextField label={t('k.reason')} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></span></>} />
    </Page>
  )
}
