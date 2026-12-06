import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown } from 'lucide-react'
import { AssistantBubble, Banner, BottomSheet, Button, EmptyState, MaajimMark, Radio, ScopeChip, UserBubble, useToast, type AssistantKind } from '../../components'
import { pick, useLang } from '../../i18n'
import { useApi, type LectureDetail, type LecturePage } from '../../lib/api'
import { cx } from '../../lib/cx'
import { formatNumber } from '../../lib/format'
import {
  chat, ChatHttpError, loadConversation, loadDraft, saveDraft, sendFeedback, type ApiCitation, type ResponseType, type Suggestion,
} from '../../lib/maajem'
import { useOnline } from '../../lib/useOnline'
import { Quiz } from '../ZubdaSection'
import { AnswerText, Composer, FeedbackSheet, SourceCards, type FeedbackKind } from './parts'

type Msg = {
  key: string; role: 'user' | 'assistant'; text: string; status: 'streaming' | 'done' | 'error' | 'stopped'
  rtype?: ResponseType; citations: ApiCitation[]; suggestions: Suggestion[]; messageId?: number; quizLectureId?: number | null
  feedback?: 'up' | 'down'; query?: string; slow?: boolean
}
type Scope = { type: 'all' } | { type: 'lecture'; lecture_id: number }
let seq = 0
// unique across hot reloads too (a bare counter restarts at 1 while old messages stay in state → duplicate React keys)
const RUN = Date.now().toString(36)
const uid = () => `m${RUN}-${++seq}`

const KIND: Partial<Record<ResponseType, AssistantKind>> = { personal_fatwa: 'referral', refused: 'refusal', out_of_scope: 'refusal', not_found: 'not_found' }

/** One معاجم surface (spec §5): used by the /maajem page and the 400px lecture side panel. Scope locks after the first
 *  message; every answer comes from the server (never a client fallback). */
