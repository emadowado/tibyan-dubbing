import { useState } from 'react'
import { ArrowLeft, Bookmark, ChevronRight, Download, Captions, Share2, Trash, Plus } from 'lucide-react'
import {
  Banner, BottomSheet, BottomTabBar, Button, Checkbox, ConfirmDialog, ContentSkeleton, EmptyState, ErrorState, ExampleBadge,
  FilterChip, IconButton, LanguageChip, LectureCard, LiveLabel, NextLabel, Radio, RemovableChip, SearchField, SegmentedControl,
  Select, Slider, StatusBadge, SuggestionGroup, Switch, Tabs, TextArea, TextField, TopAppBar, TopicChip, useToast,
  type ButtonSize, type ButtonVariant, type LectureCardData,
} from '../components'
import { normalizeArabic } from '../lib/arabic'
import { arabicMinutes, formatDuration, formatHijri } from '../lib/format'
import { useDelayed } from '../lib/useDelayed'
import { Interactive, Specimens, State, type CatalogueSection } from './kit'

// Self-checks for the non-trivial helpers (run whenever the dev catalogue loads).
console.assert(normalizeArabic('أَحْكَامُ الصّلاة') === 'احكام الصلاه', 'normalizeArabic: hamza/tashkeel/ta marbuta')
console.assert(normalizeArabic('إِلـــى آخره') === 'الي اخره', 'normalizeArabic: alef variants/tatweel/alef maqsura')
console.assert(formatDuration(754) === '12:34' && formatDuration(3723) === '1:02:03', 'formatDuration')
console.assert(arabicMinutes(12) === '١٢ دقيقة' && arabicMinutes(3) === '٣ دقائق' && arabicMinutes(2) === 'دقيقتين', 'arabicMinutes')

// Example data only (prompt §13): placeholder names, «مثال» on every datum, no Quran text, no counts.
const DATE = formatHijri(new Date(2026, 11, 4))
const LECTURES: LectureCardData[] = [
  { href: '/lecture/example-1', title: 'محاضرة في الفقه (مثال)', sheikh: 'الشيخ (مثال)', place: 'المسجد الحرام', date: DATE, duration: 2754, example: true, languages: ['ar', 'en', 'ur'] },
  { href: '/lecture/example-2', title: 'درس في السيرة النبوية مع عنوان أطول ليظهر الالتفاف على سطرين (مثال)', sheikh: 'الشيخ (مثال)', date: DATE, duration: 3723, example: true, languages: ['ar', 'id'] },
  { href: '/lecture/example-3', title: 'مجلس في الآداب (مثال)', sheikh: 'الشيخ (مثال)', date: DATE, duration: 754, example: true, next: 'بعد العصر', languages: ['ar'] },
]
const VARIANTS: ButtonVariant[] = ['primary', 'saffron', 'secondary', 'tonal', 'ghost', 'danger']
const VARIANT_AR: Record<ButtonVariant, string> = { primary: 'أساسي', saffron: 'مميّز فيروزي (للبطل فقط)', secondary: 'محدد', tonal: 'نغمي', ghost: 'شفاف', danger: 'خطر' }
const SIZES: ButtonSize[] = ['sm', 'md', 'lg']

const cardActions = (
  <>
    <IconButton icon={Bookmark} label="حفظ" />
    <IconButton icon={Share2} label="مشاركة" />
  </>
)

function ButtonsDemo() {
  return (
    <div className="space-y-6">
      <Interactive />
      {VARIANTS.map((v) => (
        <State key={v} label={VARIANT_AR[v]}>
          {SIZES.map((s) => <Button key={s} variant={v} size={s}>زر {s}</Button>)}
          <Button variant={v} leadingIcon={Download}>تنزيل</Button>
          <Button variant={v} trailingIcon={ChevronRight} mirrorTrailing>التالي</Button>
          <Button variant={v} loading>جارٍ الحفظ</Button>
          <Button variant={v} disabled>معطّل</Button>
        </State>
      ))}
      <State label="عرض كامل (إجراء أساسي في نموذج أو ورقة على الجوال)" className="max-w-sm">
        <Button block>متابعة</Button>
      </State>
    </div>
  )
}

