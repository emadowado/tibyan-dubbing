import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Eye, Pencil, Send, Trash } from 'lucide-react'
import {
  AssistantBubble, BarChart, BottomTabBar, Button, ChartCard, ChartLegend, CitationChip, CommandMenu, DataTable, DateTime, ExampleBadge,
  Heatmap, IconButton, LanguageList, LanguageTrackTable, LineChart, LoadMore, MiniPlayer, Pagination, PipelineStepper, PIPELINE_STEPS,
  PlayerControls, QuranBlock, ScopeChip, SegmentedControl, StatusBadge, Switch, TextField, ThemeControl, TranscriptLine, TranslationStatus,
  TypingIndicator, UploadDropzone, UserBubble, ZubdaCard, pageWindow, speakerLabel, useCommandShortcut, useToast,
  type BarDatum, type Citation, type Column, type LanguageTrack, type LectureStatus, type LinePoint, type PipelineStep, type Sort, type UploadState,
} from '../components'
import { LogoSymbol } from '../components/brand/Logo'
import { formatDateParts, formatNumber, localDigits, type UiLang } from '../lib/format'
import { Interactive, Specimens, State, type CatalogueSection } from './kit'

// Self-checks for the new helpers (run whenever the dev catalogue loads).
console.assert(localDigits('12:34') === '١٢:٣٤' && localDigits('12:34', 'en') === '12:34', 'localDigits')
console.assert(pageWindow(1, 12).join() === '1,2,3,4,5' && pageWindow(12, 12).join() === '8,9,10,11,12' && pageWindow(6, 12).join() === '4,5,6,7,8' && pageWindow(2, 3).join() === '1,2,3', 'pageWindow')
console.assert(speakerLabel('spk:0') === 'الشيخ' && speakerLabel('spk:7') === 'متحدث ٨', 'speakerLabel never shows spk:N')
console.assert(formatDateParts(new Date(Date.UTC(2026, 11, 4, 13, 30))).hijri.includes('١٤٤٨'), 'formatDateParts: Umm al-Qura year, Arabic-Indic digits')

// Example data only (prompt §13/§14): placeholder names and texts, «مثال» on every datum, no Quran/hadith/fatwa text.
const EX = 'مثال'
const CITES: Citation[] = [
  { lectureId: 'example-1', lectureTitle: 'محاضرة في الفقه (مثال)', start: 754, excerpt: '[مقتطف من النص المفرّغ للدرس، سطران إلى أربعة أسطر — مثال]' },
  { lectureId: 'example-2', lectureTitle: 'درس في السيرة النبوية مع عنوان أطول من المساحة المتاحة (مثال)', start: 3723 },
  { lectureId: 'example-3', lectureTitle: 'مجلس في الآداب (مثال)', start: 95 },
  { lectureId: 'example-4', lectureTitle: 'درس في العقيدة (مثال)', start: 1310 },
  { lectureId: 'example-5', lectureTitle: 'درس في التفسير (مثال)', start: 402 },
]
const placeholder = (n: number) => `[نقطة ${localDigits(n)} ملخّصة من محتوى الدرس — مثال]`

/* ── C-20 ─────────────────────────────────────────────────────────────── */
function MiniPlayerDemo() {
  const [playing, setPlaying] = useState(true)
  const [docked, setDocked] = useState(false)
  const toast = useToast()
  const noop = useCallback(() => {}, [])
  const toggle = useCallback(() => setPlaying((p) => !p), [])
  const common = { title: 'محاضرة في الفقه (مثال)', sheikh: 'الشيخ (مثال)', playing, progress: 0.35, onToggle: toggle, onExpand: noop, example: true }
  return (
    <div className="space-y-4">
      <Specimens cols="xl:grid-cols-2">
        <State label="جوال (عرض المعاينة ٣٩٠)" className="[&>div]:block">
          <div className="max-w-[390px]"><MiniPlayer {...common} position="static" onClose={noop} /></div>
        </State>
        <State label="متوقف مؤقتاً، دون «مثال»، عنوان طويل" className="[&>div]:block">
          <div className="max-w-[400px]"><MiniPlayer {...common} example={false} playing={false} title="درس في السيرة النبوية مع عنوان أطول من المساحة المتاحة" position="static" onClose={noop} /></div>
        </State>
      </Specimens>
      <State label="مثبّت فعلياً: فوق شريط التبويب (<١٠٢٤) أو بطاقة ٤٠٠×٧٢ في أسفل الطرف (≥١٠٢٤). يرفع الإشعارات عبر --toast-offset. اسحب للأسفل على اللمس للإغلاق.">
        <Button variant="secondary" onClick={() => setDocked(!docked)}>{docked ? 'إخفاء المشغّل المثبّت' : 'إظهار المشغّل المثبّت'}</Button>
        <Button variant="ghost" onClick={() => toast({ message: 'يظهر الإشعار فوق المشغّل المصغّر.' })}>إظهار إشعار</Button>
      </State>
      {docked && (
        <>
          <MiniPlayer {...common} onClose={() => setDocked(false)} />
          <BottomTabBar current="/lectures" />
        </>
      )}
    </div>
  )
}

