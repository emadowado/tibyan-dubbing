import { useState } from 'react'
import { Ban, Flag, PackageOpen, PenLine } from 'lucide-react'
import { BottomSheet, Button, EmptyState, Select, TextArea, TextField, useToast } from '../../components'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { parseTs, fmtTs } from '../logic'
import { Example, Loaded, Ts, useErrText, When } from '../ui'

type Reply = { id: number; body: string; source_ref: string | null; source_lecture_id: number | null; source_lecture: string | null; source_ms: number | null
  status: string; author: string | null; author_id: number | null; author_role: string | null; approver: string | null; approver_note: string | null
  approved_at: string | null; updated_at: string | null; example: boolean }
type Row = { id: number; question: string; lang: string; count: number; last_asked: string | null; topic: string | null; status: string | null
  added_to_report: boolean; example: boolean; reply: Reply | null; stage: string }
type Lec = { lecture_id: number; title: string }

const VIEWS = ['open', 'pending', 'approved', 'all'] as const
const dirOf = (l: string | null) => (l === 'ar' || l === 'ur' ? 'rtl' : 'ltr')

/** «صندوق النوازل» (old T4-e): a human reply workflow. One person writes the reply with a required source, a second
 *  person approves it (enforced by the server), and the record stays internal: it never reaches visitors or معاجم. */
