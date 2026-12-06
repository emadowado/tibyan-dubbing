import { useState } from 'react'
import { Button, ConfirmDialog, EmptyState, TextArea, TextField, useToast } from '../../components'
import { call, useAuth, useQ } from '../api'
import { useAT } from '../i18n'
import { Example, Loaded, useErrText } from '../ui'

type Row = {
  id: number
  text: string
  lang: string
  status: string
  example: boolean
  source_title: string | null
  answer: string | null
  citation: string | null
  answered_by: string | null
  answered_role: string | null
}

/** Visitor questions from the translate-and-dub screen. A person writes the reply; nothing is generated. */
export default function DubInbox() {
  const { t } = useAT()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const [status, setStatus] = useState('unanswered')
  const q = useQ<{ rows: Row[] }>(`/api/admin/dubbing/questions?status=${status}`)
  const [open, setOpen] = useState<Row | null>(null)
  const [answer, setAnswer] = useState('')
  const [citation, setCitation] = useState('')
  const [confirm, setConfirm] = useState(false)
  const edit = can('maajem_edit') || can('analytics_edit')

  const save = async () => {
    if (!open) return
    try {
      await call('POST', `/api/admin/dubbing/questions/${open.id}/answer`, { answer, citation })
      toast({ message: t('dubq.saved') })
      setOpen(null)
      setConfirm(false)
      q.reload()
    } catch (e) { toast({ message: err(e) }) }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-prose text-body-sm text-text-secondary">{t('dubq.help')}</p>
      <div className="flex gap-2">
        {(['unanswered', 'answered'] as const).map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}
            className={`min-h-touch rounded-sm px-3 text-body-sm ${status === s ? 'bg-primary-soft font-semibold text-link' : 'text-text-secondary'}`}>
            {t(`dubq.${s}`)}
          </button>
        ))}
      </div>
      <Loaded q={q}>{(d) => !d.rows.length ? <EmptyState title={t('dubq.empty')} /> : (
        <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
          {d.rows.map((row) => (
            <li key={row.id} className="space-y-2 p-4">
              <p dir="auto" className="text-body">{row.text} <Example on={row.example} /></p>
              <p className="text-caption text-text-secondary">{row.source_title || t('dubq.noLecture')} · {row.lang}</p>
              {row.answer && <p className="text-body-sm">{row.answer}{row.citation ? ` — ${row.citation}` : ''}</p>}
              {row.answered_by && <p className="text-caption text-text-tertiary">{t('dubq.by', { name: row.answered_by, role: row.answered_role || '' })}</p>}
              {edit && row.status !== 'answered' && (
                <Button size="sm" variant="secondary" onClick={() => { setOpen(row); setAnswer(''); setCitation('') }}>{t('dubq.write')}</Button>
              )}
            </li>
          ))}
        </ul>
      )}</Loaded>
      {open && (
        <form className="space-y-3 rounded-lg bg-surface p-4 shadow-0" onSubmit={(e) => { e.preventDefault(); setConfirm(true) }}>
          <h2 className="text-h3">{t('dubq.write')}</h2>
          <p dir="auto" className="text-body-sm">{open.text}</p>
          <TextArea label={t('dubq.answer')} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <TextField label={t('dubq.citation')} value={citation} onChange={(e) => setCitation(e.target.value)} helper={t('dubq.citationHelp')} />
          <div className="flex gap-2">
            <Button type="submit" disabled={!answer.trim()}>{t('dubq.save')}</Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>{t('cancel')}</Button>
          </div>
        </form>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => void save()} title={t('dubq.confirm')} body={t('dubq.confirmBody')} confirmLabel={t('dubq.save')} cancelLabel={t('cancel')} />
    </div>
  )
}