/* ── C-21 ─────────────────────────────────────────────────────────────── */
function Stage({ children }: { children: ReactNode }) {
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-md bg-[rgb(7_19_16)]">
      <div className="absolute inset-0 flex items-center justify-center opacity-30"><LogoSymbol height={72} /></div>
      <ExampleBadge className="absolute top-3 end-3" />
      {children}
    </div>
  )
}

function PlayerDemo() {
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(754)
  const [cc, setCc] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [full, setFull] = useState(false)
  const dur = 3130
  const p = {
    playing, current: t, duration: dur, buffered: t + 400, chapters: [600, 1500, 2400],
    onPlayPause: () => setPlaying(!playing), onSeek: setT, onSkip: (d: number) => setT((x) => Math.min(dur, Math.max(0, x + d))),
    captions: cc, onCaptions: () => setCc(!cc), onLanguage: () => {}, speed, onSpeed: setSpeed, onPip: () => {}, fullscreen: full, onFullscreen: () => setFull(!full),
  }
  const caption = <p className="mx-auto w-fit max-w-[90%] rounded-xs bg-caption-bg px-2 text-center text-body-lg text-caption-text">[سطر ترجمة نصية — مثال]</p>
  return (
    <div className="space-y-6">
      <Interactive>الشريط يعمل من اليسار إلى اليمين في الاتجاهين. عند التشغيل تختفي الأدوات بعد ٣ ثوانٍ، ولا تختفي أثناء الإيقاف أو عند وجود التركيز داخلها. الأسهم على شريط التقدّم: يمين = تقديم.</Interactive>
      <Specimens cols="xl:grid-cols-2">
        <State label="سطح المكتب: شريط سفلي + ترجمة نصية ترتفع ٦٤ عند ظهور الأدوات" className="[&>div]:block">
          <Stage><PlayerControls {...p} captionsSlot={cc && caption} /></Stage>
        </State>
        <State label="جوال: تراكب مركزي (−١٥ · تشغيل ٦٤ · +١٥)" className="[&>div]:block">
          <div className="max-w-[390px]"><Stage><PlayerControls {...p} overlay onPip={undefined} /></Stage></div>
        </State>
        <State label="مباشر: متأخر ٤٥ ث ← «العودة للمباشر»" className="[&>div]:block">
          <Stage><PlayerControls {...p} live={{ behind: 45, onGoLive: () => {} }} top={<TranslationStatus state="delayed" delayLabel="تأخر الترجمة ٤ ثوانٍ (مثال)" />} /></Stage>
        </State>
        <State label="تحميل / تخزين مؤقت" className="[&>div]:block">
          <Stage><PlayerControls {...p} buffering /></Stage>
        </State>
      </Specimens>
      <State label="حالة الترجمة الحية (§6.7)">
        <TranslationStatus state="sync" />
        <TranslationStatus state="delayed" delayLabel="تأخر الترجمة ٤ ثوانٍ (مثال)" />
        <TranslationStatus state="interrupted" onReconnect={() => {}} />
        <TranslationStatus state="reconnecting" />
      </State>
    </div>
  )
}

