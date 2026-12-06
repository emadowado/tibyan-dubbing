import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CircleCheck, CircleMinus, CircleX, Settings2, TriangleAlert } from 'lucide-react'
import { Button, ConfirmDialog, Switch, Tabs, TextArea, useToast, type IconComponent } from '../../components'
import { cx } from '../../lib/cx'
import { formatDateParts } from '../../lib/format'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { ChannelStatus } from '../dash'
import { Example, Loaded, Page, useErrText, When } from '../ui'

export type Check = { service: string; status: string; response_ms: number | null; checked_at?: string; detail: Record<string, string | number | null> }
type Full = Check & { days: Record<string, string>; notes: { note: string; at: string }[] }

const LOOK: Record<string, [IconComponent, string]> = {
  up: [CircleCheck, 'text-success'], configured: [Settings2, 'text-info'], degraded: [TriangleAlert, 'text-warning'],
  down: [CircleX, 'text-error'], not_configured: [CircleMinus, 'text-text-secondary'],
}

/** Status = icon + label (never colour alone). */
export function HealthStatus({ status }: { status: string }) {
  const { t } = useAT()
  const [I, tone] = LOOK[status] ?? LOOK.not_configured
  return <span className={cx('inline-flex items-center gap-1.5 text-body-sm font-medium', tone)}><I size={18} aria-hidden="true" />{t(`hs.${status}` as AKey)}</span>
}

const DAY_FILL: Record<string, string> = { up: 'bg-success', configured: 'bg-info', degraded: 'bg-warning [background-image:repeating-linear-gradient(45deg,transparent_0_3px,rgba(0,0,0,.25)_3px_5px)]', down: 'bg-error [background-image:repeating-linear-gradient(-45deg,transparent_0_2px,rgba(255,255,255,.5)_2px_4px)]' }

/** 30-day bar: one segment per day, colour + pattern; days without a stored check stay empty. */
function UptimeBar({ days }: { days: Record<string, string> }) {
  const { t, lang } = useAT()
  const keys = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10))
  return (
    <ol aria-label={t('health.history')} className="flex h-6 gap-[2px]">
      {keys.map((k) => {
        const s = days[k]
        const label = `${formatDateParts(new Date(k + 'T12:00:00Z'), lang, false).hijri}: ${s ? t(`hs.${s}` as AKey) : t('health.noData')}`
        return <li key={k} title={label} aria-label={label} className={cx('flex-1 rounded-[2px]', s ? DAY_FILL[s] ?? 'bg-border-strong' : 'border border-border-subtle')} />
      })}
    </ol>
  )
}

const TABS = ['checks', 'services', 'channels'] as const

/** A-11 Service health: real checks (DB ping, provider configured, disk, migration), the feature switches the visitor
 *  site reads, and per-language translation channels. */
export default function Health() {
  const { t } = useAT()
  const [sp, setSp] = useSearchParams()
  const tab = (TABS as readonly string[]).includes(sp.get('tab') ?? '') ? sp.get('tab')! : 'checks'
  const body = { checks: <ChecksTab />, services: <ServicesTab />, channels: <ChannelsTab /> }
  return (
    <Page title={t('nav.health')}>
      <Tabs label={t('nav.health')} value={tab} onChange={(v) => setSp(new URLSearchParams({ tab: v }), { replace: true })}
        items={TABS.map((x) => ({ id: x, label: t(`nav.${x}` as AKey), content: x === tab ? body[x] : null }))} />
    </Page>
  )
}

function ChecksTab() {
  const { t, n } = useAT()
  const { can } = useAuth()
  const q = useQ<{ services: Full[]; checked_at: string }>('/api/admin/health')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-text-secondary">{q.data && <>{t('health.lastCheck')}: <When iso={q.data.checked_at} time /></>}</p>
        <Button variant="secondary" onClick={q.reload} loading={q.loading && !!q.data}>{t('health.recheck')}</Button>
      </div>
      <Loaded q={q}>{(d) => (
        <>
                    <ul className="grid gap-4 xl:grid-cols-2">
            {d.services.map((s) => (
              <li key={s.service} className="space-y-3 rounded-lg border border-border-subtle bg-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-h3">{t(`svc.${s.service}` as AKey)}</h2>
                  <HealthStatus status={s.status} />
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body-sm">
                  <dt className="text-text-tertiary">{t('health.response')}</dt>
                  <dd>{s.response_ms == null ? '—' : t('health.ms', { n: n(s.response_ms) })}</dd>
                  {Object.entries(s.detail).filter(([, v]) => v != null).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-text-tertiary">{t(`hd.${k}` as AKey)}</dt>
                      <dd>{typeof v === 'number' ? n(v) : <bdi dir="ltr">{String(t(`hv.${v}` as AKey) === `hv.${v}` ? v : t(`hv.${v}` as AKey))}</bdi>}</dd>
                    </div>
                  ))}
                </dl>
                <UptimeBar days={s.days} />
                {!!s.notes.length && (
                  <ul className="space-y-1 border-t border-border-subtle pt-2 text-body-sm">
                    {s.notes.map((x, i) => <li key={i}><span className="text-text-tertiary"><When iso={x.at} /></span> — {x.note}</li>)}
                  </ul>
                )}
                {can('health_edit') && <NoteForm service={s.service} onDone={q.reload} />}
              </li>
            ))}
          </ul>
        </>
      )}</Loaded>
    </div>
  )
}

