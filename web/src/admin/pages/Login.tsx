import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff } from 'lucide-react'
import { ArchIllustration, Banner, Button, ContentSkeleton, Logo, TextField } from '../../components'
import { AdminError, call, useAuth, useQ, type Me } from '../api'
import { useAT } from '../i18n'

/** A-01 Staff sign-in. No captcha; one error for wrong email or password; truthful lockout time from Retry-After. */
export default function Login() {
  const { t, n } = useAT()
  const { me, signIn } = useAuth()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const status = useQ<{ enabled: boolean; demo: boolean }>('/api/admin/auth/status')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [forgot, setForgot] = useState(false)
  const [ticket, setTicket] = useState<string | null>(null) // password accepted; the account also needs its TOTP code
  const [code, setCode] = useState('')
  useEffect(() => { document.title = `${t('login.title')} · ${t('app')}` }, [t])

  const next = params.get('next')
  const dest = next?.startsWith('/admin') && !next.startsWith('/admin/login') ? next : '/admin'
  if (me) return <Navigate to={dest} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = ticket ? await call<Me>('POST', '/api/admin/auth/totp/verify', { ticket, code })
        : await call<Me | { totp_required: true; ticket: string }>('POST', '/api/admin/auth/login', { email, password })
      if ('totp_required' in r) { setTicket(r.ticket); setPassword(''); return }
      signIn(r)
      nav(dest, { replace: true })
    } catch (err) {
      if (err instanceof AdminError && err.status === 429) setError(t('login.locked', { minutes: n(Math.max(1, Math.ceil((err.retryAfter ?? 300) / 60))) }))
      else if (err instanceof AdminError && err.status === 401) setError(ticket ? t('totp.bad') : t('login.bad'))
      else setError(t('err.network'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      {status.data?.demo && <Banner kind="demo" message={t('demo')} />}
      <div className="grid flex-1 xl:grid-cols-12">
        <div aria-hidden="true" className="brand-pattern-panel hidden flex-col items-center justify-center gap-6 bg-primary p-10 text-on-primary xl:col-span-5 xl:flex">
          <ArchIllustration size={140} className="text-on-primary" />
          <p className="max-w-xs text-center text-h3">{t('login.tagline')}</p>
        </div>
        <main className="flex items-center justify-center px-gutter py-10 xl:col-span-7">
          <div className="w-full max-w-[420px] space-y-6 rounded-lg border border-border-subtle bg-surface p-6 shadow-1">
            <Logo variant="horizontal" height={40} />
            <h1 className="text-h2">{t('portal')}</h1>
            {status.loading ? <ContentSkeleton shape="row" count={2} label={t('loading')} /> : status.data && !status.data.enabled ? (
              <div role="status" className="space-y-2">
                <p className="text-body-lg font-semibold">{t('login.notEnabled')}</p>
                <p className="text-body-sm text-text-secondary">{t('login.notEnabledBody')}</p>
              </div>
            ) : (
              ticket ? (
              <form onSubmit={submit} noValidate className="space-y-4">
                <h2 className="text-h3">{t('totp.step')}</h2>
                <TextField label={t('totp.code')} helper={t('totp.help')} dir="ltr" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6}
                  required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                {error && <p role="alert" className="rounded-sm bg-error-tint p-3 text-body-sm text-error">{error}</p>}
                <Button type="submit" block loading={busy} disabled={code.length !== 6}>{t('totp.verify')}</Button>
                <Button variant="ghost" block onClick={() => { setTicket(null); setCode(''); setError('') }}>{t('cancel')}</Button>
              </form>
              ) : (
              <form onSubmit={submit} noValidate className="space-y-4">
                <TextField label={t('login.email')} type="email" dir="ltr" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
                <div className="space-y-1">
                  <TextField label={t('login.password')} type={show ? 'text' : 'password'} dir="ltr" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                  <Button variant="ghost" size="sm" leadingIcon={show ? EyeOff : Eye} aria-pressed={show} onClick={() => setShow((s) => !s)}>{t('login.show')}</Button>
                </div>
                {error && <p role="alert" className="rounded-sm bg-error-tint p-3 text-body-sm text-error">{error}</p>}
                <Button type="submit" block loading={busy} disabled={!email || !password}>{t('login.submit')}</Button>
                <div>
                  <button type="button" className="min-h-touch text-body-sm text-link underline underline-offset-4" aria-expanded={forgot} onClick={() => setForgot((f) => !f)}>{t('login.forgot')}</button>
                  {forgot && <p className="text-body-sm text-text-secondary">{t('login.forgotBody')}</p>}
                </div>
              </form>
              )
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
