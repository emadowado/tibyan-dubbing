import { useState, type FormEvent } from 'react'
import { Check, Minus, Plus } from 'lucide-react'
import { BottomSheet, Button, DataTable, Select, TextField, useToast, type Column } from '../../components'
import { call, useAuth, useQ, type Role } from '../api'
import { useAT, type AKey } from '../i18n'
import { Loaded, Page, useErrText, When } from '../ui'
import { AboutSection, TotpSection } from './AccountExtras'

type Member = { id: number; email: string; name: string; role: Role; status: string; last_active_at: string | null }
const ROLES: Role[] = ['editor', 'translation_reviewer', 'maajem_supervisor', 'presidency_viewer', 'admin']
// spec A-10 matrix (the API enforces the same table: server/app/auth.py CAN)
const MATRIX: [AKey, (string | null)[]][] = [
  ['rm.edit', ['y', null, null, null, 'y']],
  ['rm.publish', [null, null, null, null, 'y']],
  ['rm.languages', [null, 'y', null, null, 'y']],
  ['rm.maajem', [null, null, 'y', 'view', 'y']],
  ['rm.analytics', ['view', 'view', 'view', 'y', 'y']],
  ['rm.staff', [null, null, null, null, 'y']],
  ['rm.health', ['view', 'view', 'view', 'view', 'y']],
]

/** A-10 Settings, staff & roles: staff table, create (one-time temporary password), role changes, the role matrix. */
export default function Staff() {
  const { t, lang } = useAT()
  const { me } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const q = useQ<Member[]>('/api/admin/staff')
  const [adding, setAdding] = useState(false)
  const [secret, setSecret] = useState<{ email: string; pw: string } | null>(null)
  const patch = async (m: Member, body: Record<string, unknown>) => {
    try {
      const r = await call<Member & { temporary_password?: string }>('PATCH', `/api/admin/staff/${m.id}`, body)
      if (r.temporary_password) setSecret({ email: m.email, pw: r.temporary_password })
      else toast({ message: t('save.done') })
      q.reload()
    } catch (e) { toast({ message: err(e) }) }
  }
  const columns: Column<Member>[] = [
    { key: 'name', header: t('st.name'), cell: (m) => m.name },
    { key: 'email', header: t('st.email'), cell: (m) => <bdi dir="ltr">{m.email}</bdi> },
    { key: 'role', header: t('st.role'), cell: (m) => m.id === me?.user.id ? t(`role.${m.role}` as AKey) : (
      <select aria-label={t('st.roleFor', { name: m.name })} value={m.role} onChange={(e) => void patch(m, { role: e.target.value })} className="min-h-touch rounded-sm border border-border-strong bg-surface px-2">
        {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}` as AKey)}</option>)}
      </select>) },
    { key: 'last', header: t('st.last'), cell: (m) => <When iso={m.last_active_at} /> },
    { key: 'status', header: t('st.status'), cell: (m) => t(`st.s.${m.status}` as AKey) },
    { key: 'actions', header: t('actions'), cell: (m) => m.id === me?.user.id ? <span className="text-caption text-text-tertiary">{t('st.you')}</span> : (
      <span className="flex flex-wrap gap-1">
        <Button size="sm" variant="ghost" onClick={() => void patch(m, { status: m.status === 'active' ? 'disabled' : 'active' })}>{m.status === 'active' ? t('st.disable') : t('st.enable')}</Button>
        <Button size="sm" variant="ghost" onClick={() => void patch(m, { reset_password: true })}>{t('st.reset')}</Button>
      </span>) },
  ]
  return (
    <Page title={t('nav.settings')} actions={<Button leadingIcon={Plus} onClick={() => setAdding(true)}>{t('st.add')}</Button>}>
      <section aria-labelledby="st-h" className="space-y-3">
        <h2 id="st-h" className="text-h3">{t('st.title')}</h2>
        <Loaded q={q}>{(rows) => <DataTable<Member> caption={t('st.title')} columns={columns} rows={rows} rowId={(m) => String(m.id)} lang={lang} cardKeys={['email', 'role', 'status', 'actions']} />}</Loaded>
      </section>
      <section aria-labelledby="rm-h" className="space-y-3">
        <h2 id="rm-h" className="text-h3">{t('rm.title')}</h2>
        <div className="overflow-x-auto rounded-md border border-border-subtle">
          <table className="w-full min-w-[720px] border-collapse text-admin-table">
            <caption className="sr-only">{t('rm.title')}</caption>
            <thead><tr className="h-11 bg-surface-sunken"><th scope="col" className="px-4 text-start text-caption">{t('rm.cap')}</th>{ROLES.map((r) => <th key={r} scope="col" className="px-4 text-start text-caption">{t(`role.${r}` as AKey)}</th>)}</tr></thead>
            <tbody>{MATRIX.map(([k, cells]) => (
              <tr key={k} className="h-12 border-t border-border-subtle bg-surface">
                <th scope="row" className="px-4 text-start font-normal">{t(k)}</th>
                {cells.map((c, i) => <td key={i} className="px-4">{c === 'y' ? <span className="inline-flex items-center gap-1 text-success"><Check size={18} aria-hidden="true" />{t('rm.yes')}</span> : c === 'view' ? t('rm.view') : <span className="inline-flex items-center gap-1 text-text-tertiary"><Minus size={18} aria-hidden="true" />{t('rm.no')}</span>}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <AddStaff open={adding} onClose={() => setAdding(false)} onCreated={(email, pw) => { setAdding(false); setSecret({ email, pw }); q.reload() }} />
      <BottomSheet open={!!secret} onClose={() => setSecret(null)} title={t('st.tempTitle')} closeLabel={t('close')}>
        <p className="text-body-sm">{t('st.tempBody', { email: secret?.email ?? '' })}</p>
        <p dir="ltr" className="mt-3 select-all rounded-sm bg-surface-sunken p-3 font-mono text-body">{secret?.pw}</p>
      </BottomSheet>
      <AboutSection />
    </Page>
  )
}

function AddStaff({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (email: string, pw: string) => void }) {
  const { t } = useAT()
  const err = useErrText()
  const [f, setF] = useState({ email: '', name: '', role: 'editor' as Role })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await call<{ email: string; temporary_password: string }>('POST', '/api/admin/staff', f)
      setF({ email: '', name: '', role: 'editor' })
      onCreated(r.email, r.temporary_password)
    } catch (x) { setError(err(x)) } finally { setBusy(false) }
  }
  return (
    <BottomSheet open={open} onClose={onClose} title={t('st.add')} closeLabel={t('close')}>
      <form onSubmit={submit} className="space-y-3">
        <TextField label={t('st.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <TextField label={t('st.email')} type="email" dir="ltr" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        <Select label={t('st.role')} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
          {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}` as AKey)}</option>)}
        </Select>
        <p className="text-caption text-text-tertiary">{t('st.addHelp')}</p>
        {error && <p role="alert" className="text-body-sm text-error">{error}</p>}
        <Button type="submit" loading={busy} disabled={!f.email || !f.name}>{t('st.create')}</Button>
      </form>
    </BottomSheet>
  )
}

