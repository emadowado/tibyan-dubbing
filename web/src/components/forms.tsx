import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Check, ChevronDown, CircleExclamationPoint } from 'lucide-react'
import { cx } from '../lib/cx'
import { Icon, Spinner } from './Icon'

type FieldMeta = { label: string; helper?: string; error?: string; loading?: boolean }

const CONTROL = cx(
  'w-full rounded-sm border bg-surface px-3.5 text-body text-text-primary placeholder:text-text-tertiary transition-[border-color,box-shadow] duration-fast',
  'focus:outline-none focus:border-focus focus:shadow-[inset_0_0_0_1px_var(--color-focus)]',
  'disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-sunken disabled:text-text-disabled',
)
const controlState = (error?: string) => (error ? 'border-error shadow-[inset_0_0_0_1px_var(--color-error)]' : 'border-border-strong')

/** Label above (14/500, gap 6), helper or error below; wires aria-invalid / aria-describedby. */
function Field({ label, helper, error, loading, children }: FieldMeta & { children: (a: { id: string; describedBy?: string }) => ReactNode }) {
  const id = useId()
  const msg = `${id}-msg`
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-text-primary">{label}</label>
      <div className="relative">
        {children({ id, describedBy: error || helper ? msg : undefined })}
        {loading && <Spinner size={16} className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-text-tertiary" />}
      </div>
      {error ? (
        <p id={msg} className="flex items-center gap-1 text-caption text-error">
          <Icon icon={CircleExclamationPoint} size={16} />
          {error}
        </p>
      ) : (
        helper && <p id={msg} className="text-caption text-text-tertiary">{helper}</p>
      )}
    </div>
  )
}

/** C-12 Text input, 48px. For email/URL/password pass dir="ltr" (spec §8.5). */
export function TextField({ label, helper, error, loading, className, ...rest }: FieldMeta & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Field label={label} helper={helper} error={error} loading={loading}>
      {({ id, describedBy }) => (
        <input id={id} aria-invalid={!!error || undefined} aria-describedby={describedBy} className={cx(CONTROL, controlState(error), 'h-12', loading && 'pe-10', className)} {...rest} />
      )}
    </Field>
  )
}

/** C-12 Textarea, min 96px. */
export function TextArea({ label, helper, error, loading, className, ...rest }: FieldMeta & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Field label={label} helper={helper} error={error} loading={loading}>
      {({ id, describedBy }) => (
        <textarea id={id} aria-invalid={!!error || undefined} aria-describedby={describedBy} className={cx(CONTROL, controlState(error), 'min-h-24 py-3', className)} {...rest} />
      )}
    </Field>
  )
}

/** C-12 Select (native), 48px, chevron at inline-end. */
export function Select({ label, helper, error, loading, className, children, ...rest }: FieldMeta & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <Field label={label} helper={helper} error={error} loading={loading}>
      {({ id, describedBy }) => (
        <>
          <select id={id} aria-invalid={!!error || undefined} aria-describedby={describedBy} className={cx(CONTROL, controlState(error), 'h-12 appearance-none pe-10', className)} {...rest}>
            {children}
          </select>
          {!loading && <Icon icon={ChevronDown} size={20} className="pointer-events-none absolute end-3.5 top-1/2 -translate-y-1/2 text-text-tertiary" />}
        </>
      )}
    </Field>
  )
}

type CheckProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }
const BOX = 'peer relative size-[22px] shrink-0 cursor-pointer appearance-none border-2 border-border-strong bg-surface transition-colors duration-fast checked:border-primary checked:bg-primary disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-sunken'
const ROW = 'inline-flex min-h-touch items-center gap-3 text-body has-[:disabled]:cursor-not-allowed has-[:disabled]:text-text-disabled'

/** C-12 Checkbox: 22px box; the label makes the hit area ≥44px. */
export const Checkbox = forwardRef<HTMLInputElement, CheckProps>(function Checkbox({ label, className, ...rest }, ref) {
  return (
    <label className={cx(ROW, className)}>
      <span className="relative inline-flex items-center">
        <input ref={ref} type="checkbox" className={cx(BOX, 'rounded-xs')} {...rest} />
        <Icon icon={Check} size={16} strokeWidth={3} className="pointer-events-none absolute start-[3px] hidden text-on-primary peer-checked:block" />
      </span>
      <span>{label}</span>
    </label>
  )
})

/** C-12 Radio: 22px circle, primary dot when checked. Group several under a <fieldset>. */
export function Radio({ label, className, ...rest }: CheckProps) {
  return (
    <label className={cx(ROW, 'relative', className)}>
      <input type="radio" className={cx(BOX, 'rounded-pill checked:shadow-[inset_0_0_0_4px_var(--color-surface)]')} {...rest} />
      <span>{label}</span>
    </label>
  )
}

/** C-12 Switch: track 48×28, thumb 24, label at inline-start; role="switch". */
export function Switch({ label, className, ...rest }: CheckProps) {
  return (
    <label className={cx(ROW, 'relative justify-between', className)}>
      <span>{label}</span>
      <input type="checkbox" role="switch" className="peer sr-only" {...rest} />
      <span
        aria-hidden="true"
        className={cx(
          'relative h-7 w-12 shrink-0 cursor-pointer rounded-pill bg-border-strong transition-colors duration-fast peer-checked:bg-primary',
          'peer-focus-visible:outline peer-focus-visible:outline-[length:var(--focus-width)] peer-focus-visible:outline-focus peer-focus-visible:outline-offset-[var(--focus-offset)]',
          'peer-disabled:cursor-not-allowed peer-disabled:bg-surface-sunken',
          'after:absolute after:top-0.5 after:start-0.5 after:size-6 after:rounded-pill after:bg-surface-raised after:shadow-1 after:transition-[inset-inline-start] after:duration-base',
          'peer-checked:after:start-[22px] peer-disabled:after:bg-text-disabled',
        )}
      />
    </label>
  )
}

/** C-12 Slider (speed, caption size): value shown in the label row; keyboard arrows step it. */
export function Slider({ label, value, min = 0, max = 100, step = 1, format = String, onChange, disabled }: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  format?: (v: number) => string
  onChange: (v: number) => void
  disabled?: boolean
}) {
  const id = useId()
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className={cx('text-label', disabled ? 'text-text-disabled' : 'text-text-primary')}>{label}</label>
        <output htmlFor={id} className="tabular text-label text-text-secondary">{format(value)}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(Number(e.target.value))}
        className="t-range w-full"
        style={{ ['--fill' as string]: `${pct}%` }}
      />
    </div>
  )
}