function IconButtonsDemo() {
  const [saved, setSaved] = useState(false)
  const [cc, setCc] = useState(true)
  return (
    <Specimens>
      <State label="شفاف · نغمي · ممتلئ">
        <IconButton icon={Share2} label="مشاركة" />
        <IconButton icon={Share2} label="مشاركة" variant="tonal" />
        <IconButton icon={Plus} label="إضافة" variant="filled" />
      </State>
      <State label="تبديل (aria-pressed): غير مفعّل / مفعّل">
        <IconButton icon={Bookmark} label="حفظ" pressed={saved} onClick={() => setSaved(!saved)} />
        <IconButton icon={Captions} label="الترجمة النصية" pressed={cc} onClick={() => setCc(!cc)} />
      </State>
      <State label="معطّل">
        <IconButton icon={Share2} label="مشاركة" disabled />
        <IconButton icon={Plus} label="إضافة" variant="filled" disabled />
      </State>
      <State label="سهم رجوع (ينعكس مع الاتجاه)">
        <IconButton icon={ArrowLeft} label="رجوع" mirror />
        <IconButton icon={ChevronRight} label="التالي" mirror />
      </State>
    </Specimens>
  )
}

function SearchDemo() {
  const [q, setQ] = useState('')
  return (
    <Specimens cols="xl:grid-cols-2">
      <State label="افتراضي (اكتب لإظهار زر المسح؛ البحث بعد ٢٥٠ مللي ثانية من التوقف)" className="[&>div]:block">
        <SearchField onSearch={setQ} />
        <p className="text-caption text-text-tertiary">
          آخر بحث: «{q}» ← بعد التطبيع: «<bdi>{normalizeArabic(q)}</bdi>»
        </p>
      </State>
      <State label="مع نص + جارٍ التحميل" className="[&>div]:block">
        <SearchField defaultValue="الصلاة" loading />
      </State>
      <State label="اقتراحات (تظهر عند التركيز)" className="[&>div]:block">
        <SearchField
          suggestions={
            <>
              <SuggestionGroup title="عمليات بحث سابقة">
                <p className="text-body-sm">الصيام (مثال)</p>
              </SuggestionGroup>
              <SuggestionGroup title="مواضيع">
                <div className="flex flex-wrap gap-x-2"><TopicChip>الفقه</TopicChip><TopicChip>السيرة</TopicChip></div>
              </SuggestionGroup>
              <SuggestionGroup title="محاضرات">
                <a href="#c-05" className="flex min-h-touch items-center text-body-sm text-link">محاضرة في الفقه (مثال)</a>
              </SuggestionGroup>
            </>
          }
        />
      </State>
    </Specimens>
  )
}

function ChipsDemo() {
  const [sel, setSel] = useState<string[]>(['fiqh'])
  const [filters, setFilters] = useState(['الفقه', 'العربية', 'المسجد الحرام'])
  const toggle = (k: string) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))
  return (
    <Specimens>
      <State label="تصفية: افتراضي · محدد · معطّل">
        <FilterChip selected={sel.includes('fiqh')} onClick={() => toggle('fiqh')}>الفقه</FilterChip>
        <FilterChip selected={sel.includes('sira')} onClick={() => toggle('sira')} count={12}>السيرة</FilterChip>
        <FilterChip disabled>التفسير</FilterChip>
      </State>
      <State label="موضوع: افتراضي · محدد">
        <TopicChip>العقيدة</TopicChip>
        <TopicChip selected>الآداب</TopicChip>
      </State>
      <State label="لغة (حالة واحدة «متاحة»)">
        <LanguageChip lang="en">English</LanguageChip>
        <LanguageChip lang="ur" selected>اردو</LanguageChip>
      </State>
      <State label="عوامل تصفية نشطة قابلة للإزالة">
        {filters.map((f) => <RemovableChip key={f} onClick={() => setFilters(filters.filter((x) => x !== f))}>{f}</RemovableChip>)}
        {!filters.length && <Button size="sm" variant="ghost" onClick={() => setFilters(['الفقه', 'العربية', 'المسجد الحرام'])}>إعادة</Button>}
      </State>
    </Specimens>
  )
}

function TabsDemo() {
  const [seg, setSeg] = useState<'auto' | 'light' | 'dark'>('auto')
  const [tab, setTab] = useState('overview')
  const panel = (t: string) => <p className="text-body-sm text-text-secondary">محتوى تبويب «{t}» (مثال).</p>
  return (
    <div className="space-y-8">
      <SegmentedControl label="مقطّع: السمة" value={seg} onChange={setSeg} className="max-w-sm"
        options={[{ value: 'auto', label: 'تلقائي' }, { value: 'light', label: 'فاتح' }, { value: 'dark', label: 'داكن' }]} />
      <Tabs label="أقسام المحاضرة" value={tab} onChange={setTab} items={[
        { id: 'overview', label: 'نظرة عامة', content: panel('نظرة عامة') },
        { id: 'zubda', label: 'الزبدة', content: panel('الزبدة') },
        { id: 'transcript', label: 'النص المفرّغ', content: panel('النص المفرّغ') },
        { id: 'chapters', label: 'الفصول', content: panel('الفصول') },
        { id: 'clips', label: 'المقاطع', content: panel('المقاطع') },
      ]} />
      <Interactive>الأسهم تتبع اتجاه الصفحة؛ Home وEnd للأول والأخير.</Interactive>
    </div>
  )
}