/* ── C-22 ─────────────────────────────────────────────────────────────── */
const PolicyDemo = () => (
  <div className="max-w-reading space-y-2 text-body-sm">
    <p>سياسة وليست مكوّناً: العنصر العائم الدائم الوحيد هو <strong>المشغّل المصغّر (C-20)</strong>، وطبقته <code dir="ltr">z-miniplayer</code>.</p>
    <ul className="list-disc space-y-1 ps-6">
      <li>لا ميكروفون صوتي عائم: الإدخال الصوتي أيقونة اختيارية داخل محرّر معاجم.</li>
      <li>لا نافذة لغة إشارة فارغة: «لغة الإشارة» خيار في ورقة اللغة فقط عند وجود مسار مترجم حقيقي.</li>
      <li>العناصر المؤقتة القابلة للإغلاق فقط: الإشعار، الورقة السفلية، الحوار، النافذة المنبثقة.</li>
    </ul>
    <p className="text-caption text-text-tertiary">مكتوبة أيضاً في رأس الملف components/player.tsx.</p>
  </div>
)

/* ── C-23 / C-24 / C-25 ───────────────────────────────────────────────── */
const CitationDemo = () => (
  <div className="space-y-4">
    <Interactive>المرور: خلفية زعفرانية. النقر يفتح /lecture/:id?t=ثواني. زر «عرض المقتطف» يفتح نافذة صغيرة (Esc للإغلاق).</Interactive>
    <Specimens>
      <State label="افتراضي"><CitationChip citation={CITES[2]} /></State>
      <State label="مع مقتطف"><CitationChip citation={CITES[0]} /></State>
      <State label="عنوان طويل (يُقتطع) · ساعة"><CitationChip citation={CITES[1]} /></State>
      <State label="واجهة إنجليزية (أرقام غربية)">
        <span lang="en" dir="ltr"><CitationChip citation={{ ...CITES[2], lectureTitle: 'Lesson on manners (example)' }} lang="en" label="Lesson" /></span>
      </State>
    </Specimens>
  </div>
)

function ZubdaDemo() {
  const toast = useToast()
  const say = (m: string) => () => toast({ message: m })
  return (
    <Specimens cols="xl:grid-cols-2">
      <State label="زائر: ٣ نقاط، مصطلحات، الإجراءات، «مثال»" className="[&>div]:block">
        <ZubdaCard
          example
          points={[0, 1, 2].map((i) => ({ text: placeholder(i + 1), citation: CITES[i] }))}
          terms={['الطهارة (مثال)', 'الصلاة (مثال)']}
          onCopy={say('نُسخ النص.')} onShareText={say('مشاركة النص (مثال).')} onShareImage={say('بطاقة صورة (مثال).')} onDownloadPdf={say('تنزيل PDF (مثال).')}
        />
      </State>
      <State label="إدارة: سطر المراجِع، دون إجراءات" className="[&>div]:block">
        <ZubdaCard example reviewer="المراجِع (مثال)" points={[0, 1, 2, 3].map((i) => ({ text: placeholder(i + 1), citation: CITES[i] }))} />
      </State>
    </Specimens>
  )
}

const QuranDemo = () => (
  <div className="max-w-reading space-y-3">
    <p className="flex flex-wrap items-center gap-2 text-caption text-text-tertiary">
      <ExampleBadge label="نص نائب" srLabel="نص نائب وليس قرآناً" />
      لا يُكتب أي نص قرآني يدوياً. في التطبيق يأتي النص العثماني الموثّق من المصدر ومعه السورة ورقم الآية (§14.1).
    </p>
    <QuranBlock text="[نص قرآني موثّق من المصدر]" surah="[اسم السورة]" ayah="[رقم الآية]" />
    <p className="text-caption text-text-tertiary">الإطار المزدوج (التذهيب) مسموح هنا فقط؛ «الزبدة» تستخدم خط العتبة الزعفراني.</p>
  </div>
)

