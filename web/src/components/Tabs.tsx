import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from '../lib/cx'
import { Icon, type IconComponent } from './Icon'

type Option<T extends string> = { value: T; label: string; icon?: IconComponent }

/** C-07 Segmented control: native radios (arrow keys follow `dir` for free); selected segment raised, indicator slides 200ms. */
export function SegmentedControl<T extends string>({ label, options, value, onChange, name, className }: {
  label: string
  options: Option<T>[]
  value: T
  onChange: (v: T) => void
  name?: string
  className?: string
}) {
  const auto = useId()
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  return (
    <fieldset className={className}>
      <legend className="mb-1.5 text-label text-text-secondary">{label}</legend>
      {/* no padding on the row: each label fills the full 44px height; the 4px inset is on the visual span */}
      <div className="relative flex h-11 rounded-pill bg-surface-sunken">
        <span
          aria-hidden="true"
          className="absolute inset-y-1 rounded-pill bg-surface-raised shadow-1 transition-[inset-inline-start] duration-base ease-standard"
          style={{ width: `calc(100% / ${options.length} - 8px)`, insetInlineStart: `calc(100% * ${index} / ${options.length} + 4px)` }}
        />
        {options.map((o) => (
          <label key={o.value} className="relative flex flex-1 cursor-pointer">
            <input
              type="radio"
              name={name ?? auto}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              className="peer sr-only"
            />
            <span
              className={cx(
                'm-1 flex flex-1 items-center justify-center rounded-pill px-3 text-label transition-colors duration-fast',
                'peer-focus-visible:outline peer-focus-visible:outline-[length:var(--focus-width)] peer-focus-visible:outline-focus peer-focus-visible:outline-offset-[var(--focus-offset)]',
                o.value === value ? 'text-link font-semibold' : 'text-text-secondary',
              )}
            >
              {o.icon && <Icon icon={o.icon} size={20} className="me-1.5" />}
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export type TabItem = { id: string; label: string; content: ReactNode }

/** C-07 In-page tabs: role=tablist, roving focus, arrow keys follow `dir`, 3px saffron underline, fade edge on mobile. */
export function Tabs({ label, items, value, onChange }: { label: string; items: TabItem[]; value: string; onChange: (id: string) => void }) {
  const base = useId()
  const list = useRef<HTMLDivElement>(null)

  const onKey = (e: KeyboardEvent) => {
    const i = items.findIndex((t) => t.id === value)
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key as 'ArrowRight']
    let next = step === undefined ? -1 : (i + step + items.length) % items.length
    if (e.key === 'Home') next = 0
    if (e.key === 'End') next = items.length - 1
    if (next < 0) return
    e.preventDefault()
    onChange(items[next].id)
    list.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus()
  }

  return (
    <div>
      <div ref={list} role="tablist" aria-label={label} onKeyDown={onKey} className="t-fade-end flex overflow-x-auto border-b border-border-subtle [scrollbar-width:none]">
        {items.map((t) => {
          const on = t.id === value
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-selected={on}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(t.id)}
              className={cx(
                't-layer relative h-12 shrink-0 whitespace-nowrap px-4 text-body-sm font-medium transition-colors duration-fast focus-visible:outline-offset-[-2px]',
                on ? 'text-text-primary' : 'text-text-tertiary',
              )}
            >
              {t.label}
              <span aria-hidden="true" className={cx('absolute bottom-0 start-0 end-0 h-[3px] rounded-t-[3px] bg-saffron transition-opacity duration-base', on ? 'opacity-100' : 'opacity-0')} />
            </button>
          )
        })}
      </div>
      {items.map((t) => (
        <div key={t.id} role="tabpanel" id={`${base}-panel-${t.id}`} aria-labelledby={`${base}-tab-${t.id}`} hidden={t.id !== value} tabIndex={0} className="py-4">
          {t.content}
        </div>
      ))}
    </div>
  )
}