function CardsDemo() {
  const [a, b, c] = LECTURES
  return (
    <div className="space-y-8">
      <State label="بطل (Hero) مع الدرس القادم" className="[&>div]:block">
        <LectureCard variant="hero" data={{ ...a, next: `${DATE} · بعد المغرب` }} actions={cardActions} />
      </State>
      <State label="بطاقة صف (٢٦٠) في شريط أفقي + حالة مباشر" className="[&>div]:block">
        <div className="flex snap-x gap-4 overflow-x-auto pb-2">
          <LectureCard data={a} actions={cardActions} />
          <LectureCard data={{ ...b, live: true }} />
          <LectureCard data={c} />
          <div className="w-[260px] shrink-0"><ContentSkeleton shape="card" /></div>
        </div>
      </State>
      <State label="صف قائمة (٨٨) + هيكل التحميل" className="[&>div]:block">
        <div className="max-w-2xl divide-y divide-border-subtle">
          <LectureCard variant="list" data={a} actions={<IconButton icon={Bookmark} label="حفظ" />} />
          <LectureCard variant="list" data={b} />
          <ContentSkeleton shape="row" />
        </div>
      </State>
      <State label="شبكة: ٣ أعمدة على سطح المكتب، ٢ على اللوحي، ١ على الجوال" className="[&>div]:block">
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {LECTURES.map((l) => <LectureCard key={l.href} variant="grid" data={l} />)}
        </div>
      </State>
    </div>
  )
}

function FormsDemo() {
  const [speed, setSpeed] = useState(1.25)
  const [size, setSize] = useState(100)
  const fmt = new Intl.NumberFormat('ar-SA')
  return (
    <div className="space-y-8">
      <Specimens>
        <TextField label="الاسم" placeholder="مثال: عبد الله" helper="يظهر في التقرير فقط." />
        <TextField label="البريد الإلكتروني" type="email" dir="ltr" defaultValue="name@example" error="أدخل بريدًا صحيحًا مثل name@example.com" />
        <TextField label="المعرّف" defaultValue="LEC-0001" disabled helper="لا يمكن تعديله." />
        <TextField label="التحقق" defaultValue="جارٍ التحقق" loading />
        <Select label="المكان" defaultValue="haram">
          <option value="haram">المسجد الحرام</option>
          <option value="nabawi">المسجد النبوي</option>
        </Select>
        <TextArea label="ملاحظة" placeholder="اكتب ملاحظتك" helper="اختياري." />
      </Specimens>
      <Specimens>
        <State label="مربعات اختيار">
          <div className="flex flex-col">
            <Checkbox label="غير محدد" />
            <Checkbox label="محدد" defaultChecked />
            <Checkbox label="معطّل" disabled />
            <Checkbox label="معطّل ومحدد" disabled defaultChecked />
          </div>
        </State>
        <State label="أزرار راديو">
          <fieldset className="flex flex-col">
            <legend className="sr-only">الترتيب</legend>
            <Radio name="sort" label="الأحدث" defaultChecked />
            <Radio name="sort" label="الأقدم" />
            <Radio name="sort" label="معطّل" disabled />
          </fieldset>
        </State>
        <State label="مفاتيح">
          <div className="flex w-full max-w-xs flex-col">
            <Switch label="الترجمة النصية" defaultChecked />
            <Switch label="تقليل الحركة" />
            <Switch label="معطّل" disabled />
          </div>
        </State>
      </Specimens>
      <Specimens cols="md:grid-cols-2">
        <Slider label="سرعة التشغيل" value={speed} min={0.5} max={2} step={0.25} onChange={setSpeed} format={(v) => `${fmt.format(v)}×`} />
        <Slider label="حجم الترجمة النصية" value={size} min={80} max={160} step={10} onChange={setSize} format={(v) => `${fmt.format(v)}٪`} />
        <Slider label="معطّل" value={50} onChange={() => {}} disabled />
      </Specimens>
    </div>
  )
}