/* ── C-26 / C-36 ──────────────────────────────────────────────────────── */
type Row = { id: string; title: string; sheikh: string; views: number; langs: number; status: LectureStatus }
const ROWS: Row[] = Array.from({ length: 8 }, (_, i) => ({
  id: `ex-${i + 1}`,
  title: `محاضرة (مثال) ${localDigits(i + 1)}`,
  sheikh: 'الشيخ (مثال)',
  views: [1200, 860, 3400, 90, 2210, 640, 75, 1530][i],
  langs: [3, 1, 5, 2, 4, 1, 2, 3][i],
  status: (['published', 'review', 'published', 'draft', 'published', 'archived', 'draft', 'review'] as const)[i],
}))
const COLS: Column<Row>[] = [
  { key: 'title', header: 'العنوان', cell: (r) => <span className="inline-flex items-center gap-2">{r.title}<ExampleBadge /></span>, sortable: true },
  { key: 'sheikh', header: 'الشيخ', cell: (r) => r.sheikh },
  { key: 'views', header: 'المشاهدات (مثال)', cell: (r) => formatNumber(r.views), sortable: true, numeric: true },
  { key: 'langs', header: 'اللغات', cell: (r) => formatNumber(r.langs), sortable: true, numeric: true },
  { key: 'status', header: 'الحالة', cell: (r) => <StatusBadge kind="lecture" status={r.status} /> },
]

function TableDemo() {
  const [sort, setSort] = useState<Sort>({ key: 'views', dir: 'desc' })
  const [sel, setSel] = useState<string[]>(['ex-2'])
  const [state, setState] = useState<'ready' | 'loading' | 'empty' | 'error'>('ready')
  const [compact, setCompact] = useState(false)
  const rows = useMemo(() => {
    const k = sort.key as keyof Row
    return [...ROWS].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (sort.dir === 'asc' ? 1 : -1))
  }, [sort])
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-6">
        <SegmentedControl label="الحالة" value={state} onChange={setState} className="w-full max-w-md"
          options={[{ value: 'ready', label: 'بيانات' }, { value: 'loading', label: 'تحميل' }, { value: 'empty', label: 'فارغ' }, { value: 'error', label: 'خطأ' }]} />
        <Switch label="مضغوط (٤٠)" checked={compact} onChange={(e) => setCompact(e.target.checked)} />
      </div>
      <Interactive>Tab إلى رؤوس الأعمدة للفرز (aria-sort)، ومربعات التحديد لشريط الإجراءات الجماعية. أقل من ٧٦٨: بطاقات مكدّسة. العمود الأول ورأس الجدول ثابتان عند التمرير.</Interactive>
      <DataTable
        caption="المحاضرات (مثال)"
        columns={COLS}
        rows={rows}
        rowId={(r) => r.id}
        rowLabel={(r) => r.title}
        sort={sort}
        onSort={(key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))}
        selected={sel}
        onSelectedChange={setSel}
        batchActions={<><Button size="sm" variant="secondary" leadingIcon={Send}>نشر</Button><Button size="sm" variant="danger" leadingIcon={Trash}>حذف</Button></>}
        cardKeys={['sheikh', 'views', 'status']}
        state={state}
        compact={compact}
        maxHeight="360px"
      />
    </div>
  )
}

function PaginationDemo() {
  const [page, setPage] = useState(6)
  const [size, setSize] = useState(25)
  const [shown, setShown] = useState(24)
  const [loading, setLoading] = useState(false)
  const more = () => { setLoading(true); setTimeout(() => { setShown((n) => n + 24); setLoading(false) }, 600) }
  return (
    <Specimens cols="xl:grid-cols-2">
      <State label={`زائر: «عرض المزيد» (٢٤ لكل دفعة) — معروض ${formatNumber(shown)} من ${formatNumber(72)} (مثال)`} className="[&>div]:block">
        <LoadMore onClick={more} loading={loading} done={shown >= 72} />
      </State>
      <State label="إدارة: ترقيم (٥ أرقام كحد أقصى) + حجم الصفحة" className="[&>div]:block">
        <Pagination page={page} pageCount={12} onPage={setPage} pageSize={size} onPageSize={setSize} />
      </State>
    </Specimens>
  )
}

/* ── C-27 / C-28 / C-30 ───────────────────────────────────────────────── */
const STEPS: PipelineStep[] = PIPELINE_STEPS.map((label, i) => ({
  label,
  state: i < 3 ? 'done' : i === 3 ? 'current' : 'upcoming',
  badge: i < 3 ? <StatusBadge kind="track" status="approved" label="مكتملة" /> : i === 3 ? <StatusBadge kind="track" status="review" /> : undefined,
  hint: i === 3 ? 'بانتظار مراجعة الملخص (مثال)' : undefined,
}))

