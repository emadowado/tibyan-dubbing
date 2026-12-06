import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Button, TextField, useToast } from '../../components'
import { call, useQ } from '../api'
import { useAT } from '../i18n'
import { Loaded, useErrText } from '../ui'

/** «التحقق بخطوتين» (old L2): enrol with an authenticator app, confirm with a code, turn off with a code. The key is
 *  shown once, as text (no QR library in this version: the app's «إدخال المفتاح» option takes it). */
export function TotpSection() {
  const { t } = useAT()
  const toast = useToast()
  const err = useErrText()
  const q = useQ<{ enabled: boolean }>('/api/admin/auth/totp')
  const [secret, setSecret] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (path: string, after: (r: { secret?: string }) => void) => {
    setBusy(true)
    try { after((await call<{ secret?: string }>('POST', path, path.endsWith('enroll') ? {} : { code })) ?? {}); setCode('') }
    catch (e) { toast({ message: err(e) }) } finally { setBusy(false) }
  }
  const codeField = <TextField label={t('totp.code')} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
  return (
    <section aria-labelledby="totp-h" className="max-w-md space-y-3">
      <h2 id="totp-h" className="text-h3">{t('totp.title')}</h2>
      <Loaded q={q}>{(s) => (
        <>
          <p className="text-body-sm text-text-secondary">{s.enabled ? t('totp.on') : t('totp.off')}</p>
          {s.enabled ? (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void go('/api/admin/auth/totp/disable', () => { toast({ message: t('save.done') }); q.reload() }) }}>
              {codeField}
              <Button type="submit" variant="secondary" loading={busy} disabled={code.length !== 6}>{t('totp.disable')}</Button>
            </form>
          ) : secret ? (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void go('/api/admin/auth/totp/confirm', () => { setSecret(null); toast({ message: t('save.done') }); q.reload() }) }}>
              <p className="text-body-sm">{t('totp.secret')}</p>
              <p dir="ltr" className="select-all break-all rounded-sm bg-surface-sunken p-3 font-mono text-body">{secret}</p>
              {codeField}
              <Button type="submit" loading={busy} disabled={code.length !== 6}>{t('totp.confirm')}</Button>
            </form>
          ) : (
            <Button variant="secondary" loading={busy} onClick={() => void go('/api/admin/auth/totp/enroll', (r) => setSecret(r.secret ?? null))}>{t('totp.enroll')}</Button>
          )}
        </>
      )}</Loaded>
    </section>
  )
}

/** Inline markdown for the register: `code` and **bold** only (the file is ours, but nothing is injected as HTML). */
function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('`') ? <code key={i} dir="ltr" className="rounded-xs bg-surface-sunken px-1 text-caption">{p.slice(1, -1)}</code>
      : p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p)
}

/** «حول» (A-10): the migration register (docs/admin-migration-register.md), served by the API and shown as tables. */
export function AboutSection() {
  const { t } = useAT()
  const q = useQ<{ markdown: string }>('/api/admin/docs/migration-register')
  const ref = useRef<HTMLElement>(null)
  const { hash } = useLocation()
  useEffect(() => { if (hash === '#about' && q.data) ref.current?.scrollIntoView({ block: 'start' }) }, [hash, q.data])
  return (
    <section id="about" ref={ref} aria-labelledby="about-h" className="scroll-mt-20 space-y-3">
      <h2 id="about-h" className="text-h3">{t('about.title')}</h2>
      <p className="text-body-sm text-text-secondary">{t('about.help')}</p>
      <Loaded q={q}>{(d) => {
        const blocks: ReactNode[] = []
        let rows: string[][] = []
        const flush = () => {
          if (!rows.length) return
          const [head, , ...body] = rows
          blocks.push(
            <div key={blocks.length} className="overflow-x-auto rounded-md border border-border-subtle">
              <table className="w-full text-body-sm">
                <thead className="bg-surface-sunken"><tr>{head.map((h, i) => <th key={i} scope="col" className="px-3 py-2 text-start font-semibold">{inline(h)}</th>)}</tr></thead>
                <tbody>{body.map((r, i) => <tr key={i} className="border-t border-border-subtle">{r.map((c, j) => <td key={j} className="px-3 py-2 align-top">{inline(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>)
          rows = []
        }
        for (const line of d.markdown.split('\n')) {
          if (line.startsWith('|')) { rows.push(line.split('|').slice(1, -1).map((c) => c.trim())); continue }
          flush()
          if (line.startsWith('#')) blocks.push(<h3 key={blocks.length} className="pt-2 font-semibold">{inline(line.replace(/^#+\s*/, ''))}</h3>)
          else if (line.trim()) blocks.push(<p key={blocks.length} className="max-w-prose text-body-sm">{inline(line)}</p>)
        }
        flush()
        return <div className="space-y-3">{blocks}</div>
      }}</Loaded>
    </section>
  )
}