function SheetDemo() {
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <Button variant="tonal" onClick={() => setOpen(true)}>فتح الورقة السفلية</Button>
      <Interactive>Esc أو زر الإغلاق أو النقر خارجها يغلقها، ويعود التركيز إلى الزر.</Interactive>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="لغة الترجمة (مثال)"
        footer={<Button block onClick={() => setOpen(false)}>تطبيق</Button>}
      >
        <fieldset className="flex flex-col">
          <legend className="sr-only">اللغة</legend>
          <Radio name="sheet-lang" label="العربية" defaultChecked />
          <Radio name="sheet-lang" label={<span lang="en">English</span>} />
          <Radio name="sheet-lang" label={<span lang="ur">اردو</span>} />
        </fieldset>
      </BottomSheet>
    </div>
  )
}

function ConfirmDemo() {
  const [which, setWhich] = useState<'none' | 'plain' | 'danger'>('none')
  const [busy, setBusy] = useState(false)
  const close = () => { setWhich('none'); setBusy(false) }
  return (
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" onClick={() => setWhich('plain')}>تأكيد عادي</Button>
      <Button variant="danger" leadingIcon={Trash} onClick={() => setWhich('danger')}>حذف (مدمّر)</Button>
      <ConfirmDialog open={which === 'plain'} onClose={close} onConfirm={close} title="نشر المحاضرة؟" body="ستظهر للزوار فورًا." confirmLabel="نشر" />
      <ConfirmDialog
        open={which === 'danger'}
        onClose={close}
        onConfirm={() => { setBusy(true); setTimeout(close, 1200) }}
        loading={busy}
        danger
        title="حذف المحاضرة «محاضرة في الفقه (مثال)»؟"
        body="لا يمكن التراجع عن الحذف."
        confirmLabel="حذف"
      />
    </div>
  )
}

function ToastDemo() {
  const toast = useToast()
  return (
    <div className="flex flex-wrap gap-3">
      <Button variant="tonal" onClick={() => toast({ message: 'تم نسخ الرابط.' })}>إشعار (٥ ث)</Button>
      <Button variant="tonal" onClick={() => toast({ message: 'حُذفت من المحفوظات.', actionLabel: 'تراجع', onAction: () => toast({ message: 'أُعيدت إلى المحفوظات.' }) })}>
        إشعار مع إجراء (٨ ث)
      </Button>
    </div>
  )
}

function BannersDemo() {
  const [online, setOnline] = useState(true)
  return (
    <div className="space-y-3">
      <Banner kind="offline" action={{ label: 'إعادة المحاولة', onClick: () => {} }} />
      {online ? <Banner kind="online" onDismiss={() => setOnline(false)} /> : (
        <Button size="sm" variant="ghost" onClick={() => setOnline(true)}>إظهار «عاد الاتصال» (يختفي بعد ٣ ث)</Button>
      )}
      <Banner kind="rate-limited" retryAfterSeconds={720} />
      <Banner kind="service-down" />
      <Banner kind="demo" />
    </div>
  )
}

function SkeletonDemo() {
  const [loading, setLoading] = useState(false)
  const show = useDelayed(loading, 300)
  return (
    <div className="space-y-6">
      <Specimens>
        <State label="بطاقة" className="[&>div]:block"><ContentSkeleton shape="card" /></State>
        <State label="صف قائمة" className="[&>div]:block"><ContentSkeleton shape="row" count={2} /></State>
        <State label="فقاعة محادثة" className="[&>div]:block"><ContentSkeleton shape="bubble" /></State>
        <State label="مؤشر (KPI)" className="[&>div]:block"><ContentSkeleton shape="kpi" /></State>
        <State label="جدول" className="[&>div]:block"><ContentSkeleton shape="table" /></State>
      </Specimens>
      <State label="يظهر فقط إذا تجاوز التحميل ٣٠٠ مللي ثانية" className="[&>div]:block">
        <Button size="sm" variant="secondary" onClick={() => { setLoading(true); setTimeout(() => setLoading(false), 2000) }}>محاكاة تحميل ٢ ث</Button>
        {show && <ContentSkeleton shape="row" />}
      </State>
      <Interactive>الوميض ثابت عند تفعيل «تقليل الحركة».</Interactive>
    </div>
  )
}