function UploadDemo() {
  const [s, setS] = useState<UploadState['status']>('idle')
  const file = 'lecture-example.mp4'
  const state: UploadState =
    s === 'idle' ? { status: 'idle' }
      : s === 'error' ? { status: 'error', fileName: file, message: 'انقطع الاتصال (مثال).' }
        : s === 'done' ? { status: 'done', fileName: file, sizeLabel: '٣٨٠ م.ب (مثال)' }
          : { status: s, fileName: file, progress: 42 }
  return (
    <div className="space-y-4">
      <SegmentedControl label="الحالة" value={s} onChange={setS} className="w-full max-w-xl"
        options={[{ value: 'idle', label: 'فارغ' }, { value: 'uploading', label: 'رفع' }, { value: 'paused', label: 'متوقف' }, { value: 'error', label: 'خطأ' }, { value: 'done', label: 'تم' }]} />
      <Interactive>اسحب ملفاً فوق المنطقة لرؤية حالة السحب.</Interactive>
      <div className="max-w-xl">
        <UploadDropzone
          state={state}
          constraints="فيديو MP4 حتى ٢ جيجابايت (مثال — الحدّ الحقيقي من الخادم)"
          accept="video/mp4"
          onFiles={() => setS('uploading')}
          onPause={() => setS('paused')}
          onResume={() => setS('uploading')}
          onCancel={() => setS('idle')}
        />
      </div>
    </div>
  )
}

const TRACKS: LanguageTrack[] = [
  { code: 'ar', native: 'العربية', transcript: 'published', captions: 'published', translation: 'none', dubbing: 'none', reviewer: 'المراجِع (مثال)', overall: 'published', speakers: ['spk:0', 'spk:2'] },
  { code: 'en', native: 'English', transcript: 'published', captions: 'approved', translation: 'approved', dubbing: 'machine', reviewer: 'المراجِع (مثال)', overall: 'approved', speakers: ['spk:0', 'spk:1'] },
  { code: 'ur', native: 'اردو', transcript: 'published', captions: 'review', translation: 'review', dubbing: 'none', overall: 'review' },
  { code: 'id', native: 'Bahasa Indonesia', transcript: 'published', captions: 'machine', translation: 'machine', dubbing: 'none', overall: 'machine' },
]

/* ── C-29 ─────────────────────────────────────────────────────────────── */
const TOP: BarDatum[] = [3400, 2210, 1530, 1200, 860].map((v, i) => ({ label: `محاضرة (مثال) ${localDigits(i + 1)}`, values: [v], prior: [2900, 2500, 1100, 1300, 700][i] }))
const LANG_MIX: BarDatum[] = [['English', 820, 310], ['اردو', 640, 120], ['Bahasa Indonesia', 410, 0], ['Türkçe', 220, 90]].map(([l, a, b]) => ({ label: l as string, values: [a as number, b as number] }))
const DAYS: LinePoint[] = Array.from({ length: 14 }, (_, i) => ({
  label: `${localDigits(i + 1)} جمادى الآخرة`,
  value: [420, 510, 480, 620, 700, 650, 900, 860, 720, 760, 810, 980, 1040, 990][i],
  prior: [380, 400, 450, 500, 560, 600, 640, 610, 650, 700, 690, 720, 760, 800][i],
}))
const SLOTS = ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء']
const WEEK = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const HEAT = WEEK.map((_, d) => SLOTS.map((_, s) => ((d * 7 + s * 13) % 23) * 10 + (s === 3 ? 120 : 0)))

