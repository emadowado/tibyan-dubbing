import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { cx } from '../lib/cx'
import { Icon, type IconComponent } from './Icon'

type Base = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled' | 'children'> & {
  children: ReactNode
  disabled?: boolean
  icon?: IconComponent
  count?: number
}

const VISUAL = 't-visual inline-flex h-9 items-center gap-1.5 rounded-pill px-3.5 text-label transition-colors duration-fast'
const OFF = 'bg-surface-sunken text-text-disabled border border-border-subtle'

function ChipShell({ visual, disabled, onClick, className, children, type = 'button', ...rest }: Base & { visual: string }) {
  return (
    <button
      type={type}
      aria-disabled={disabled || undefined}
      onClick={(e) => (disabled ? e.preventDefault() : onClick?.(e))}
      className={cx('t-hit inline-flex min-h-touch shrink-0 items-center', disabled && 'cursor-not-allowed', className)}
      {...rest}
    >
      <span className={cx(VISUAL, disabled ? OFF : visual)}>{children}</span>
    </button>
  )
}

const Count = ({ n }: { n?: number }) =>
  n === undefined ? null : <span className="tabular text-text-tertiary">({new Intl.NumberFormat('ar-SA').format(n)})</span>

/** C-06 Filter chip: toggles with aria-pressed; selected shows a leading check. */
export function FilterChip({ selected, icon, count, children, ...rest }: Base & { selected?: boolean }) {
  return (
    <ChipShell
      aria-pressed={!!selected}
      visual={cx('t-layer border', selected ? 'border-primary bg-primary-soft text-link' : 'border-border-strong bg-surface text-text-secondary')}
      {...rest}
    >
      {selected ? <Icon icon={Check} size={16} /> : icon && <Icon icon={icon} size={16} />}
      {children}
      <Count n={count} />
    </ChipShell>
  )
}

/** C-06 Topic chip: sunken, selected = primary fill. */
export function TopicChip({ selected, icon, count, children, ...rest }: Base & { selected?: boolean }) {
  return (
    <ChipShell
      aria-pressed={selected === undefined ? undefined : selected}
      visual={cx('t-layer', selected ? 'bg-primary text-on-primary' : 'bg-surface-sunken text-text-primary')}
      {...rest}
    >
      {icon && <Icon icon={icon} size={16} />}
      {children}
      <Count n={count} />
    </ChipShell>
  )
}

/** C-06 Language chip: native name + one status «متاحة». Languages under review are never shown to visitors. */
export function LanguageChip({ selected, lang, statusLabel = 'متاحة', children, ...rest }: Base & { selected?: boolean; lang: string; statusLabel?: string }) {
  return (
    <ChipShell
      aria-pressed={!!selected}
      visual={cx('t-layer border', selected ? 'border-primary bg-primary-soft text-link' : 'border-border-strong bg-surface text-text-primary')}
      {...rest}
    >
      <span lang={lang}>{children}</span>
      <span className="inline-flex items-center gap-0.5 text-caption text-success">
        <Icon icon={Check} size={16} />
        {statusLabel}
      </span>
    </ChipShell>
  )
}

/** C-06 Removable active filter: primary-soft with trailing ×; the whole chip removes it. */
export function RemovableChip({ children, removeLabel = 'إزالة', ...rest }: Omit<Base, 'children'> & { children: string; removeLabel?: string }) {
  return (
    <ChipShell aria-label={`${removeLabel}: ${children}`} visual="t-layer bg-primary-soft text-link pe-1.5" {...rest}>
      {children}
      <Icon icon={X} size={24} />
    </ChipShell>
  )
}