/** «حسابي»: every role can change its own password. */
export function Account() {
  const { t } = useAT()
  const { me } = useAuth()
  // «حول» is here too: Settings is admin-only, and every role reaches the register from «ما الذي انتقل؟»
  return (
    <Page title={t('nav.account')}>
      <p className="text-body-sm">{me?.user.name} · <bdi dir="ltr">{me?.user.email}</bdi> · {t(`role.${me?.user.role}` as AKey)}</p>
      <PasswordForm />
      <TotpSection />
      <AboutSection />
    </Page>
  )
}

function PasswordForm() {
  const { t } = useAT()
  const toast = useToast()
  const err = useErrText()
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  return (
    <section aria-labelledby="pw-h" className="max-w-md space-y-3">
      <h2 id="pw-h" className="text-h3">{t('pw.title')}</h2>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault()
        try { await call('POST', '/api/admin/auth/password', { current: cur, new: pw }); setCur(''); setPw(''); toast({ message: t('pw.done') }) } catch (x) { toast({ message: err(x) }) }
      }}>
        <TextField label={t('pw.current')} type="password" dir="ltr" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        <TextField label={t('pw.new')} type="password" dir="ltr" autoComplete="new-password" minLength={12} value={pw} onChange={(e) => setPw(e.target.value)} helper={t('pw.rule')} />
        <Button type="submit" variant="secondary" disabled={!cur || pw.length < 12}>{t('pw.submit')}</Button>
      </form>
    </section>
  )
}