function ChartsDemo() {
  const [state, setState] = useState<'loading' | 'empty' | 'error'>('loading')
  return (
    <div className="space-y-6">
      <Interactive>كل رسم: «عرض كجدول» و«تصدير CSV» وجملة وصف. الرسم الخطي: Tab ثم الأسهم لعرض التلميح. الألوان من رموز viz/seq، والسلاسل تختلف بالنقش أيضاً.</Interactive>
      <Specimens cols="xl:grid-cols-2">
        <ChartCard title="أعلى المحاضرات حضوراً (مثال)" summary="أعلى محاضرة حضوراً: محاضرة (مثال) ١ بعدد ٣٬٤٠٠ (بيانات مثال)." csvName="top-lectures-example"
          table={{ head: ['المحاضرة', 'الحضور', 'الفترة السابقة'], rows: TOP.map((d) => [d.label, d.values[0], d.prior!]) }}
          legend={<p className="flex items-center gap-1.5 text-caption text-text-tertiary"><span aria-hidden="true" className="h-3.5 w-0.5 bg-text-primary" />الخط الرفيع: الفترة السابقة</p>}>
          <BarChart data={TOP} />
        </ChartCard>
        <ChartCard title="الطلب على اللغات (مثال)" summary="الإنجليزية الأعلى طلباً: ٨٢٠ ترجمة نصية و٣١٠ دبلجة (بيانات مثال)." csvName="language-demand-example"
          table={{ head: ['اللغة', 'الترجمة النصية', 'الدبلجة'], rows: LANG_MIX.map((d) => [d.label, ...d.values]) }}
          legend={<ChartLegend series={['الترجمة النصية', 'الدبلجة']} />}>
          <BarChart data={LANG_MIX} />
        </ChartCard>
        <ChartCard title="الحضور عبر الوقت (مثال)" summary="ارتفع الحضور من ٤٢٠ إلى ٩٩٠ خلال أسبوعين (بيانات مثال)." csvName="attendance-example"
          table={{ head: ['اليوم', 'الحالي', 'الفترة السابقة'], rows: DAYS.map((d) => [d.label, d.value, d.prior!]) }}
          legend={<ChartLegend line series={['الفترة الحالية', 'الفترة السابقة']} />}>
          <LineChart points={DAYS} source="بيانات مثال" label="الحضور اليومي (مثال)" />
        </ChartCard>
        <ChartCard title="أنماط الوقت (مثال)" summary="أعلى حضور بعد المغرب (بيانات مثال)." csvName="time-patterns-example"
          table={{ head: ['اليوم', ...SLOTS], rows: WEEK.map((d, i) => [d, ...HEAT[i]]) }}>
          <Heatmap rows={WEEK} cols={SLOTS} values={HEAT} />
        </ChartCard>
      </Specimens>
      <div className="space-y-3">
        <SegmentedControl label="حالات الرسم" value={state} onChange={setState} className="w-full max-w-sm"
          options={[{ value: 'loading', label: 'تحميل' }, { value: 'empty', label: 'فارغ' }, { value: 'error', label: 'خطأ' }]} />
        <div className="max-w-xl">
          <ChartCard title="حجم أسئلة معاجم (مثال)" summary="" table={{ head: [], rows: [] }} state={state} onRetry={() => {}} onChangePeriod={() => {}}>{null}</ChartCard>
        </div>
      </div>
    </div>
  )
}

/* ── C-31 ─────────────────────────────────────────────────────────────── */
function TranscriptDemo() {
  const [cur, setCur] = useState(754)
  const [q, setQ] = useState('مثال ٣')
  const [flash, setFlash] = useState(0)
  const lines = [700, 728, 754, 781, 809].map((s, i) => ({ s, spk: i % 3 === 2 ? 'spk:2' : 'spk:0', text: `[مقطع من النص المفرّغ للدرس — مثال ${localDigits(i + 1)}]` }))
  return (
    <div className="max-w-reading space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56"><TextField label="بحث في النص" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Button variant="secondary" onClick={() => { setCur(781); setFlash((n) => n + 1) }}>محاكاة فتح استشهاد (وميض ٢٫٤ ث)</Button>
      </div>
      <ol aria-label="النص المفرّغ (مثال)" className="rounded-md border border-border-subtle bg-surface py-1">
        {lines.map((l) => (
          <TranscriptLine key={`${l.s}-${l.s === 781 ? flash : 0}`} start={l.s} speaker={l.spk} text={l.text} current={l.s === cur} flash={flash > 0 && l.s === 781} query={q} onSeek={setCur} />
        ))}
      </ol>
    </div>
  )
}

