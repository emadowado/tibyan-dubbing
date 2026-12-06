import { ArchMask } from '../components/brand/ArchMask'
import { Logo } from '../components/brand/Logo'
import type { CatalogueSection } from './kit'

// Moved from the M1 token demo.
const TYPE = ['display-lg', 'display', 'h1', 'h2', 'h3', 'body-lg', 'body', 'body-sm', 'label', 'caption'] as const
const typeClass: Record<(typeof TYPE)[number], string> = {
  'display-lg': 'text-display-lg font-heading', display: 'text-display font-heading', h1: 'text-h1 font-heading',
  h2: 'text-h2 font-heading', h3: 'text-h3', 'body-lg': 'text-body-lg', body: 'text-body', 'body-sm': 'text-body-sm',
  label: 'text-label', caption: 'text-caption',
}
const SWATCHES = [
  'canvas', 'surface', 'surface-raised', 'surface-sunken', 'surface-tint', 'surface-saffron-tint', 'primary', 'primary-soft',
  'saffron', 'text-primary', 'text-secondary', 'text-tertiary', 'border-strong', 'success', 'warning', 'error', 'info', 'live', 'focus',
]

export const foundations: CatalogueSection[] = [
  {
    id: 'brand',
    title: 'الشعار وقناع القوس',
    Demo: () => (
      <div className="flex flex-wrap items-center gap-6">
        <Logo height={56} />
        <Logo variant="stacked" height={48} />
        <Logo variant="symbol" height={32} />
        <Logo height={40} latin />
        <ArchMask className="flex h-40 w-64 items-end bg-primary p-4">
          <span className="text-label text-on-primary">قناع القوس للوسائط</span>
        </ArchMask>
      </div>
    ),
  },
  {
    id: 'type',
    title: 'سلّم الخطوط',
    Demo: () => (
      <div className="space-y-3">
        {TYPE.map((t) => (
          <p key={t} className={typeClass[t]}>
            <span className="tabular me-3 text-caption text-text-tertiary" dir="ltr">{t}</span>
            تبيان: درس الحرمين واضحًا بلغتك
          </p>
        ))}
      </div>
    ),
  },
  {
    id: 'colour',
    title: 'الألوان',
    Demo: () => (
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        {SWATCHES.map((s) => (
          <li key={s} className="rounded-md bg-surface p-2 shadow-0">
            <div className="h-12 rounded-sm shadow-0" style={{ background: `var(--color-${s})` }} />
            <code className="font-mono text-caption text-text-secondary" dir="ltr">--color-{s}</code>
          </li>
        ))}
      </ul>
    ),
  },
]
