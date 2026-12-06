import { useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, BadgeCheck, Pencil, Plus, Trash2 } from 'lucide-react'
import { BottomSheet, Button, ConfirmDialog, IconButton, TextArea, TextField, useToast } from '../../components'
import { formatDateParts } from '../../lib/format'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { useErrText } from '../ui'

type Rec = { id: number | null; title: string; body: string; author?: string | null; updated_at?: string | null; example?: boolean }
type Approval = { version: number; approved_by: string | null; approved_at: string; period: string } | null
type Svc = { service: string; status: string; checked_at?: string }
type Ch = { code: string; name: string; name_en: string; status: string }

const when = (iso: string, lang: 'ar' | 'en') => { const p = formatDateParts(new Date(iso), lang, false); return `${p.hijri} · ${p.gregorian}` }

/** «اعتماد التقرير» (old T5): draft → approved, stored server-side with the figures, name and time. Nothing is sent. */
export function ApprovalBar({ qs }: { qs: string }) {
  const { t, lang, n } = useAT()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const q = useQ<{ approval: Approval }>(`/api/admin/analytics/report/approval?${qs}`)
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const a = q.data?.approval
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-[11pt] font-semibold">
        {a ? t('rep.approved', { v: n(a.version), name: a.approved_by ?? '—', d: when(a.approved_at, lang) }) : t('rep.draft')}
      </p>
      {can('analytics_edit') && (
        <Button size="sm" variant="secondary" leadingIcon={BadgeCheck} className="print:hidden" onClick={() => setAsk(true)}>{t('rep.approve')}</Button>
      )}
      <ConfirmDialog open={ask} onClose={() => setAsk(false)} loading={busy} title={t('rep.approveTitle')} body={t('rep.approveBody')}
        confirmLabel={t('rep.approve')} cancelLabel={t('cancel')}
        onConfirm={async () => {
          setBusy(true)
          try { await call('POST', `/api/admin/analytics/report/approve?${qs}`, {}); toast({ message: t('save.done') }); q.reload() }
          catch (e) { toast({ message: err(e) }) } finally { setBusy(false); setAsk(false) }
        }} />
    </div>
  )
}

/** «الحالة التشغيلية للخدمات» (old L-panel): the same real checks as A-11, as of report generation. */
export function OpsSection({ table }: { table: (head: string[], rows: ReactNode[][]) => ReactNode }) {
  const { t, lang } = useAT()
  const h = useQ<{ services: Svc[] }>('/api/admin/health')
  const ch = useQ<Ch[]>('/api/admin/translation-channels')
  return (
    <>
      {table([t('nav.checks'), t('an.col.status'), t('health.lastCheck')],
        (h.data?.services ?? []).map((s) => [t(`svc.${s.service}` as AKey), t(`hs.${s.status}` as AKey), s.checked_at ? when(s.checked_at, lang) : '—']))}
      {table([t('nav.channels'), t('an.col.status')], (ch.data ?? []).map((c) => [lang === 'en' ? c.name_en : c.name, t(`ch.${c.status}` as AKey)]))}
    </>
  )
}

/** «التوصيات المرفوعة للرئاسة»: human-written only (no generation). Edited in a sheet as one ordered list. */
export function RecSection() {
  const { t, lang } = useAT()
  const { can } = useAuth()
  const q = useQ<Rec[]>('/api/admin/analytics/recommendations')
  const [edit, setEdit] = useState(false)
  const rows = q.data ?? []
  return (
    <div className="space-y-2">
      <p className="text-[10pt]">{t('rec.help')}</p>
      {rows.length ? (
        <ol className="list-decimal space-y-2 ps-6 text-[11pt]">
          {rows.map((r) => (
            <li key={r.id} className="[break-inside:avoid]">
              <p className="font-semibold">{r.title}{r.example && <span className="ms-1 text-[9pt] text-[#7A4E00]">({t('example')})</span>}</p>
              <p className="whitespace-pre-wrap leading-relaxed">{r.body}</p>
              {r.author && r.updated_at && <p className="text-[9pt] text-[#404342]">{t('rec.by', { name: r.author, d: when(r.updated_at, lang) })}</p>}
            </li>
          ))}
        </ol>
      ) : <p className="text-[11pt]">{t('rec.none')}</p>}
      {can('analytics_edit') && <Button size="sm" variant="secondary" leadingIcon={Pencil} className="print:hidden" onClick={() => setEdit(true)}>{t('rec.edit')}</Button>}
      {edit && <RecEditor initial={rows} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); q.reload() }} />}
    </div>
  )
}

function RecEditor({ initial, onClose, onSaved }: { initial: Rec[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useAT()
  const toast = useToast()
  const err = useErrText()
  const [rows, setRows] = useState<Rec[]>(initial.map(({ id, title, body }) => ({ id, title, body })))
  const [busy, setBusy] = useState(false)
  const patch = (i: number, p: Partial<Rec>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const move = (i: number, j: number) => setRows((r) => { const x = [...r]; [x[i], x[j]] = [x[j], x[i]]; return x })
  const valid = rows.every((r) => r.title.trim() && r.body.trim())
  return (
    <BottomSheet open onClose={onClose} title={t('rec.edit')} closeLabel={t('close')}
      footer={<Button loading={busy} disabled={!valid} onClick={async () => {
        setBusy(true)
        try { await call('PUT', '/api/admin/analytics/recommendations', rows); toast({ message: t('save.done') }); onSaved() }
        catch (e) { toast({ message: err(e) }) } finally { setBusy(false) }
      }}>{t('rec.save')}</Button>}>
      <ol className="space-y-3">
        {rows.map((r, i) => (
          <li key={r.id ?? `new-${i}`} className="space-y-2 rounded-md border border-border-subtle p-3">
            <div className="flex items-center gap-1">
              <span className="tabular me-auto text-caption text-text-tertiary">{i + 1}</span>
              <IconButton icon={ArrowUp} label={t('up')} disabled={i === 0} onClick={() => move(i, i - 1)} />
              <IconButton icon={ArrowDown} label={t('down')} disabled={i === rows.length - 1} onClick={() => move(i, i + 1)} />
              <IconButton icon={Trash2} label={t('rec.remove')} onClick={() => setRows((x) => x.filter((_, j) => j !== i))} />
            </div>
            <TextField label={t('rec.titleField')} value={r.title} maxLength={200} onChange={(e) => patch(i, { title: e.target.value })} />
            <TextArea label={t('rec.body')} value={r.body} maxLength={4000} rows={3} onChange={(e) => patch(i, { body: e.target.value })} />
          </li>
        ))}
      </ol>
      <Button variant="ghost" leadingIcon={Plus} className="mt-3" disabled={rows.length >= 50} onClick={() => setRows((x) => [...x, { id: null, title: '', body: '' }])}>{t('rec.add')}</Button>
    </BottomSheet>
  )
}
