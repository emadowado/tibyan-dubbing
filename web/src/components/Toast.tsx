import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

export type ToastOptions = { message: string; actionLabel?: string; onAction?: () => void }
type ToastItem = ToastOptions & { id: number }

const ToastContext = createContext<((t: ToastOptions) => void) | null>(null)

/** C-15 Toast provider: one toast at a time, bottom, above the bottom bar (+ mini player via --toast-offset;
 *  on desktop above the mini player card via --toast-offset-xl).
 *  5s, or 8s with an action; the timer pauses while hovered or focused. Errors needing action use a banner instead. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null)
  const [paused, setPaused] = useState(false)
  const seq = useRef(0)
  const show = useCallback((t: ToastOptions) => { setPaused(false); setToast({ ...t, id: ++seq.current }) }, [])

  useEffect(() => {
    if (!toast || paused) return
    // shortcut: resuming restarts the full duration rather than the remainder; fine for 5–8s toasts
    const t = setTimeout(() => setToast(null), toast.actionLabel ? 8000 : 5000)
    return () => clearTimeout(t)
  }, [toast, paused])

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* live region is always mounted so the first message is announced */}
      <div
        role="status"
        aria-live="polite"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        className="pointer-events-none fixed start-4 end-4 z-toast flex justify-center bottom-[calc(var(--toast-offset,var(--tabbar-h))+12px+env(safe-area-inset-bottom))] xl:bottom-[calc(var(--toast-offset-xl,0px)+24px)]"
      >
        {toast && (
          <div key={toast.id} className="t-toast pointer-events-auto flex min-h-12 w-full max-w-[480px] items-center gap-3 rounded-md bg-text-primary py-1 ps-4 pe-1 text-body-sm text-canvas shadow-3">
            <p className="flex-1 py-2">{toast.message}</p>
            {toast.actionLabel && (
              <button
                type="button"
                onClick={() => { toast.onAction?.(); setToast(null) }}
                className="min-h-touch shrink-0 rounded-sm px-3 font-semibold underline underline-offset-4 focus-visible:outline-canvas"
              >
                {toast.actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>')
  return ctx
}