type Sw = { key: string; old_id: string; name: string; name_en: string; enabled: boolean; default: boolean; linked: string | null; updated_by: string | null; updated_at: string | null }

/** «الخدمات» (old T6-a): real switches read by the visitor site through /api/public/config. Turning off a switch that
 *  is linked to a live feature asks first; unlinked ones say so instead of pretending. */
function ServicesTab() {
  const { t, lang } = useAT()
  const { can } = useAuth()
  const toast = useToast()
  const err = useErrText()
  const q = useQ<Sw[]>('/api/admin/feature-switches')
  const [ask, setAsk] = useState<Sw | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const name = (s: Sw) => (lang === 'en' ? s.name_en : s.name)
  const set = async (s: Sw, enabled: boolean) => {
    setBusy(s.key)
    try { await call('PATCH', `/api/admin/feature-switches/${s.key}`, { enabled }); toast({ message: t('save.done') }); q.reload() }
    catch (e) { toast({ message: err(e) }) } finally { setBusy(null); setAsk(null) }
  }
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-body-sm text-text-secondary">{t('s.help')}</p>
      <Loaded q={q}>{(rows) => (
        <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
          {rows.map((s) => (
            <li key={s.key} className="space-y-1 p-4">
              <Switch label={<span className="font-semibold">{name(s)}</span>} checked={s.enabled} disabled={!can('health_edit') || busy === s.key}
                onChange={(e) => (!e.target.checked && s.linked ? setAsk(s) : void set(s, e.target.checked))} />
              <p className="flex flex-wrap gap-x-4 text-caption text-text-secondary">
                <span>{s.enabled ? t('s.on') : t('s.off')}</span>
                <span>{s.linked ? t(`s.linked.${s.linked}` as AKey) : t('s.unlinked')}</span>
                <span>{t('s.default')}: {s.default ? t('s.on') : t('s.off')}</span>
                {s.updated_at && <span>{t('s.changed', { name: s.updated_by ?? '—', d: '' })}<When iso={s.updated_at} /></span>}
              </p>
            </li>
          ))}
        </ul>
      )}</Loaded>
      <ConfirmDialog open={!!ask} onClose={() => setAsk(null)} onConfirm={() => ask && void set(ask, false)} danger loading={!!busy}
        title={ask ? t('s.confirmTitle', { name: name(ask) }) : ''} body={t('s.confirmBody')} confirmLabel={t('s.disable')} cancelLabel={t('cancel')} />
    </div>
  )
}

type Channel = { code: string; name: string; name_en: string; dir: string; status: string; published: number; waiting: number; last_check: string | null
  incident: { note: string; at: string } | null; example: boolean }

/** «قنوات الترجمة» (old T6-b): technical state per language from the real caption and dubbing tracks. */
function ChannelsTab() {
  const { t, n, lang } = useAT()
  const { can } = useAuth()
  const q = useQ<Channel[]>('/api/admin/translation-channels')
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-body-sm text-text-secondary">{t('ch.help')}</p>
      <Loaded q={q}>{(rows) => (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((c) => (
            <li key={c.code} className="space-y-2 rounded-lg border border-border-subtle bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-h3"><bdi lang={c.code} dir={c.dir}>{lang === 'en' ? c.name_en : c.name}</bdi> <Example on={c.example} /></h2>
                <ChannelStatus status={c.status} />
              </div>
              <p className="flex flex-wrap gap-x-4 text-caption text-text-secondary">
                <span>{t('ch.published', { n: n(c.published) })}</span>
                <span>{t('ch.waiting', { n: n(c.waiting) })}</span>
                {c.last_check && <span>{t('ch.lastCheck', { d: '' })}<When iso={c.last_check} /></span>}
              </p>
              {c.incident && <p className="border-t border-border-subtle pt-2 text-body-sm"><span className="text-text-tertiary"><When iso={c.incident.at} /></span> — {c.incident.note}</p>}
              {can('health_edit') && <NoteForm service={c.code} url={`/api/admin/translation-channels/${c.code}/incident`} label={t('ch.addIncident')} onDone={q.reload} />}
            </li>
          ))}
        </ul>
      )}</Loaded>
    </div>
  )
}

function NoteForm({ service, onDone, url, label }: { service: string; onDone: () => void; url?: string; label?: string }) {
  const { t } = useAT()
  const toast = useToast()
  const err = useErrText()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>{label ?? t('health.addNote')}</Button>
  return (
    <form className="space-y-2" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      try { await call('POST', url ?? `/api/admin/health/${service}/note`, { note }); setNote(''); setOpen(false); onDone() } catch (x) { toast({ message: err(x) }) } finally { setBusy(false) }
    }}>
      <TextArea label={t('health.note')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      <div className="flex gap-2"><Button type="submit" size="sm" loading={busy} disabled={!note.trim()}>{t('save')}</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button></div>
    </form>
  )
}