export const m2a: CatalogueSection[] = [
  { id: 'c-01', title: 'C-01 الزر', Demo: ButtonsDemo },
  { id: 'c-02', title: 'C-02 زر الأيقونة', Demo: IconButtonsDemo },
  {
    id: 'c-03', title: 'C-03 شريط التبويب السفلي',
    Demo: () => (
      <Specimens cols="md:grid-cols-2">
        <State label="النشط: الرئيسية" className="[&>div]:block"><BottomTabBar position="static" current="/" /></State>
        <State label="النشط: معاجم" className="[&>div]:block"><BottomTabBar position="static" current="/maajem" /></State>
      </Specimens>
    ),
  },
  {
    id: 'c-04', title: 'C-04 الشريط العلوي',
    Demo: () => (
      <div className="space-y-4">
        <State label="الرئيسية (قبل التمرير)" className="[&>div]:block"><TopAppBar sticky={false} current="/" scrolled={false} /></State>
        <State label="صفحة تفاصيل بزر رجوع (بعد التمرير)" className="[&>div]:block">
          <TopAppBar sticky={false} current="/lectures" title="محاضرة في الفقه (مثال)" backTo="/lectures" scrolled />
        </State>
        <Interactive>على الجوال: الرمز أو زر الرجوع · العنوان · بحث · اللغة · الإعدادات. من ١٠٢٤: الشعار · الروابط الأربعة · حقل البحث.</Interactive>
      </div>
    ),
  },
  { id: 'c-05', title: 'C-05 حقل البحث', Demo: SearchDemo },
  { id: 'c-06', title: 'C-06 الرقائق', Demo: ChipsDemo },
  { id: 'c-07', title: 'C-07 التحكم المقطّع والتبويبات', Demo: TabsDemo },
  { id: 'c-08', title: 'C-08 بطاقة المحاضرة', Demo: CardsDemo },
  {
    id: 'c-09', title: 'C-09 مباشر / الدرس القادم',
    Demo: () => (
      <State label="لا تتحرك أبدًا">
        <LiveLabel />
        <NextLabel when={`${DATE} · ٨:٠٠ م`} />
      </State>
    ),
  },
  {
    id: 'c-10', title: 'C-10 شارة «مثال»',
    Demo: () => (
      <Specimens>
        <State label="بجوار المعلومة التي تصفها">
          <span className="text-body">الشيخ (مثال)</span>
          <ExampleBadge />
        </State>
        <State label="واجهة إنجليزية">
          <span lang="en" dir="ltr" className="inline-flex items-center gap-3">
            <span className="text-body">Sheikh (example)</span>
            <ExampleBadge label="Example" srLabel="Illustrative data, not real" />
          </span>
        </State>
      </Specimens>
    ),
  },
  {
    id: 'c-11', title: 'C-11 شارة الحالة',
    Demo: () => (
      <Specimens cols="md:grid-cols-2">
        <State label="المحاضرة">
          {(['draft', 'review', 'published', 'archived'] as const).map((s) => <StatusBadge key={s} kind="lecture" status={s} />)}
        </State>
        <State label="مسار اللغة">
          {(['none', 'machine', 'review', 'approved', 'published'] as const).map((s) => <StatusBadge key={s} kind="track" status={s} />)}
        </State>
      </Specimens>
    ),
  },
  { id: 'c-12', title: 'C-12 عناصر النماذج', Demo: FormsDemo },
  { id: 'c-13', title: 'C-13 الورقة السفلية', Demo: SheetDemo },
  { id: 'c-14', title: 'C-14 حوار التأكيد', Demo: ConfirmDemo },
  { id: 'c-15', title: 'C-15 الإشعار المؤقت', Demo: ToastDemo },
  { id: 'c-16', title: 'C-16 لافتات النظام', Demo: BannersDemo },
  { id: 'c-17', title: 'C-17 هياكل التحميل', Demo: SkeletonDemo },
  {
    id: 'c-18', title: 'C-18 الحالة الفارغة',
    Demo: () => <EmptyState title="لا توجد محاضرات مطابقة" body="جرّب كلمات أخرى أو أزل بعض عوامل التصفية." action={<Button variant="tonal">مسح عوامل التصفية</Button>} />,
  },
  {
    id: 'c-19', title: 'C-19 حالة الخطأ',
    Demo: () => (
      <Specimens cols="md:grid-cols-2">
        <ErrorState title="تعذّر تحميل المحاضرات" body="تحقق من اتصالك ثم أعد المحاولة." action={<Button>إعادة المحاولة</Button>} />
        <ErrorState title="تعذّر حفظ التعديلات" body="لم تُفقد بياناتك. أعد المحاولة بعد قليل." action={<Button>إعادة المحاولة</Button>} refCode="ERR-7F3A-0001" />
      </Specimens>
    ),
  },
]