/* ── C-32 / C-33 ──────────────────────────────────────────────────────── */
function BubblesDemo() {
  const [fb, setFb] = useState<'up' | 'down'>()
  const toast = useToast()
  const disclaimer = 'قد تحتوي الإجابات على أخطاء. تحقّق من المصدر عبر رابط الدرس.'
  return (
    <div className="max-w-[800px] space-y-6">
      <div className="flex flex-col gap-3">
        <UserBubble>ماذا قال الشيخ عن … ؟ (سؤال مثال)</UserBubble>
        <AssistantBubble citations={CITES} disclaimer={disclaimer} feedback={fb}
          onCopy={() => toast({ message: 'نُسخ النص.' })} onShare={() => {}} onHelpful={() => setFb('up')} onNotHelpful={() => setFb('down')} onReport={() => {}}>
          <p>[إجابة مختصرة من محتوى الدرس المستشهد به — مثال]</p>
        </AssistantBubble>
        <UserBubble>وضّح أكثر (مثال)</UserBubble>
        <AssistantBubble kind="streaming" />
        <TypingIndicator slow />
      </div>
      <Specimens cols="xl:grid-cols-2">
        <State label="بثّ جارٍ (نص جزئي)" className="[&>div]:flex-col [&>div]:items-stretch">
          <AssistantBubble kind="streaming"><p>[أول كلمات الإجابة تصل تباعاً — مثال]</p></AssistantBubble>
        </State>
        <State label="إجابة دون استشهاد (تحذير)" className="[&>div]:flex-col [&>div]:items-stretch">
          <AssistantBubble><p>[إجابة وصلت من الخادم دون مصدر — مثال]</p></AssistantBubble>
        </State>
        <State label="غير موجود" className="[&>div]:flex-col [&>div]:items-stretch">
          <AssistantBubble kind="not_found"><p>لم أجد هذا في الدروس المنشورة.</p><p className="text-body-sm text-text-secondary">قد يكون الموضوع في درس لم يُنشر بعد.</p></AssistantBubble>
        </State>
        <State label="إحالة (فتوى شخصية)" className="[&>div]:flex-col [&>div]:items-stretch">
          <AssistantBubble kind="referral"><p>للإفتاء في حالتك الخاصة، يُرجى التواصل مع الجهات الرسمية للإفتاء.</p><p className="text-body-sm text-text-secondary">يمكنني البحث عمّا ورد في الدروس المنشورة حول هذا الموضوع.</p></AssistantBubble>
        </State>
        <State label="رفض (خارج النطاق)" className="[&>div]:flex-col [&>div]:items-stretch">
          <AssistantBubble kind="refusal"><p>أنا مخصص لمحتوى دروس الحرمين المنشورة على تبيان.</p></AssistantBubble>
        </State>
        <State label="خطأ (الخدمة غير متاحة)" className="[&>div]:flex-col [&>div]:items-stretch">
          <AssistantBubble kind="error" onRetry={() => {}}><p>خدمة معاجم غير متاحة حالياً. حاول لاحقاً.</p></AssistantBubble>
        </State>
      </Specimens>
    </div>
  )
}

/* ── C-34 / C-35 ──────────────────────────────────────────────────────── */
const SAMPLE_DATE = new Date(Date.UTC(2026, 11, 4, 13, 30))
const DateDemo = () => (
  <Specimens cols="xl:grid-cols-2">
    <State label="عربي: هجري أولاً + ميلادي ثانوي (أرقام عربية-هندية)"><DateTime date={SAMPLE_DATE} /></State>
    <State label="مع الوقت + «بتوقيت مكة»"><DateTime date={SAMPLE_DATE} time showZone /></State>
    {(['ur', 'en', 'fr'] as UiLang[]).map((l) => (
      <State key={l} label={`${l} (أرقام حسب §8.4)`}>
        <span lang={l} dir={l === 'ur' ? 'rtl' : 'ltr'}><DateTime date={SAMPLE_DATE} lang={l} time showZone zoneLabel={l === 'ur' ? 'مکہ کے وقت کے مطابق' : 'Makkah time'} /></span>
      </State>
    ))}
  </Specimens>
)

function ThemeLangDemo() {
  const [lang, setLang] = useState<UiLang>('ar')
  return (
    <Specimens cols="xl:grid-cols-2">
      <State label="السمة (تُحفظ على الجهاز)" className="[&>div]:block"><ThemeControl className="max-w-sm" /></State>
      <State label="لغة الواجهة (التبديل الفعلي للاتجاه في M3)" className="[&>div]:block"><div className="max-w-sm"><LanguageList value={lang} onChange={setLang} /></div></State>
    </Specimens>
  )
}

