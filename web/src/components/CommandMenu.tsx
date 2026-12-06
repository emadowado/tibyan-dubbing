import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { Search } from 'lucide-react'
import { normalizeArabic } from '../lib/arabic'
import { cx } from '../lib/cx'
import { useModal } from './Dialog'
import { Icon } from './Icon'

export type Command = { id: string; label: string; hint?: string; onSelect: () => void }
export type CommandGroup = { label: string; items: Command[] }

/** Ctrl+K / ⌘K toggles the menu (admin shell). */
export function useCommandShortcut(toggle: () => void) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); toggle() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])
}

/** C-37 Command menu (admin, "could"): centred 640px dialog, search (Arabic-normalised) + grouped results.
 *  Combobox pattern: focus stays in the input, ↑/↓ move the active option, Enter runs it, Esc closes. */
export function CommandMenu({ open, onClose, groups, placeholder = 'ابحث عن محاضرة أو لغة أو صفحة…' }: {
  open: boolean
  onClose: () => void
  groups: CommandGroup[]
  placeholder?: string
}) {
  const modal = useModal(open, onClose)
  const id = useId()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)

  const filtered = useMemo(() => {
    const n = normalizeArabic(q)
    return groups.map((g) => ({ ...g, items: g.items.filter((c) => !n || normalizeArabic(`${c.label} ${c.hint ?? ''}`).includes(n)) })).filter((g) => g.items.length)
  }, [groups, q])
  const flat = filtered.flatMap((g) => g.items)
  useEffect(() => setActive(0), [q])
  useEffect(() => { if (!open) setQ('') }, [open])

  const run = (c?: Command) => { if (c) { onClose(); c.onSelect() } }
  const onKey = (e: KeyboardEvent) => {
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (d) { e.preventDefault(); setActive((a) => (a + d + flat.length) % Math.max(1, flat.length)) }
    if (e.key === 'Enter') { e.preventDefault(); run(flat[active]) }
  }
  useEffect(() => { document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' }) }, [active, id])

  let i = -1
  return (
    <dialog {...modal} aria-label="لوحة الأوامر" className="t-modal !mx-auto !mt-[12vh] w-[calc(100%-32px)] max-w-[640px] rounded-lg border-0 bg-surface-raised p-0 text-text-primary shadow-3">
      <div className="flex items-center gap-2 border-b border-border-subtle px-4 focus-within:shadow-[inset_0_-2px_0_var(--color-focus)]">
        <Icon icon={Search} className="text-text-tertiary" />
        <input
          data-autofocus
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={flat.length ? `${id}-${active}` : undefined}
          aria-label="بحث في الأوامر"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder={placeholder}
          className="h-14 flex-1 bg-transparent text-body outline-none placeholder:text-text-tertiary"
        />
      </div>
      <div id={`${id}-list`} role="listbox" aria-label="النتائج" className="max-h-[50vh] overflow-y-auto p-2">
        {!flat.length && <p className="p-4 text-center text-body-sm text-text-secondary">لا توجد نتائج</p>}
        {filtered.map((g) => (
          <div key={g.label} role="group" aria-labelledby={`${id}-g-${g.label}`}>
            <p id={`${id}-g-${g.label}`} className="px-3 pt-2 pb-1 text-caption font-semibold text-text-tertiary">{g.label}</p>
            {g.items.map((c) => {
              const n = ++i
              return (
                <div
                  key={c.id}
                  id={`${id}-${n}`}
                  role="option"
                  aria-selected={n === active}
                  onMouseMove={() => setActive(n)}
                  onClick={() => run(c)}
                  className={cx('flex min-h-touch cursor-pointer items-center gap-3 rounded-sm px-3 text-body-sm', n === active && 'bg-surface-tint')}
                >
                  <span className="flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="text-caption text-text-tertiary">{c.hint}</span>}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </dialog>
  )
}
