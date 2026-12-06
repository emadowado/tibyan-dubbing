import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Ban, Flag, Link as LinkIcon, PackageOpen, RotateCcw } from 'lucide-react'
import { Button, EmptyState, Select, Switch, Tabs, TextArea, useToast } from '../../components'
import { call, useAuth, useQ } from '../api'
import { useAT, type AKey } from '../i18n'
import { Example, LectureBadge, Loaded, Page, Ts, useErrText, When } from '../ui'
import NawazilTab from './Nawazil'
import DubInbox from './DubInbox'
import { MAAJEM_TABS, SubNav } from '../dash'

type Unanswered = { id: number; question: string; lang: string; count: number; last_asked: string | null; status: string | null; linked_lecture_id: number | null; linked_lecture_title: string | null; added_to_report: boolean; topic: string | null }
type Citation = { lecture_id: number; lecture_title: string; start_seconds: number; excerpt: string | null }
type Report = { id: number; reference: string | null; kind: string; reason: string | null; text: string | null; status: string; created_at: string; answer: string; answer_lang: string | null; citations: Citation[] }
type Quality = { message_id: number; question: string | null; answer: string; lang: string | null; created_at: string; citations: Citation[]; uncited: boolean; verdict: string | null; notes: string | null }
type Scope = { lecture_id: number; title: string; status: string; enabled: boolean; segments: number; is_example: boolean }

const TABS = ['unanswered', 'nawazil', 'dubq', 'reports', 'quality', 'scope', 'settings'] as const
const dirOf = (l: string | null) => (l === 'ar' || l === 'ur' ? 'rtl' : 'ltr')

/** A-07 معاجم operations. */
export default function Maajem() {
  const { t, n } = useAT()
  const [sp, setSp] = useSearchParams()
  const tab = (TABS as readonly string[]).includes(sp.get('tab') ?? '') ? sp.get('tab')! : 'unanswered'
  const body = { unanswered: <UnansweredTab />, nawazil: <NawazilTab />, dubq: <DubInbox />, reports: <ReportsTab />, quality: <QualityTab />, scope: <ScopeTab />, settings: <SettingsTab /> }
  const pending = useQ<{ pending: number }>('/api/admin/maajem/nawazil?view=pending').data?.pending ?? 0
  const label = (x: string) => x === 'nawazil' ? (pending ? `${t('n.tab')} (${n(pending)})` : t('n.tab')) : t(`mj.tab.${x}` as AKey)
  return (
    <Page title={t('nav.maajem')}>
      <SubNav label={t('sub.maajem')} items={[...MAAJEM_TABS]} />
      <Tabs label={t('nav.maajem')} value={tab} onChange={(v) => setSp(new URLSearchParams({ tab: v }), { replace: true })}
        items={TABS.map((x) => ({ id: x, label: label(x), content: x === tab ? body[x] : null }))} />
    </Page>
  )
}

function useAct(reload: () => void) {
  const toast = useToast()
  const err = useErrText()
  const { t } = useAT()
  return async (method: 'PATCH' | 'POST' | 'PUT', path: string, body: unknown) => {
    try { await call(method, path, body); toast({ message: t('save.done') }); reload() } catch (e) { toast({ message: err(e) }) }
  }
}