/* ── C-37 ─────────────────────────────────────────────────────────────── */
function CommandDemo() {
  const [open, setOpen] = useState(false)
  const toggle = useCallback(() => setOpen((o) => !o), [])
  useCommandShortcut(toggle)
  const toast = useToast()
  const go = (m: string) => () => toast({ message: m })
  const groups = [
    { label: 'المحاضرات', items: ROWS.slice(0, 4).map((r) => ({ id: r.id, label: r.title, hint: EX, onSelect: go(`فتح ${r.title}`) })) },
    { label: 'اللغات', items: TRACKS.map((t) => ({ id: t.code, label: t.native, hint: t.code, onSelect: go(`لغة ${t.native}`) })) },
    { label: 'الصفحات', items: [{ id: 'p1', label: 'لوحة المعلومات', onSelect: go('لوحة المعلومات') }, { id: 'p2', label: 'أسئلة معاجم', onSelect: go('أسئلة معاجم') }] },
  ]
  return (
    <State label="Ctrl+K أو ⌘K، أو الزر. ↑/↓ ثم Enter، Esc للإغلاق.">
      <Button variant="secondary" onClick={toggle}>فتح لوحة الأوامر</Button>
      <CommandMenu open={open} onClose={() => setOpen(false)} groups={groups} />
    </State>
  )
}

export const m2b: CatalogueSection[] = [
  { id: 'c-20', title: 'C-20 المشغّل المصغّر', Demo: MiniPlayerDemo },
  { id: 'c-21', title: 'C-21 أدوات المشغّل', Demo: PlayerDemo },
  { id: 'c-22', title: 'C-22 سياسة العناصر العائمة', Demo: PolicyDemo },
  { id: 'c-23', title: 'C-23 شريحة الاستشهاد', Demo: CitationDemo },
  { id: 'c-24', title: 'C-24 بطاقة «الزبدة»', Demo: ZubdaDemo },
  { id: 'c-25', title: 'C-25 كتلة الاقتباس القرآني', Demo: QuranDemo },
  { id: 'c-26', title: 'C-26 جدول البيانات', Demo: TableDemo },
  { id: 'c-27', title: 'C-27 مراحل الإعداد', Demo: () => <PipelineStepper steps={STEPS} /> },
  { id: 'c-28', title: 'C-28 منطقة الرفع', Demo: UploadDemo },
  { id: 'c-29', title: 'C-29 الرسوم البيانية', Demo: ChartsDemo },
  {
    id: 'c-30', title: 'C-30 صف مسار اللغة',
    Demo: () => (
      <LanguageTrackTable caption="مسارات اللغات لمحاضرة (مثال)" tracks={TRACKS}
        actions={(t) => <><IconButton icon={Eye} label={`معاينة ${t.native}`} /><IconButton icon={Pencil} label={`تحرير ${t.native}`} /></>} />
    ),
  },
  { id: 'c-31', title: 'C-31 سطر النص المفرّغ', Demo: TranscriptDemo },
  { id: 'c-32', title: 'C-32 فقاعات معاجم', Demo: BubblesDemo },
  {
    id: 'c-33', title: 'C-33 شريحة النطاق',
    Demo: () => (
      <State label="كل الدروس · درس محدد · مقفل بعد أول رسالة (مرّر المؤشر للتلميح)">
        <ScopeChip onClick={() => {}} />
        <ScopeChip lectureTitle="محاضرة في الفقه (مثال)" onClick={() => {}} />
        <ScopeChip lectureTitle="محاضرة في الفقه (مثال)" locked />
      </State>
    ),
  },
  { id: 'c-34', title: 'C-34 التاريخ والوقت', Demo: DateDemo },
  { id: 'c-35', title: 'C-35 السمة واللغة', Demo: ThemeLangDemo },
  { id: 'c-36', title: 'C-36 الترقيم و«عرض المزيد»', Demo: PaginationDemo },
  { id: 'c-37', title: 'C-37 لوحة الأوامر', Demo: CommandDemo },
]
