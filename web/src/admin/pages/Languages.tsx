import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Settings2 } from 'lucide-react'
import { BottomSheet, Button, DataTable, EmptyState, IconButton, Select, Switch, Tabs, TextField, useToast, type Column } from '../../components'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { Loaded, Page, TrackBadge, useErrText } from '../ui'
import type { Meta } from './Lectures'

type Row = {
  lecture_id: number; lecture_title: string; code: string; native_name: string; overall: string; reviewer: string | null
  statuses: { arabic_transcript: string; captions: string; translation: string; dubbing: string }
}
const TABS = ['all', 'waiting', 'in_review', 'approved', 'published'] as const

/** A-05 Translation & dubbing queue: one row per lecture × language (C-30), tabs by overall status, filters. */
export default function LanguagesQueue() {
  const { t, lang } = useAT()
  const [sp, setSp] = useSearchParams()
  const [manage, setManage] = useState(false)
  const tab = (TABS as readonly string[]).includes(sp.get('tab') ?? '') ? sp.get('tab')! : 'all'
  const qs = new URLSearchParams([...sp].filter(([k, v]) => v && ['tab', 'lang', 'reviewer_id', 'type'].includes(k)))
  const q = useQ<Row[]>(`/api/admin/language-tracks?${qs}`)
  const meta = useQ<Meta>('/api/admin/meta')
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v && v !== 'all') n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }
  const st = (k: keyof Row['statuses']) => (r: Row) => (r.code === 'ar' && (k === 'translation' || k === 'dubbing')) || (r.code !== 'ar' && k === 'arabic_transcript') ? <span className="text-text-tertiary">—</span> : <TrackBadge status={r.statuses[k]} />
  const columns: Column<Row>[] = [
    { key: 'lecture', header: t('lq.lecture'), cell: (r) => r.lecture_title },
    { key: 'lang', header: t('lq.language'), cell: (r) => <span><span lang={r.code} className="font-medium">{r.native_name}</span> <bdi dir="ltr" className="text-caption uppercase text-text-tertiary">{r.code}</bdi></span> },
    { key: 'ar', header: t('lq.arabic'), cell: st('arabic_transcript') },
    { key: 'captions', header: t('lq.captions'), cell: st('captions') },
    { key: 'translation', header: t('lq.translation'), cell: st('translation') },
    { key: 'dubbing', header: t('lq.dubbing'), cell: st('dubbing') },
    { key: 'reviewer', header: t('lq.reviewer'), cell: (r) => r.reviewer ?? '—' },
    { key: 'overall', header: t('lec.status'), cell: (r) => <TrackBadge status={r.overall} /> },
    { key: 'open', header: t('actions'), cell: (r) => <Link to={`/admin/languages/${r.lecture_id}/${r.code}`} className="inline-flex min-h-touch items-center text-link underline">{t('lq.open')}</Link> },
  ]
  const table = (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Select label={t('lq.language')} value={sp.get('lang') ?? ''} onChange={(e) => set('lang', e.target.value)}>
          <option value="">{t('all')}</option>{meta.data?.languages.map((x) => <option key={x.code} value={x.code}>{lang === 'en' ? x.english_name : x.native_name}</option>)}
        </Select>
        <Select label={t('lq.reviewer')} value={sp.get('reviewer_id') ?? ''} onChange={(e) => set('reviewer_id', e.target.value)}>
          <option value="">{t('all')}</option>{meta.data?.staff.filter((s) => s.role === 'translation_reviewer' || s.role === 'admin').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Select label={t('lq.type')} value={sp.get('type') ?? ''} onChange={(e) => set('type', e.target.value)}>
          <option value="">{t('all')}</option>{(['captions', 'translation', 'dubbing'] as const).map((x) => <option key={x} value={x}>{t(`lq.${x}` as AKey)}</option>)}
        </Select>
      </div>
      <Loaded q={q}>{(rows) => (
        <DataTable<Row> caption={t('nav.languages')} columns={columns} rows={rows} rowId={(r) => `${r.lecture_id}-${r.code}`} lang={lang}
          cardKeys={['lang', 'overall', 'reviewer', 'open']} state={q.loading ? 'loading' : rows.length ? 'ready' : 'empty'}
          empty={<EmptyState title={t('lq.empty')} />} />
      )}</Loaded>
    </div>
  )
  return (
    <Page title={t('nav.languages')} actions={<Button variant="secondary" leadingIcon={Settings2} onClick={() => setManage(true)}>{t('lq.manage')}</Button>}>
      <Tabs label={t('nav.languages')} value={tab} onChange={(v) => set('tab', v)} items={TABS.map((x) => ({ id: x, label: t(`lq.tab.${x}` as AKey), content: x === tab ? table : null }))} />
      {meta.data && <LanguageDrawer open={manage} onClose={() => setManage(false)} languages={meta.data.languages} onSaved={meta.reload} />}
    </Page>
  )
}

/** Curated caption/dubbing languages: native name, direction, font, enabled, order (buttons for keyboard). */
function LanguageDrawer({ open, onClose, languages, onSaved }: { open: boolean; onClose: () => void; languages: Meta['languages']; onSaved: () => void }) {
  const { t } = useAT()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const [rows, setRows] = useState(languages)
  const [busy, setBusy] = useState(false)
  const set = (i: number, p: Partial<Meta['languages'][0]>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const move = (a: number, b: number) => { const c = [...rows]; const [x] = c.splice(a, 1); c.splice(b, 0, x); setRows(c) }
  const ro = !can('languages')
  return (
    <BottomSheet open={open} onClose={onClose} title={t('lq.manage')} closeLabel={t('close')}
      footer={!ro && <Button loading={busy} onClick={async () => {
        setBusy(true)
        try { await call('PUT', '/api/admin/languages', rows); toast({ message: t('save.done') }); onSaved(); onClose() } catch (e) { toast({ message: err(e) }) } finally { setBusy(false) }
      }}>{t('save')}</Button>}>
      <ol className="space-y-3">
        {rows.map((x, i) => (
          <li key={x.code} className="space-y-2 rounded-md border border-border-subtle p-3">
            <div className="flex items-center gap-2">
              <p className="flex-1 font-semibold"><span lang={x.code} dir={x.direction}>{x.native_name}</span> <bdi dir="ltr" className="text-caption text-text-tertiary">{x.code}</bdi></p>
              <IconButton icon={ArrowUp} label={t('up')} disabled={ro || i === 0} onClick={() => move(i, i - 1)} />
              <IconButton icon={ArrowDown} label={t('down')} disabled={ro || i === rows.length - 1} onClick={() => move(i, i + 1)} />
            </div>
            <fieldset disabled={ro} className="grid gap-2 md:grid-cols-2">
              <TextField label={t('lm.native')} lang={x.code} dir={x.direction} value={x.native_name} onChange={(e) => set(i, { native_name: e.target.value })} />
              <Select label={t('lm.direction')} value={x.direction} onChange={(e) => set(i, { direction: e.target.value as 'rtl' | 'ltr' })}><option value="rtl">RTL</option><option value="ltr">LTR</option></Select>
              <TextField label={t('lm.font')} dir="ltr" value={x.font ?? ''} onChange={(e) => set(i, { font: e.target.value || null })} />
              <Switch label={t('lm.enabled')} checked={x.enabled} disabled={x.code === 'ar'} onChange={(e) => set(i, { enabled: e.target.checked })} />
            </fieldset>
          </li>
        ))}
      </ol>
    </BottomSheet>
  )
}
