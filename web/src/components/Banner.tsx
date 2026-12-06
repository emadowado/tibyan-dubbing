import { useEffect } from 'react'
import { FlaskConical, Hourglass, ServerCrash, Wifi, WifiOff } from 'lucide-react'
import { cx } from '../lib/cx'
import { arabicMinutes } from '../lib/format'
import { Icon, type IconComponent } from './Icon'

export type BannerKind = 'offline' | 'online' | 'rate-limited' | 'service-down' | 'demo'

const KIND: Record<BannerKind, { icon: IconComponent; tone: string; text: (mins: number) => string }> = {
  offline: { icon: WifiOff, tone: 'bg-warning-tint text-warning', text: () => 'أنت غير متصل. المحتوى المحفوظ على جهازك متاح.' },
  online: { icon: Wifi, tone: 'bg-success-tint text-success', text: () => 'عاد الاتصال.' },
  'rate-limited': {
    icon: Hourglass, tone: 'bg-warning-tint text-warning',
    text: (m) => `وصلت للحد المسموح من الأسئلة. يمكنك المحاولة بعد ${arabicMinutes(m)}.`,
  },
  'service-down': { icon: ServerCrash, tone: 'bg-error-tint text-error', text: () => 'خدمة معاجم غير متاحة حالياً. حاول لاحقاً.' },
  demo: { icon: FlaskConical, tone: 'bg-example-tint text-example border-y border-dashed border-example', text: () => 'وضع تجريبي: البيانات المعروضة أمثلة.' },
}

type BannerProps = {
  kind: BannerKind
  /** rate-limited: seconds from the server's Retry-After header (never invented) */
  retryAfterSeconds?: number
  /** override the default Arabic copy */
  message?: string
  /** e.g. «إعادة المحاولة» on offline */
  action?: { label: string; onClick: () => void }
  /** "online" auto-hides after 3s by calling this */
  onDismiss?: () => void
}

/** C-16 System banner: full-width strip under the top bar, min 44px; colour + icon + text. */
export function Banner({ kind, retryAfterSeconds = 0, message, action, onDismiss }: BannerProps) {
  const k = KIND[kind]
  useEffect(() => {
    if (kind !== 'online' || !onDismiss) return
    const t = setTimeout(onDismiss, 3000)
    return () => clearTimeout(t)
  }, [kind, onDismiss])

  return (
    <div role="status" className={cx('flex min-h-11 w-full items-center gap-3 px-4 py-2 text-body-sm', k.tone)}>
      <Icon icon={k.icon} size={20} />
      <p className="flex-1">{message ?? k.text(Math.ceil(retryAfterSeconds / 60))}</p>
      {action && (
        <button type="button" onClick={action.onClick} className="t-layer min-h-touch shrink-0 rounded-sm px-3 font-semibold underline underline-offset-4">
          {action.label}
        </button>
      )}
    </div>
  )
}
