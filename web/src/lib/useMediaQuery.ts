import { useEffect, useState } from 'react'

/** Live matchMedia(), e.g. useMediaQuery('(min-width: 1024px)') for layouts that change structure, not just style. */
export function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

export const DESKTOP = '(min-width: 1024px)'
