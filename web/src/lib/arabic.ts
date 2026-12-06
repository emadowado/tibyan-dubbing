/** Arabic search normalisation (spec C-05): أ إ آ ٱ → ا, ة → ه, ى → ي, strip tashkeel and tatweel. */
export function normalizeArabic(s: string) {
  return s
    .replace(/[ً-ٰٟۖ-ۭ]/g, '') // tashkeel + Quranic marks
    .replace(/ـ/g, '') // tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim()
    .toLowerCase()
}
