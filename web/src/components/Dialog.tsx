import { useEffect, useId, useRef, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react'
import { X } from 'lucide-react'
import { cx } from '../lib/cx'
import { Button, IconButton } from './Button'

/** Drives a native <dialog> from `open`: showModal() (top layer, inert background, Esc), animated exit,
 *  focus returned to the trigger. Initial focus goes to [data-autofocus] if present. */
export function useModal(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      trigger.current = document.activeElement as HTMLElement | null
      delete d.dataset.closing
      d.showModal()
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    } else if (!open && d.open) {
      d.dataset.closing = ''
      const ms = parseFloat(getComputedStyle(d).getPropertyValue('--motion-sheet-out')) || 0
      const t = setTimeout(() => {
        d.close()
        delete d.dataset.closing
        trigger.current?.focus()
      }, ms)
      return () => clearTimeout(t)
    }
  }, [open])

  const props = {
    ref,
    // Esc: run our animated close instead of the instant native one
    onCancel: (e: SyntheticEvent) => { e.preventDefault(); onClose() },
    // closed by the browser some other way (e.g. a second Esc it refuses to let us cancel)
    onClose: () => { if (openRef.current) onClose() },
    // click on the ::backdrop lands on the <dialog> element itself
    onClick: (e: MouseEvent) => { if (e.target === e.currentTarget) onClose() },
  }
  return props
}

type SheetProps = {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** sticky footer actions (full-width primary on mobile) */
  footer?: ReactNode
  closeLabel?: string
}

/** C-13 Bottom sheet: full width from the bottom on mobile (radius 28, max 90vh, handle); centred dialog ≤560px from 1024px. */
export function BottomSheet({ open, onClose, title, children, footer, closeLabel = 'إغلاق' }: SheetProps) {
  const modal = useModal(open, onClose)
  const titleId = useId()
  return (
    <dialog
      {...modal}
      aria-labelledby={titleId}
      className={cx(
        // ! so a parent's space-y-* margin can never displace the dialog
        't-modal t-sheet !m-0 !mt-auto flex-col border-0 bg-surface p-0 text-text-primary shadow-3 open:flex',
        'max-h-[90vh] w-full max-w-none rounded-t-xl',
        'xl:!m-auto xl:max-w-[560px] xl:rounded-lg',
      )}
    >
      <div aria-hidden="true" className="mx-auto mt-3 h-1 w-8 shrink-0 rounded-pill bg-border-strong xl:hidden" />
      <header className="flex shrink-0 items-center gap-2 ps-6 pe-2 pt-2 xl:pt-4">
        <h2 id={titleId} className="flex-1 text-h3">{title}</h2>
        <IconButton icon={X} label={closeLabel} onClick={onClose} tooltip={false} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>
      {footer && (
        <footer className="sticky bottom-0 flex shrink-0 flex-col gap-2 border-t border-border-subtle bg-surface px-6 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] xl:flex-row xl:justify-end">
          {footer}
        </footer>
      )}
    </dialog>
  )
}

type ConfirmProps = {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  /** destructive confirms name the object: «حذف المحاضرة "…"؟» */
  title: string
  body?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  loading?: boolean
}

/** C-14 Confirm dialog: 320–480px, radius 20, padding 24; actions at inline-end. Cancel gets initial focus. */
export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel, cancelLabel = 'إلغاء', danger, loading }: ConfirmProps) {
  const modal = useModal(open, onClose)
  const titleId = useId()
  const bodyId = useId()
  return (
    <dialog
      {...modal}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
      className="t-modal !m-auto w-[calc(100%-32px)] min-w-[min(320px,calc(100%-32px))] max-w-[480px] rounded-lg border-0 bg-surface p-6 text-text-primary shadow-3"
    >
      <h2 id={titleId} className="text-h3">{title}</h2>
      {body && <div id={bodyId} className="mt-2 text-body-sm text-text-secondary">{body}</div>}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose} data-autofocus>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </div>
    </dialog>
  )
}