export function Chat({ lectureId, conversationId, onConversation, onScope, onDone, compact }: {
  lectureId?: number | null
  conversationId?: string | null
  onConversation?: (id: string) => void
  /** scope picked in the sheet (the page reflects it in the URL) */
  onScope?: (lectureId: number | null) => void
  onDone?: () => void
  /** lecture side panel: tighter spacing, scope fixed to the lecture */
  compact?: boolean
}) {
  const { t, lang } = useLang()
  const toast = useToast()
  const online = useOnline()
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [convId, setConvId] = useState<string | null>(conversationId ?? null)
  const [scopeLecture, setScopeLecture] = useState<number | null>(lectureId ?? null)
  const scopeKey = scopeLecture ? `lecture:${scopeLecture}` : 'all'
  const [draft, setDraftState] = useState(() => loadDraft(scopeKey))
  const [streaming, setStreaming] = useState(false)
  const [retryAfter, setRetryAfter] = useState<number | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [sheet, setSheet] = useState(false)
  const [fb, setFb] = useState<{ kind: FeedbackKind; msg: Msg } | null>(null)
  const [announce, setAnnounce] = useState('')
  const [farFromEnd, setFarFromEnd] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const { data: lec } = useApi<LectureDetail>(scopeLecture ? `/api/lectures/${scopeLecture}` : null)
  const lecture = lec && lec.id === scopeLecture ? lec : undefined
  const lectureTitle = lecture ? pick(lecture.title_ar, lecture.title_translations, lang).text : undefined
  const locked = msgs.length > 0 || !!convId || !!compact // the lecture side panel is always scoped to its lecture
  const emptyScope = !!lecture && !lecture.language_tracks.some((x) => x.transcript)

  const setDraft = (v: string) => { setDraftState(v); saveDraft(scopeKey, v) }
  const patch = (key: string, f: Partial<Msg> | ((m: Msg) => Partial<Msg>)) =>
    setMsgs((ms) => ms.map((m) => (m.key === key ? { ...m, ...(typeof f === 'function' ? f(m) : f) } : m)))

  // reopen a stored conversation (server-side memory)
  useEffect(() => {
    if (!conversationId) return
    loadConversation(conversationId).then((c) => {
      setScopeLecture(c.scope.lecture_id)
      setMsgs(c.messages.map((m) => ({
        key: uid(), role: m.role, text: m.text, status: 'done', rtype: m.response_type ?? undefined, citations: m.citations, suggestions: [],
        messageId: m.role === 'assistant' ? m.id : undefined,
      })))
    }, () => setLoadError(true))
  }, [conversationId])

  useEffect(() => () => abort.current?.abort(), [])
  // 429: the composer reopens once the server's Retry-After has passed
  useEffect(() => {
    if (retryAfter === null) return
    const id = setTimeout(() => setRetryAfter(null), retryAfter * 1000)
    return () => clearTimeout(id)
  }, [retryAfter])

  const toEnd = () => list.current?.scrollTo({ top: list.current.scrollHeight })
  const onScroll = () => {
    const el = list.current
    if (el) setFarFromEnd(el.scrollHeight - el.scrollTop - el.clientHeight > 120)
  }

  const send = useCallback(async (raw: string) => {
    const q = raw.trim()
    if (!q || streaming) return
    const ak = uid(), uk = uid() // outside the updater: StrictMode runs updaters twice
    setMsgs((ms) => [...ms, { key: uk, role: 'user', text: q, status: 'done', citations: [], suggestions: [] },
      { key: ak, role: 'assistant', text: '', status: 'streaming', citations: [], suggestions: [], query: q }])
    setDraft('')
    setStreaming(true)
    requestAnimationFrame(toEnd) // the start of the answer is in view; streaming never scrolls past it
    const ac = new AbortController()
    abort.current = ac
    const slow = setTimeout(() => patch(ak, (m) => (m.text ? {} : { slow: true })), 10_000)
    const scope: Scope = scopeLecture ? { type: 'lecture', lecture_id: scopeLecture } : { type: 'all' }
    try {
      for await (const ev of chat({ query: q, conversation_id: convId, scope, ui_language: lang }, ac.signal)) {
        if (ev.event === 'meta') {
          setConvId(ev.data.conversation_id)
          onConversation?.(ev.data.conversation_id)
          patch(ak, { rtype: ev.data.response_type, quizLectureId: ev.data.quiz_lecture_id })
        } else if (ev.event === 'delta') {
          patch(ak, (m) => ({ text: m.text + ev.data.text, slow: false }))
        } else if (ev.event === 'citations') {
          patch(ak, { citations: ev.data })
        } else if (ev.event === 'suggestions') {
          patch(ak, { suggestions: ev.data })
        } else if (ev.event === 'done') {
          const d = ev.data
          patch(ak, (m) => {
            const text = d.text ?? m.text
            setAnnounce(`${t('maajem.answerDone')} ${text.replace(/[*#_`]/g, '')}`)
            return { status: 'done', messageId: d.message_id, rtype: d.response_type, text, ...(d.text ? { citations: [] } : {}) }
          })
          onDone?.()
        } else if (ev.event === 'error') {
          patch(ak, { status: 'error', text: '', rtype: 'unavailable' })
        }
      }
    } catch (e) {
      if (ac.signal.aborted) patch(ak, { status: 'stopped' })
      else if (e instanceof ChatHttpError && e.status === 429) {
        setMsgs((ms) => ms.slice(0, -2)) // the question goes back into the composer: the draft is kept
        setDraft(q)
        setRetryAfter(e.retryAfter ?? 60)
      } else patch(ak, { status: 'error', text: '', rtype: e instanceof ChatHttpError && e.status === 503 ? 'unavailable' : undefined })
    } finally {
      clearTimeout(slow)
      setStreaming(false)
      abort.current = null
    }
  }, [streaming, scopeLecture, convId, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  const retry = (m: Msg) => {
    setMsgs((ms) => ms.slice(0, ms.findIndex((x) => x.key === m.key) - 1))
    void send(m.query ?? '')
  }
  const copy = (m: Msg) => navigator.clipboard.writeText(m.text).then(() => toast({ message: t('maajem.copied') }), () => toast({ message: t('maajem.copyFailed') }))
  const share = (m: Msg) => {
    if (!('share' in navigator)) return void copy(m)
    navigator.share({ text: m.text }).catch((e) => { if (e?.name !== 'AbortError') void copy(m) })
  }
  const helpful = async (m: Msg) => {
    try {
      await sendFeedback({ conversation_id: convId!, message_id: m.messageId!, kind: 'helpful' })
      patch(m.key, { feedback: 'up' })
      toast({ message: t('maajem.thanks') })
    } catch {
      toast({ message: t('maajem.reportFail') })
    }
  }
  const submitFeedback = async (reason: Parameters<typeof sendFeedback>[0]['reason'], text: string) => {
    if (!fb) return
    try {
      const r = await sendFeedback({ conversation_id: convId!, message_id: fb.msg.messageId!, kind: fb.kind, reason, text })
      if (fb.kind === 'not_helpful') patch(fb.msg.key, { feedback: 'down' })
      toast({ message: t('maajem.reportOk', { ref: r.reference_number }) })
      setFb(null)
    } catch {
      toast({ message: t('maajem.reportFail') })
    }
  }

  const minutes = retryAfter !== null ? Math.ceil(retryAfter / 60) : 0
  const time = t('maajem.minutes', { count: minutes, n: formatNumber(minutes, lang) })
  const labels = useMemo(() => ({
    you: t('maajem.you'), name: t('maajem.name'), typing: t('maajem.typing'), slow: t('maajem.slow'), uncited: t('maajem.uncited'),
    moreSources: (n: string) => t('maajem.moreSources', { n }), retry: t('maajem.retry'), copy: t('maajem.copy'), share: t('maajem.share'),
    helpful: t('maajem.helpful'), notHelpful: t('maajem.notHelpful'), report: t('maajem.report'),
  }), [t])
  const suggest = (s: { text: string; fill?: boolean }) => {
    if (s.fill) setDraft(s.text)
    else void send(s.text)
    document.getElementById('maajem-composer')?.focus({ preventScroll: true })
  }
  const intro = [
    ...(scopeLecture ? [{ text: t('maajem.sSummary') }] : []),
    { text: t('maajem.sAskFill'), label: t('maajem.sAsk'), fill: true },
    { text: t('maajem.sList') },
    ...(lecture?.quiz_published ? [{ text: t('maajem.sQuiz') }] : []),
  ]
  const last = msgs[msgs.length - 1]

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {retryAfter !== null && <Banner kind="rate-limited" message={t('maajem.rateLimited', { time })} />}
      {!online && <Banner kind="offline" message={t('maajem.offline')} />}
      <div className={cx('sticky top-0 z-sticky shrink-0 border-b border-border-subtle bg-bg px-4', compact ? 'py-1' : 'py-2')}>
        <ScopeChip lectureTitle={lectureTitle} locked={locked} onClick={() => setSheet(true)}
          labels={{ prefix: t('maajem.scopePrefix'), all: t('maajem.scopeAll'), lesson: t('maajem.scopeLesson'), locked: t('maajem.scopeLocked') }} />
      </div>

      <div ref={list} onScroll={onScroll} data-scroll className="relative min-h-0 flex-1 overflow-y-auto">
        <div className={cx('mx-auto flex max-w-[800px] flex-col gap-3 px-4 py-4', compact && 'px-3')}>
          {loadError && <EmptyState title={t('maajem.loadError')} />}
          {!msgs.length && !loadError && (emptyScope ? (
            <EmptyState title={t('maajem.emptyScope')} action={!compact && <Button variant="secondary" onClick={() => { setScopeLecture(null); onScope?.(null) }}>{t('maajem.emptyScopeAction')}</Button>} />
          ) : (
            <section className="flex flex-col items-center gap-3 py-6 text-center">
              <MaajimMark size={compact ? 48 : 64} className="text-link" />
              <h2 className="text-h2">{t('maajem.welcome')}</h2>
              <p className="max-w-[48ch] text-body text-text-secondary">{t('maajem.capability')}</p>
              <div className={cx('grid w-full gap-2', !compact && 'xl:grid-cols-2')}>
                {intro.map((s) => <Button key={s.text} variant="tonal" block onClick={() => suggest(s)}>{'label' in s ? s.label : s.text}</Button>)}
              </div>
              <p className="text-caption text-text-tertiary">{t('maajem.disclaimer')}</p>
            </section>
          ))}

          {msgs.map((m) => m.role === 'user' ? (
            <UserBubble key={m.key} you={labels.you}>{m.text}</UserBubble>
          ) : (
            <AssistantBubble
              key={m.key}
              lang={lang}
              labels={labels}
              slow={m.slow}
              kind={m.status === 'streaming' ? 'streaming' : m.status === 'error' ? 'error' : KIND[m.rtype!] ?? 'answer'}
              cited={m.status === 'done' && (m.rtype === 'lesson_answer' || m.rtype === 'lesson_fatwa')}
              citations={m.citations.map((c) => ({ lectureId: String(c.lecture_id), lectureTitle: c.lecture_title, start: c.start_seconds, excerpt: c.excerpt ?? undefined }))}
              citationLabel={t('lecture.citation')}
              excerptLabel={t('zubda.excerpt')}
              feedback={m.feedback}
              onRetry={m.status === 'error' && m.query ? () => retry(m) : undefined}
              {...(m.status === 'done' && m.messageId && m.rtype !== 'greeting' ? {
                onCopy: () => void copy(m), onShare: () => share(m), onHelpful: () => void helpful(m),
                onNotHelpful: () => setFb({ kind: 'not_helpful', msg: m }), onReport: () => setFb({ kind: 'report', msg: m }),
              } : {})}
              footer={<>
                {m.citations.length > 0 && m.status === 'done' && <SourceCards citations={m.citations} />}
                {m.quizLectureId && lecture?.id === m.quizLectureId && m.status === 'done' && <div className="mt-2"><Quiz l={lecture} /></div>}
                {m === last && m.status === 'done' && m.suggestions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.suggestions.map((s) => s.lecture_id
                      ? <Link key={s.text} to={`/lecture/${s.lecture_id}`} lang="ar" className="inline-flex min-h-touch items-center rounded-pill bg-surface-tint px-3 text-label text-link">{s.text}</Link>
                      : <Button key={s.text} size="sm" variant="tonal" onClick={() => suggest({ text: s.text, fill: s.text.includes('…') })}>{s.text}</Button>)}
                  </div>
                )}
              </>}
            >
              {m.status === 'error' ? (
                <>
                  <p>{t(m.rtype === 'unavailable' ? 'maajem.unavailable' : 'maajem.networkError')}</p>
                  {lecture?.zubda_published && <Link to={`/lecture/${lecture.id}/zubda`} className="text-link underline">{t('maajem.zubdaCached')}</Link>}
                </>
              ) : m.text ? (
                <>
                  <AnswerText text={m.text} />
                  {m.status === 'stopped' && <p className="text-caption text-text-tertiary">{t('maajem.stopped')}</p>}
                </>
              ) : m.status === 'stopped' ? <p className="text-caption text-text-tertiary">{t('maajem.stopped')}</p> : null}
            </AssistantBubble>
          ))}
        </div>
      </div>

      {farFromEnd && streaming && (
        <Button size="sm" variant="secondary" leadingIcon={ArrowDown} onClick={toEnd} className="absolute bottom-20 start-1/2 z-sticky -translate-x-1/2 rtl:translate-x-1/2">
          {t('maajem.jumpLatest')}
        </Button>
      )}
      <p aria-live="polite" className="sr-only">{announce}</p>
      <Composer
        value={draft}
        onChange={setDraft}
        onSend={() => void send(draft)}
        onStop={() => abort.current?.abort()}
        streaming={streaming}
        disabled={retryAfter !== null || !online || (emptyScope && !msgs.length) || loadError}
        hint={retryAfter !== null ? t('maajem.retryIn', { time }) : undefined}
      />

      <ScopeSheet open={sheet} onClose={() => setSheet(false)} value={scopeLecture} current={lecture}
        onPick={(id) => { setSheet(false); setScopeLecture(id); setDraftState(loadDraft(id ? `lecture:${id}` : 'all')); onScope?.(id) }} />
      <FeedbackSheet kind={fb?.kind ?? null} onClose={() => setFb(null)} onSubmit={submitFeedback} />
    </div>
  )
}

/** C-33 scope sheet: all lessons, or one published lesson with a transcript. Only before the first message. */
function ScopeSheet({ open, onClose, value, current, onPick }: { open: boolean; onClose: () => void; value: number | null; current?: LectureDetail; onPick: (id: number | null) => void }) {
  const { t, lang } = useLang()
  const { data } = useApi<LecturePage>(open ? '/api/lectures?page_size=50' : null)
  const items = (data?.items ?? []).filter((x) => x.languages.includes('ar'))
  if (current && !items.some((x) => x.id === current.id)) items.unshift(current)
  return (
    <BottomSheet open={open} onClose={onClose} title={t('maajem.scopeSheet')} closeLabel={t('shell.close')}>
      <fieldset className="space-y-1">
        <legend className="sr-only">{t('maajem.scopeSheet')}</legend>
        <Radio name="maajem-scope" label={t('maajem.scopeAll')} checked={value === null} onChange={() => onPick(null)} />
        {items.map((x) => <Radio key={x.id} name="maajem-scope" label={pick(x.title_ar, x.title_translations, lang).text} checked={value === x.id} onChange={() => onPick(x.id)} />)}
      </fieldset>
    </BottomSheet>
  )
}