export default function NawazilTab() {
  const { t, n } = useAT()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const [view, setView] = useState<string>('open')
  const q = useQ<{ rows: Row[]; pending: number }>(`/api/admin/maajem/nawazil?view=${view}`)
  const [open, setOpen] = useState<Row | null>(null)
  const edit = can('maajem_edit')
  const act = async (id: number, action: string) => {
    try { await call('PATCH', `/api/admin/maajem/nawazil/${id}`, { action }); toast({ message: t('save.done') }); q.reload() } catch (e) { toast({ message: err(e) }) }
  }
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-body-sm text-text-secondary">{t('n.help')}</p>
      <div className="max-w-xs"><Select label={t('mj.view')} value={view} onChange={(e) => setView(e.target.value)}>
        {VIEWS.map((v) => <option key={v} value={v}>{t(`n.view.${v}` as AKey)}</option>)}
      </Select></div>
      <Loaded q={q}>{(d) => !d.rows.length ? <EmptyState title={t('n.empty')} /> : (
        <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
          {d.rows.map((r, i) => (
            <li key={r.id} className="m-rise space-y-2 p-4" style={{ '--m-i': Math.min(i, 6) } as React.CSSProperties}>
              <p lang={r.lang} dir={dirOf(r.lang)} className="text-body">{r.question} <Example on={r.example} /></p>
              <p className="flex flex-wrap gap-x-4 text-caption text-text-secondary">
                <span className="font-semibold text-text-primary">{t(`n.stage.${r.stage}` as AKey)}</span>
                <span>{t('n.asked', { n: n(r.count) })}</span>
                {r.topic && <span>{r.topic}</span>}
                <span>{t('mj.lastAsked')}: <When iso={r.last_asked} /></span>
                {r.added_to_report && <span>{t('mj.inReport')}</span>}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={r.stage === 'pending' ? 'primary' : 'secondary'} leadingIcon={PenLine} onClick={() => setOpen(r)}>
                  {r.reply ? t('n.open') : t('n.write')}
                </Button>
                {edit && r.stage === 'new' && (
                  <>
                    <Button size="sm" variant="ghost" leadingIcon={PackageOpen} onClick={() => void act(r.id, 'needs_content')}>{t('n.needs')}</Button>
                    {!r.added_to_report && <Button size="sm" variant="ghost" leadingIcon={Flag} onClick={() => void act(r.id, 'report')}>{t('n.report')}</Button>}
                    <Button size="sm" variant="ghost" leadingIcon={Ban} onClick={() => void act(r.id, 'ignore')}>{t('n.ignore')}</Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}</Loaded>
      {open && <ReplySheet row={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); q.reload() }} />}
    </div>
  )
}

function ReplySheet({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const { t } = useAT()
  const { can, me } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const r = row.reply
  const lectures = useQ<Lec[]>(can('maajem_edit') ? '/api/admin/maajem/scope' : null)
  const [body, setBody] = useState(r?.body ?? '')
  const [lecture, setLecture] = useState(r?.source_lecture_id ? String(r.source_lecture_id) : '')
  const [time, setTime] = useState(r?.source_ms != null ? fmtTs(r.source_ms) : '')
  const [ref, setRef] = useState(r?.source_lecture_id ? '' : r?.source_ref ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const editable = can('maajem_edit') && (!r || ['draft', 'returned'].includes(r.status))
  const reviewing = can('maajem_edit') && r?.status === 'pending'
  const mine = r?.author_id === me?.user.id
  const ms = time ? parseTs(time) : null
  const hasSource = !!ref.trim() || (!!lecture && (!time || ms !== null))

  const send = async (action: string) => {
    setBusy(action)
    const payload = action === 'approve' || action === 'return' ? { action, note: note.trim() || null }
      : { action, body, source_lecture_id: lecture ? Number(lecture) : null, source_ms: lecture ? ms : null, source_ref: ref.trim() || null }
    try { await call('PATCH', `/api/admin/maajem/nawazil/${row.id}`, payload); toast({ message: t('n.saved') }); onSaved() }
    catch (e) { toast({ message: err(e) }) } finally { setBusy(null) }
  }

  return (
    <BottomSheet open onClose={onClose} title={row.question} closeLabel={t('close')}
      footer={editable ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === 'draft'} disabled={!body.trim() || !hasSource} onClick={() => void send('draft')}>{t('n.saveDraft')}</Button>
          <Button loading={busy === 'submit'} disabled={!body.trim() || !hasSource} onClick={() => void send('submit')}>{t('n.submit')}</Button>
        </div>
      ) : reviewing && !mine ? (
        <div className="flex flex-wrap gap-2">
          <Button loading={busy === 'approve'} onClick={() => void send('approve')}>{t('n.approve')}</Button>
          <Button variant="secondary" loading={busy === 'return'} disabled={!note.trim()} onClick={() => void send('return')}>{t('n.return')}</Button>
        </div>
      ) : undefined}>
      <div className="space-y-4">
        <p className="rounded-md bg-surface-sunken p-3 text-body-sm">{t('n.internal')}</p>
        <p className="text-caption text-text-secondary">{t(`n.stage.${row.stage}` as AKey)}</p>
        {r?.author && <p className="text-caption text-text-secondary">{t('n.author', { name: r.author, role: r.author_role ? t(`role.${r.author_role}` as AKey) : '—' })}</p>}
        {r?.approver_note && <p className="border-s-2 border-warning ps-3 text-body-sm"><span className="text-text-tertiary">{t('n.note')}: </span>{r.approver_note}</p>}
        {editable ? (
          <>
            <TextArea label={t('n.reply')} value={body} onChange={(e) => setBody(e.target.value)} maxLength={8000} rows={8} required />
            <fieldset className="space-y-3 rounded-md border border-border-subtle p-3">
              <legend className="px-1 text-label font-semibold">{t('n.source')}</legend>
              <p className="text-caption text-text-secondary">{t('n.sourceHelp')}</p>
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <Select label={t('n.sourceLecture')} value={lecture} onChange={(e) => setLecture(e.target.value)}>
                  <option value="">—</option>{lectures.data?.map((l) => <option key={l.lecture_id} value={l.lecture_id}>{l.title}</option>)}
                </Select>
                <TextField label={t('n.sourceTime')} dir="ltr" inputMode="numeric" placeholder="12:30" value={time} disabled={!lecture}
                  onChange={(e) => setTime(e.target.value)} error={time && ms === null ? t('err.bad_timestamp') : undefined} />
              </div>
              <TextField label={t('n.sourceRef')} value={ref} onChange={(e) => setRef(e.target.value)} maxLength={1000} />
            </fieldset>
          </>
        ) : r ? (
          <div className="space-y-3">
            <p className="whitespace-pre-wrap text-body">{r.body}</p>
            <p className="text-body-sm text-text-secondary">{t('n.source')}: {r.source_lecture ?? r.source_ref}{r.source_ms != null && <> · <Ts ms={r.source_ms} /></>}</p>
            {r.approver && r.approved_at && <p className="text-caption text-text-secondary">{t('n.approvedBy', { name: r.approver, d: '' })}<When iso={r.approved_at} /></p>}
            {reviewing && (mine ? <p className="text-body-sm font-semibold text-warning">{t('n.selfBlocked')}</p>
              : <TextArea label={t('n.note')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />)}
          </div>
        ) : null}
      </div>
    </BottomSheet>
  )
}
