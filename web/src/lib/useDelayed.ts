import { useEffect, useState } from 'react'

/** True only once `active` has stayed true for `ms` (skeletons appear only if loading > 300ms, prompt §5.2). */
export function useDelayed(active: boolean, ms = 300) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!active) return setOn(false)
    const t = setTimeout(() => setOn(true), ms)
    return () => clearTimeout(t)
  }, [active, ms])
  return on
}
