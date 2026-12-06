import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import Markdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import { Mic, SendHorizontal, Square } from 'lucide-react'
import { BottomSheet, Button, IconButton, Radio, TextArea } from '../../components'
import { citationHref } from '../../components/citations'
import { useLang } from '../../i18n'
import { formatDuration, localDigits } from '../../lib/format'
import type { ApiCitation, FeedbackReason } from '../../lib/maajem'

/** Server text as Markdown: raw HTML skipped, sanitised, only paragraphs / lists / bold / headings ≤ h3 (spec §5.8). */
const ALLOWED = ['p', 'ul', 'ol', 'li', 'strong', 'em', 'h1', 'h2', 'h3', 'br']
const H = ({ children }: { children?: React.ReactNode }) => <h3 className="text-h3">{children}</h3>
export function AnswerText({ text }: { text: string }) {
  return (
    <Markdown
      skipHtml
      rehypePlugins={[rehypeSanitize]}
      allowedElements={ALLOWED}
      unwrapDisallowed
      components={{ h1: H, h2: H, h3: H, ul: ({ children }) => <ul className="list-disc space-y-1 ps-5">{children}</ul>, ol: ({ children }) => <ol className="list-decimal space-y-1 ps-5">{children}</ol> }}
    >
      {text}
    </Markdown>
  )
}

/** Source cards (spec §5.5): lecture title, timestamp, excerpt (Arabic stays Arabic), «تشغيل من ١٢:٣٤». */
export function SourceCards({ citations }: { citations: ApiCitation[] }) {
  const { t, lang } = useLang()
  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-touch cursor-pointer items-center text-label text-link">{t('maajem.sources')}</summary>
      <ul className="mt-1 space-y-2">
        {citations.map((c) => {
          const time = localDigits(formatDuration(c.start_seconds), lang)
          return (
            <li key={`${c.lecture_id}-${c.start_seconds}`} className="rounded-md border border-border-subtle bg-surface px-4 py-3">
              <p lang="ar" className="text-body-sm font-medium">{c.lecture_title}</p>
              {c.excerpt && <p lang="ar" dir="rtl" className="mt-1 line-clamp-4 text-body-sm text-text-secondary"><bdi>{c.excerpt}</bdi></p>}
              <Link to={citationHref({ lectureId: String(c.lecture_id), lectureTitle: c.lecture_title, start: c.start_seconds })} className="inline-flex min-h-touch items-center text-label text-link">
                {t('maajem.playFrom', { time })}
              </Link>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

export type FeedbackKind = 'not_helpful' | 'report'
const REASONS: [FeedbackReason, string][] = [['inaccurate', 'rInaccurate'], ['citation_mismatch', 'rCitation'], ['not_answered', 'rNotAnswered'], ['other', 'rOther']]

/** «غير مفيد» / «إبلاغ عن خطأ» sheet (spec §5.8): reasons + optional text. */
export function FeedbackSheet({ kind, onClose, onSubmit }: { kind: FeedbackKind | null; onClose: () => void; onSubmit: (reason: FeedbackReason, text: string) => Promise<void> }) {
  const { t } = useLang()
  const [reason, setReason] = useState<FeedbackReason>('inaccurate')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (kind) { setReason('inaccurate'); setText('') } }, [kind])
  const submit = async () => {
    setBusy(true)
    try { await onSubmit(reason, text) } finally { setBusy(false) }
  }
  return (
    <BottomSheet open={!!kind} onClose={onClose} title={t(kind === 'report' ? 'maajem.reportTitle' : 'maajem.feedbackTitle')} closeLabel={t('shell.close')}
      footer={<Button onClick={() => void submit()} loading={busy}>{t('maajem.submit')}</Button>}>
      <fieldset className="space-y-1">
        <legend className="sr-only">{t('maajem.feedbackTitle')}</legend>
        {REASONS.map(([v, k]) => <Radio key={v} name="maajem-reason" label={t(`maajem.${k}`)} checked={reason === v} onChange={() => setReason(v)} />)}
      </fieldset>
      <TextArea label={t('maajem.feedbackText')} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} className="mt-3" />
    </BottomSheet>
  )
}

type Recognition = { lang: string; interimResults: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null }
const SPEECH_LANG: Record<string, string> = { ar: 'ar-SA', en: 'en-US', ur: 'ur-PK', id: 'id-ID', tr: 'tr-TR', fr: 'fr-FR' }
const speechCtor = () => (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition

/** Composer (spec §5.2): textarea auto-grows 1→5 lines, Enter sends (Shift+Enter new line), «إيقاف» replaces send while
 *  streaming, mic only where the Web Speech API exists. */
export function Composer({ value, onChange, onSend, onStop, streaming, disabled, hint }: {
  value: string; onChange: (v: string) => void; onSend: () => void; onStop: () => void; streaming: boolean; disabled?: boolean; hint?: string
}) {
  const { t, lang } = useLang()
  const ref = useRef<HTMLTextAreaElement>(null)
  const [listening, setListening] = useState(false)
  const rec = useRef<Recognition | null>(null)
  const Speech = speechCtor()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const line = parseFloat(getComputedStyle(el).lineHeight) || 24
    const max = line * 5 + 24
    el.style.height = `${Math.min(el.scrollHeight, max)}px`
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden'
  }, [value])
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (!streaming && !disabled && value.trim()) onSend()
    }
  }
  const mic = () => {
    if (!Speech) return
    if (listening) return rec.current?.stop()
    const r = new Speech()
    r.lang = SPEECH_LANG[lang] ?? 'ar-SA'
    r.interimResults = false
    r.onresult = (e) => onChange(`${value}${value ? ' ' : ''}${Array.from(e.results).map((x) => x[0].transcript).join(' ')}`)
    r.onend = () => setListening(false)
    rec.current = r
    setListening(true)
    r.start()
  }
  return (
    <div className="border-t border-border-subtle bg-surface px-3 pt-2 pb-[max(8px,env(safe-area-inset-bottom))]">
      {hint && <p className="px-1 pb-1 text-caption text-warning">{hint}</p>}
      <div className="flex items-end gap-1">
        <label className="sr-only" htmlFor="maajem-composer">{t('maajem.composer')}</label>
        <textarea
          id="maajem-composer"
          ref={ref}
          rows={1}
          value={value}
          maxLength={4000}
          disabled={disabled}
          placeholder={t('maajem.composer')}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={key}
          className="min-h-11 flex-1 resize-none rounded-md border border-border-strong bg-surface px-3 py-2.5 text-body text-text-primary placeholder:text-text-tertiary focus:border-primary disabled:bg-surface-sunken disabled:text-text-disabled"
        />
        {Speech && !streaming && <IconButton icon={Mic} label={t(listening ? 'maajem.micStop' : 'maajem.mic')} pressed={listening} onClick={mic} disabled={disabled} />}
        {streaming
          ? <IconButton icon={Square} label={t('maajem.stop')} variant="tonal" onClick={onStop} />
          : <IconButton icon={SendHorizontal} mirror label={t('maajem.send')} variant="filled" onClick={onSend} disabled={disabled || !value.trim()} />}
      </div>
    </div>
  )
}
