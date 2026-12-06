import type { LectureCardData } from '../components'
import { pick, useLang } from '../i18n'
import type { LectureSummary } from '../lib/api'
import { formatHijri, LOCALE } from '../lib/format'

/** API lecture → C-08 card data + translated badge labels (home, lectures list, related lectures). */
export function useCardData() {
  const { t, lang } = useLang()
  const labels = { example: t('common.example'), exampleSr: t('common.exampleSr'), live: t('common.live'), next: t('common.next') }
  const toCard = (l: LectureSummary): LectureCardData => {
    const title = pick(l.title_ar, l.title_translations, lang)
    return {
      href: `/lecture/${l.id}`,
      title: title.text,
      lang: title.lang,
      sheikh: l.sheikh ? pick(l.sheikh.name_ar, l.sheikh.name_translations, lang).text : '',
      date: l.scheduled_at ? formatHijri(new Date(l.scheduled_at), LOCALE[lang]) : undefined,
      duration: l.duration_seconds ?? undefined,
      poster: l.poster_url ?? undefined,
      example: l.is_example,
      live: l.live,
      languages: l.languages,
    }
  }
  return { toCard, labels }
}
