import { track } from '../lib/events'
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Check, X } from 'lucide-react'
import { Button, CitationChip, ContentSkeleton, EmptyState, ErrorState, ExampleBadge, Icon, ZubdaCard, useToast } from '../components'
import { pick, useLang } from '../i18n'
import { useApi, type LectureDetail, type QuizData, type ZubdaData } from '../lib/api'
import { cx } from '../lib/cx'
import { formatDuration, localDigits } from '../lib/format'
import { buildShareText, renderZubdaImage } from '../lib/zubda'

/** «الزبدة» of a lecture (C-24) with its actions, the print-only layout and the optional quiz.
 *  Published authored content only: nothing is ever generated here. Shared by the hub tab and V-04. */
export function ZubdaSection({ l, transcriptHref, onTranscript }: { l: LectureDetail; transcriptHref?: string; onTranscript?: () => void }) {
  const { t, lang } = useLang()
  const toast = useToast()
  const { data: fetched, error, retry } = useApi<ZubdaData>(l.zubda_published ? `/api/lectures/${l.id}/zubda` : null, { memo: true })
  const data = fetched?.lecture_id === l.id ? fetched : undefined
  const title = pick(l.title_ar, l.title_translations, lang)
  const sheikh = l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang).text : undefined

  if (!l.zubda_published)
    return (
      <EmptyState
        title={t('lecture.zubdaNone')}
        action={transcriptHref
          ? <Link to={transcriptHref} className="inline-flex min-h-touch items-center text-link underline">{t('lecture.readTranscript')}</Link>
          : <Button variant="secondary" onClick={onTranscript}>{t('lecture.readTranscript')}</Button>}
      />
    )
  if (error) return <ErrorState title={t('lecture.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
  if (!data) return <ContentSkeleton shape="bubble" label={t('common.loading')} />

  const url = `${location.origin}/lecture/${l.id}/zubda`
  const share = {
    eyebrow: t('zubda.eyebrow'), title: title.text, points: data.points.map((p) => ({ text: p.text, start: p.start_ms / 1000 })), terms: data.terms,
    example: data.is_example, exampleLabel: t('common.example'), source: t('zubda.source'), url, lang,
  }
  const text = buildShareText(share)
  const say = (k: string) => toast({ message: t(k) })
  const copy = () => navigator.clipboard.writeText(text).then(() => say('zubda.copied'), () => say('zubda.copyFailed'))
  const shareText = () => {
    if (!('share' in navigator)) return void copy()
    navigator.share({ title: title.text, text }).catch((e) => { if (e?.name !== 'AbortError') void copy() })
  }
  const shareImage = async () => {
    try {
      const blob = await renderZubdaImage({
        eyebrow: share.eyebrow, title: title.text, example: data.is_example, exampleLabel: share.exampleLabel, lang,
        points: share.points.map((p) => p.text), sheikh, footer: url.replace(/^https?:\/\//, ''),
      })
      const file = new File([blob], `tibyan-zubda-${l.id}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) return void (await navigator.share({ files: [file], title: title.text }).catch(() => {}))
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name })
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      say('zubda.imageSaved')
    } catch {
      say('zubda.imageFailed')
    }
  }
  const print = () => {
    document.body.classList.add('print-zubda')
    window.addEventListener('afterprint', () => document.body.classList.remove('print-zubda'), { once: true })
    window.print()
  }

  return (
    <div className="space-y-4">
      <ZubdaCard
        lang={lang}
        labels={{
          eyebrow: t('zubda.eyebrow'), terms: t('zubda.terms'), source: t('zubda.source'), reviewer: t('zubda.reviewer'), copy: t('zubda.copy'),
          shareText: t('zubda.shareText'), shareImage: t('zubda.shareImage'), pdf: t('zubda.pdf'), excerpt: t('zubda.excerpt'),
          citation: t('lecture.citation'), example: t('common.example'), exampleSr: t('common.exampleSr'),
        }}
        example={data.is_example}
        terms={data.terms}
        reviewer={data.reviewer ?? undefined}
        points={data.points.map((pt) => ({ text: pt.text, citation: { lectureId: String(l.id), lectureTitle: title.text, start: pt.start_ms / 1000 } }))}
        onCopy={copy}
        onShareText={shareText}
        onShareImage={() => void shareImage()}
        onDownloadPdf={print}
      />
      {l.quiz_published && <Quiz l={l} />}
      {createPortal(
        <div id="zubda-print" lang={title.lang} dir={document.documentElement.dir}>
          <p>{t('app.name')}</p>
          <h1>{title.text}{data.is_example ? ` (${t('common.example')})` : ''}</h1>
          {sheikh && <p>{sheikh}</p>}
          <h2>{t('zubda.eyebrow')}</h2>
          <ol>
            {data.points.map((p, i) => (
              <li key={i}>{p.text} <bdi dir="ltr">({localDigits(formatDuration(p.start_ms / 1000), lang)})</bdi></li>
            ))}
          </ol>
          {!!data.terms.length && <p>{t('zubda.terms')}: {data.terms.join(' · ')}</p>}
          <p>{t('zubda.source')}</p>
          <p><bdi dir="ltr">{url}</bdi></p>
        </div>,
        document.body,
      )}
    </div>
  )
}

/** Lesson quiz (§5.9): one question at a time, correct answer + lesson citation after answering, score at the end. No points. */
export function Quiz({ l }: { l: LectureDetail }) {
  const { t, lang } = useLang()
  const { data: fetched, error, retry } = useApi<QuizData>(`/api/lectures/${l.id}/quiz`, { memo: true })
  const data = fetched?.lecture_id === l.id ? fetched : undefined
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [right, setRight] = useState(0)
  const hid = useId()
  useEffect(() => { setI(0); setPicked(null); setRight(0) }, [l.id])
  const total = data?.questions.length ?? 0
  useEffect(() => { if (total && i >= total) track(l.id, 'quiz_result', undefined, Math.round((right / total) * 100)) }, [i, total]) // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorState title={t('quiz.error')} action={<Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>} />
  if (!data) return null
  const n = data.questions.length
  const done = i >= n
  const q = data.questions[i]
  const num = (x: number) => localDigits(x, lang)
  const answered = picked !== null
  const ok = answered && q.options.find((o) => o.id === picked)!.is_correct
  return (
    <section aria-labelledby={hid} className="rounded-lg bg-surface p-5 shadow-0">
      <div className="flex items-center gap-2">
        <h2 id={hid} className="text-h3">{t('quiz.title')}</h2>
        {data.is_example && <ExampleBadge label={t('common.example')} srLabel={t('common.exampleSr')} />}
      </div>
      {done ? (
        <div className="mt-3 space-y-3" role="status">
          <p className="text-h3">{t('quiz.score', { a: num(right), n: num(n) })}</p>
          <Button variant="secondary" onClick={() => { setI(0); setPicked(null); setRight(0) }}>{t('quiz.retry')}</Button>
        </div>
      ) : (
        <div key={q.id} className="mt-3 space-y-3">
          <p className="text-caption text-text-tertiary">{t('quiz.progress', { i: num(i + 1), n: num(n) })}</p>
          <p lang="ar" className="text-body-lg font-medium">{q.text}</p>
          <ul className="space-y-2">
            {q.options.map((o) => {
              const mine = picked === o.id
              const mark = answered && (o.is_correct || mine)
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    disabled={answered}
                    onClick={() => { setPicked(o.id); if (o.is_correct) setRight((r) => r + 1) }}
                    className={cx(
                      'flex min-h-[52px] w-full items-center gap-3 rounded-sm border px-4 py-2 text-start text-body',
                      !answered && 't-layer border-border-strong bg-surface-raised',
                      mark && o.is_correct && 'border-success bg-success-tint text-text-primary',
                      mark && !o.is_correct && 'border-error bg-error-tint text-text-primary',
                      answered && !mark && 'border-border-subtle text-text-secondary',
                    )}
                  >
                    <span lang="ar" className="flex-1">{o.text}</span>
                    {mark && <Icon icon={o.is_correct ? Check : X} size={20} aria-hidden="true" />}
                    {mark && o.is_correct && <span className="sr-only">{t('quiz.correctMark')}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
          {answered && (
            <div role="status" className="space-y-2">
              <p className={cx('flex items-center gap-2 text-body font-semibold', ok ? 'text-success' : 'text-error')}>
                <Icon icon={ok ? Check : X} size={20} aria-hidden="true" />
                {ok ? t('quiz.correct') : t('quiz.wrong')}
              </p>
              <CitationChip lang={lang} label={t('quiz.source')} excerptLabel={t('zubda.excerpt')} citation={{ lectureId: String(l.id), lectureTitle: t('quiz.lesson'), start: q.source_start_ms / 1000 }} />
              <div><Button onClick={() => { setI(i + 1); setPicked(null) }}>{i + 1 < n ? t('quiz.next') : t('quiz.finish')}</Button></div>
            </div>
          )}
        </div>
      )}
      <p className="mt-3 text-caption text-text-tertiary">{t('quiz.note')}</p>
    </section>
  )
}
