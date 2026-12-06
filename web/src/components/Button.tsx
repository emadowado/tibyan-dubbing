import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cx } from '../lib/cx'
import { Icon, Spinner, type IconComponent } from './Icon'

export type ButtonVariant = 'primary' | 'saffron' | 'secondary' | 'tonal' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

// Disabled = explicit colours, never opacity (spec §3.1); replaces the variant classes so no hover/press applies.
const DISABLED: Record<ButtonVariant, string> = {
  primary: 'bg-surface-sunken text-text-disabled', saffron: 'bg-surface-sunken text-text-disabled',
  tonal: 'bg-surface-sunken text-text-disabled', danger: 'bg-surface-sunken text-text-disabled',
  secondary: 'border-[1.5px] border-border-subtle text-text-disabled', ghost: 'text-text-disabled',
}
const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary group-hover:bg-primary-hover group-active:bg-primary-pressed group-active:scale-[0.98] reduced:group-active:scale-100',
  saffron: 'bg-saffron text-on-saffron group-hover:bg-[#1A6B60] dark:group-hover:bg-[#8EC0B9] group-active:bg-[color-mix(in_srgb,var(--color-saffron),#000_4%)] dark:group-active:bg-[color-mix(in_srgb,var(--color-saffron),#000_4%)]',
  secondary: 'border-[1.5px] border-primary dark:border-link text-link group-hover:bg-primary-soft group-active:bg-surface-tint group-active:border-2',
  tonal: 'bg-primary-soft text-link t-layer',
  ghost: 'text-link group-hover:bg-surface-sunken t-press',
  danger: 'bg-error text-on-error group-hover:bg-[color-mix(in_srgb,var(--color-error),#000_6%)] group-active:bg-[color-mix(in_srgb,var(--color-error),#000_10%)]',
}
const SIZE: Record<ButtonSize, string> = {
  sm: 'h-9 px-4 rounded-sm text-label', // 36 visual inside a 44 hit area
  md: 'h-11 px-5 rounded-md text-body-sm font-semibold',
  lg: 'h-[52px] px-6 rounded-md text-body-lg font-semibold',
}

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  leadingIcon?: IconComponent
  trailingIcon?: IconComponent
  /** mirror the trailing icon in RTL (chevrons/arrows) */
  mirrorTrailing?: boolean
  loading?: boolean
  /** aria-disabled: stays focusable and discoverable, but inert */
  disabled?: boolean
  /** full width (primary actions in mobile sheets and forms) */
  block?: boolean
  children: ReactNode
}

/** C-01 Button. Outer <button> is the ≥44px hit area; the inner span draws the variant. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', leadingIcon, trailingIcon, mirrorTrailing, loading, disabled, block, className, onClick, children, type = 'button', ...rest },
  ref,
) {
  const inert = disabled || loading
  return (
    <button
      ref={ref}
      type={type}
      aria-disabled={disabled || undefined}
      aria-busy={loading || undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => (inert ? e.preventDefault() : onClick?.(e))}
      className={cx('t-hit group inline-flex min-h-touch items-center justify-center', inert && 'cursor-not-allowed', block && 'w-full', className)}
      {...rest}
    >
      <span
        className={cx(
          't-visual inline-flex items-center justify-center gap-2 whitespace-nowrap transition-[background-color,border-color,transform] duration-fast',
          SIZE[size], disabled ? DISABLED[variant] : VARIANT[variant], block && 'w-full',
        )}
      >
        {loading ? <Spinner size={16} /> : leadingIcon && <Icon icon={leadingIcon} size={20} />}
        <span>{children}</span>
        {trailingIcon && <Icon icon={trailingIcon} size={20} mirror={mirrorTrailing} />}
      </span>
    </button>
  )
})

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled' | 'aria-label'> & {
  icon: IconComponent
  /** required accessible name, in the UI language */
  label: string
  variant?: 'ghost' | 'tonal' | 'filled'
  /** toggle buttons (captions, save): aria-pressed + filled icon + 2px underline */
  pressed?: boolean
  mirror?: boolean
  disabled?: boolean
  iconSize?: number
  /** show the hover/focus tooltip (desktop); off for buttons whose label is visible nearby */
  tooltip?: boolean
}

const ICON_VARIANT = {
  ghost: 'text-text-secondary t-layer',
  tonal: 'bg-primary-soft text-link t-layer',
  filled: 'bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-pressed',
}

/** C-02 Icon button: 44×44, pill, always named. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = 'ghost', pressed, mirror, disabled, iconSize = 24, tooltip = true, className, onClick, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      onClick={(e) => (disabled ? e.preventDefault() : onClick?.(e))}
      className={cx(
        'relative inline-flex size-11 shrink-0 items-center justify-center rounded-pill transition-colors duration-fast',
        disabled ? cx('cursor-not-allowed text-text-disabled', variant !== 'ghost' && 'bg-surface-sunken') : ICON_VARIANT[variant],
        pressed && !disabled && variant === 'ghost' && 'text-link',
        tooltip && 't-tip',
        className,
      )}
      {...rest}
    >
      <Icon icon={icon} size={iconSize} mirror={mirror} filled={pressed} />
      {pressed && <span aria-hidden="true" className="absolute bottom-1 h-0.5 w-4 rounded-pill bg-current" />}
    </button>
  )
})

/** C-01 visuals on a link (navigation stays a link, not a button): `to` for routes, `href` for files such as .ics. */
export function LinkButton({ to, href, download, variant = 'primary', size = 'md', leadingIcon, className, children }: {
  to?: string
  href?: string
  download?: boolean
  variant?: Exclude<ButtonVariant, 'danger'>
  size?: ButtonSize
  leadingIcon?: IconComponent
  className?: string
  children: ReactNode
}) {
  const inner = (
    <span className={cx('t-visual inline-flex items-center justify-center gap-2 whitespace-nowrap transition-[background-color,border-color,transform] duration-fast', SIZE[size], VARIANT[variant])}>
      {leadingIcon && <Icon icon={leadingIcon} size={20} />}
      <span>{children}</span>
    </span>
  )
  const cls = cx('t-hit group inline-flex min-h-touch items-center justify-center no-underline', className)
  return to ? <Link to={to} className={cls}>{inner}</Link> : <a href={href} download={download || undefined} className={cls}>{inner}</a>
}