function UnansweredTab() {
  const { t, n } = useAT()
  const { can } = useAuth()
  const [view, setView] = useState('open')
  const q = useQ<Unanswered[]>(`/api/admin/maajem/unanswered?view=${view}`)
  const lectures = useQ<Scope[]>(can('maajem_edit') ? '/api/admin/maajem/scope' : null)
  const act = useAct(q.reload)
  const [linking, setLinking] = useState<number | null>(null)
  const [pick, setPick] = useState('')
  const edit = can('maajem_edit')
  return (
    <div className="space-y-4">
      <div className="max-w-xs"><Select label={t('mj.view')} value={view} onChange={(e) => setView(e.target.value)}>
        {['open', 'needs_content', 'linked', 'ignored', 'all'].map((v) => <option key={v} value={v}>{t(`mj.v.${v}` as AKey)}</option>)}
      </Select></div>
      <Loaded q={q}>{(rows) => {
        if (!rows.length) return <EmptyState title={t('mj.noUnanswered')} />
        const groups = rows.reduce<Record<string, Unanswered[]>>((g, r) => ((g[r.topic ?? ''] ??= []).push(r), g), {})
        return (
          <div className="space-y-3">
            {Object.entries(groups).map(([topic, items]) => (
              <details key={topic} open className="rounded-lg border border-border-subtle bg-surface">
                <summary className="flex min-h-touch cursor-pointer items-center gap-2 px-4 text-body-sm font-semibold">{topic || t('mj.noTopic')} <span className="text-text-tertiary">({n(items.length)})</span></summary>
                <ul className="divide-y divide-border-subtle border-t border-border-subtle">
                  {items.map((r) => (
                    <li key={r.id} className="space-y-2 p-4">
                      <p lang={r.lang} dir={dirOf(r.lang)} className="text-body">{r.question}</p>
                      <p className="flex flex-wrap gap-x-4 text-caption text-text-secondary">
                        <span><bdi dir="ltr" className="uppercase">{r.lang}</bdi></span>
                        <span>{t('mj.count', { n: n(r.count) })}</span>
                        <span>{t('mj.lastAsked')}: <When iso={r.last_asked} /></span>
                        {r.status && <span>{t(`mj.v.${r.status}` as AKey)}</span>}
                        {r.linked_lecture_id && <Link className="text-link underline" to={`/admin/lectures/${r.linked_lecture_id}`}>{r.linked_lecture_title}</Link>}
                        {r.added_to_report && <span className="font-semibold">{t('mj.inReport')}</span>}
                      </p>
                      {edit && (
                        <div className="flex flex-wrap items-end gap-2">
                          {linking === r.id ? (
                            <>
                              <div className="min-w-56"><Select label={t('mj.pickLecture')} value={pick} onChange={(e) => setPick(e.target.value)}>
                                <option value="">—</option>{lectures.data?.map((l) => <option key={l.lecture_id} value={l.lecture_id}>{l.title}</option>)}
                              </Select></div>
                              <Button size="sm" disabled={!pick} onClick={() => void act('PATCH', `/api/admin/maajem/unanswered/${r.id}`, { action: 'link', lecture_id: Number(pick) }).then(() => setLinking(null))}>{t('mj.link')}</Button>
                              <Button size="sm" variant="ghost" onClick={() => setLinking(null)}>{t('cancel')}</Button>
                            </>
                          ) : (
                            <>
                              <Button size="sm" variant="secondary" leadingIcon={LinkIcon} onClick={() => { setLinking(r.id); setPick('') }}>{t('mj.link')}</Button>
                              <Button size="sm" variant="secondary" leadingIcon={PackageOpen} onClick={() => void act('PATCH', `/api/admin/maajem/unanswered/${r.id}`, { action: 'needs_content' })}>{t('mj.needs')}</Button>
                              <Button size="sm" variant="secondary" leadingIcon={Flag} onClick={() => void act('PATCH', `/api/admin/maajem/unanswered/${r.id}`, { action: r.added_to_report ? 'unreport' : 'report' })}>{r.added_to_report ? t('mj.unreport') : t('mj.report')}</Button>
                              {r.status ? <Button size="sm" variant="ghost" leadingIcon={RotateCcw} onClick={() => void act('PATCH', `/api/admin/maajem/unanswered/${r.id}`, { action: 'reopen' })}>{t('mj.reopen')}</Button>
                                : <Button size="sm" variant="ghost" leadingIcon={Ban} onClick={() => void act('PATCH', `/api/admin/maajem/unanswered/${r.id}`, { action: 'ignore' })}>{t('mj.ignore')}</Button>}
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        )
      }}</Loaded>
    </div>
  )
}

function Citations({ items }: { items: Citation[] }) {
  const { t } = useAT()
  if (!items.length) return <p className="text-caption text-warning">{t('mj.uncited')}</p>
  return <ul className="space-y-1 text-caption">{items.map((c, i) => <li key={i}><Link className="text-link underline" to={`/lecture/${c.lecture_id}?t=${c.start_seconds}`} target="_blank">{c.lecture_title} · <Ts ms={c.start_seconds * 1000} /></Link>{c.excerpt && <span className="block text-text-tertiary">«{c.excerpt}»</span>}</li>)}</ul>
}

function ReportsTab() {
  const { t } = useAT()
  const { can } = useAuth()
  const [status, setStatus] = useState('all')
  const q = useQ<Report[]>(`/api/admin/maajem/reports?status=${status}`)
  const act = useAct(q.reload)
  return (
    <div className="space-y-4">
      <div className="max-w-xs"><Select label={t('lec.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
        {['all', 'new', 'in_review', 'resolved'].map((v) => <option key={v} value={v}>{t(`rs.${v}` as AKey)}</option>)}
      </Select></div>
      <Loaded q={q}>{(rows) => rows.length ? (
        <ul className="space-y-3">{rows.map((r) => (
          <li key={r.id} className="space-y-2 rounded-lg border border-border-subtle bg-surface p-4">
            <div className="flex flex-wrap items-center gap-3 text-body-sm">
              <bdi dir="ltr" className="font-mono font-semibold">{r.reference ?? `#${r.id}`}</bdi>
              <span>{t(`fk.${r.kind}` as AKey)}</span>
              {r.reason && <span className="text-text-secondary">{t(`fr.${r.reason}` as AKey)}</span>}
              <span className="text-text-tertiary"><When iso={r.created_at} time /></span>
              <span className="font-semibold">{t(`rs.${r.status}` as AKey)}</span>
            </div>
            {r.text && <p className="rounded-sm bg-surface-sunken p-2 text-body-sm">{r.text}</p>}
            <details><summary className="min-h-touch cursor-pointer content-center text-body-sm text-link">{t('mj.answer')}</summary>
              <p lang={r.answer_lang ?? undefined} dir={dirOf(r.answer_lang)} className="whitespace-pre-wrap text-body-sm">{r.answer}</p>
              <Citations items={r.citations} />
            </details>
            {can('maajem_edit') && <div className="flex flex-wrap gap-2">
              {r.status !== 'in_review' && <Button size="sm" variant="secondary" onClick={() => void act('PATCH', `/api/admin/maajem/reports/${r.id}`, { status: 'in_review' })}>{t('rs.toReview')}</Button>}
              {r.status !== 'resolved' && <Button size="sm" onClick={() => void act('PATCH', `/api/admin/maajem/reports/${r.id}`, { status: 'resolved' })}>{t('rs.resolve')}</Button>}
            </div>}
          </li>
        ))}</ul>
      ) : <EmptyState title={t('mj.noReports')} />}</Loaded>
    </div>
  )
}

function QualityTab() {
  const { t } = useAT()
  const { can } = useAuth()
  const q = useQ<Quality[]>('/api/admin/maajem/quality')
  const act = useAct(q.reload)
  const [notes, setNotes] = useState<Record<number, string>>({})
  return (
    <Loaded q={q}>{(rows) => rows.length ? (
      <ul className="space-y-3">{rows.map((r) => (
        <li key={r.message_id} className="space-y-2 rounded-lg border border-border-subtle bg-surface p-4">
          {r.question && <p className="text-body-sm font-semibold">{r.question}</p>}
          <p lang={r.lang ?? undefined} dir={dirOf(r.lang)} className="whitespace-pre-wrap text-body-sm">{r.answer}</p>
          <Citations items={r.citations} />
          <p className="text-caption text-text-tertiary"><When iso={r.created_at} time />{r.verdict && <> · <span className="font-semibold text-text-primary">{t(`qv.${r.verdict}` as AKey)}</span></>}</p>
          {can('maajem_edit') && <>
            <TextArea label={t('mj.notes')} value={notes[r.message_id] ?? r.notes ?? ''} onChange={(e) => setNotes({ ...notes, [r.message_id]: e.target.value })} className="min-h-16" />
            <div className="flex flex-wrap gap-2">{(['citation_ok', 'citation_wrong', 'unsupported'] as const).map((v) => (
              <Button key={v} size="sm" variant={r.verdict === v ? 'primary' : 'secondary'} aria-pressed={r.verdict === v}
                onClick={() => void act('POST', `/api/admin/maajem/quality/${r.message_id}`, { verdict: v, notes: notes[r.message_id] ?? r.notes })}>{t(`qv.${v}` as AKey)}</Button>
            ))}</div>
          </>}
        </li>
      ))}</ul>
    ) : <EmptyState title={t('mj.noQuality')} />}</Loaded>
  )
}

function ScopeTab() {
  const { t, n } = useAT()
  const { can } = useAuth()
  const q = useQ<Scope[]>('/api/admin/maajem/scope')
  const act = useAct(q.reload)
  return (
    <Loaded q={q}>{(rows) => (
      <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
        {rows.map((r) => (
          <li key={r.lecture_id} className="flex flex-wrap items-center gap-3 px-4 py-2">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-body-sm font-medium">{r.title}<Example on={r.is_example} /></p>
              <p className="flex items-center gap-2 text-caption text-text-tertiary"><LectureBadge status={r.status} />{t('mj.segments', { n: n(r.segments) })}</p>
            </div>
            <Switch label={<span className="sr-only">{t('mj.scopeFor', { title: r.title })}</span>} checked={r.enabled} disabled={!can('maajem_edit')}
              onChange={(e) => void act('PUT', '/api/admin/maajem/scope', { lecture_id: r.lecture_id, enabled: e.target.checked })} />
          </li>
        ))}
      </ul>
    )}</Loaded>
  )
}

function SettingsTab() {
  const { t, n } = useAT()
  const q = useQ<{ rate_limit_per_hour: number; provider_configured: boolean; templates: Record<string, string>; referral: string; referral_channel: string | null }>('/api/admin/maajem/settings')
  return (
    <Loaded q={q}>{(s) => (
      <dl className="space-y-4">
        <div><dt className="text-label">{t('mj.rate')}</dt><dd className="text-body-sm">{t('mj.ratePer', { n: n(s.rate_limit_per_hour) })}</dd></div>
        <div><dt className="text-label">{t('mj.provider')}</dt><dd className="text-body-sm">{s.provider_configured ? t('yes') : t('no')}</dd></div>
        <div><dt className="text-label">{t('mj.referral')}</dt><dd lang="ar" dir="rtl" className="text-body-sm">{s.referral}</dd><dd className="text-caption text-text-tertiary">{t('mj.referralSlot')}: {s.referral_channel ?? t('mj.notProvided')}</dd></div>
        <div><dt className="text-label">{t('mj.templates')}</dt>
          {Object.entries(s.templates).map(([k, v]) => <dd key={k} lang="ar" dir="rtl" className="mt-2 whitespace-pre-wrap rounded-sm bg-surface-sunken p-2 text-body-sm">{v}</dd>)}
        </div>
        <p className="text-caption text-text-tertiary">{t('mj.readOnly')}</p>
      </dl>
    )}</Loaded>
  )
}
