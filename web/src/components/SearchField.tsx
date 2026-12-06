import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { cx } from '../lib/cx'
import { Icon, Spinner } from './Icon'

type SearchFieldProps = {
  /** accessible label (visually hidden; the field's purpose is clear from the icon + placeholder) */
  label?: string
  placeholder?: string
  defaultValue?: string
  /** called with the raw query 250ms after typing stops; match with normalizeArabic() from lib/arabic */
  onSearch?: (query: string) => void
  onSubmit?: (query: string) => void
  /** results loading: spinner at inline-end */
  loading?: boolean
  /** suggestions panel (desktop dropdown) shown while the field or panel has focus */
  suggestions?: ReactNode
  clearLabel?: string
  className?: string
}

/** C-05 Search field: 48px pill, sunken, clear button, 250ms debounce. */
export function SearchField({
  label = 'البحث', placeholder = 'ابحث عن محاضرة أو شيخ أو موضوع', defaultValue = '', onSearch, onSubmit,
  loading, suggestions, clearLabel = 'مسح البحث', className,
}: SearchFieldProps) {
  const [value, setValue] = useState(defaultValue)
  const input = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const first = useRef(true)

  useEffect(() => {
    if (first.current) return void (first.current = false)
    const t = setTimeout(() => onSearch?.(value), 250)
    return () => clearTimeout(t)
  }, [value]) // onSearch identity is deliberately not a trigger

  return (
    <div className={cx('group relative', className)}>
      <form role="search" aria-label={label} onSubmit={(e) => { e.preventDefault(); onSubmit?.(value) }}>
        <label
          className={cx(
            'flex h-12 items-center gap-2 rounded-pill bg-surface-sunken ps-4 pe-1 text-text-tertiary',
            'border border-border-strong focus-within:border-focus focus-within:shadow-[inset_0_0_0_1px_var(--color-focus)]',
            'transition-[border-color,box-shadow] duration-fast',
          )}
        >
          <Icon icon={Search} size={20} />
          <span className="sr-only">{label}</span>
          <input
            ref={input}
            type="search"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            aria-controls={suggestions ? panelId : undefined}
            className="h-full min-w-0 flex-1 bg-transparent text-body-sm text-text-primary placeholder:text-text-tertiary focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
          {loading && <Spinner size={16} className="me-2" />}
          {value && (
            <button
              type="button"
              aria-label={clearLabel}
              onClick={() => { setValue(''); input.current?.focus() }}
              className="t-layer inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-text-secondary"
            >
              <Icon icon={X} size={20} />
            </button>
          )}
        </label>
      </form>
      {suggestions && (
        <div
          id={panelId}
          className="absolute start-0 end-0 top-full z-popover mt-2 hidden rounded-md bg-surface-raised p-4 shadow-2 group-focus-within:block"
        >
          {suggestions}
        </div>
      )}
    </div>
  )
}

/** Grouped suggestions body (spec C-05): recent searches, topic chips, results «محاضرات» · «مشايخ» · «مواضيع». */
export function SuggestionGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-2 first:pt-0 last:pb-0">
      <h3 className="mb-1 text-label text-text-tertiary">{title}</h3>
      {children}
    </section>
  )
}
