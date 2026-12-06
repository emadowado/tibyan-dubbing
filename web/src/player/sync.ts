/** Index of the transcript line / chapter playing at `seconds` (last one whose start has passed), −1 if none. */
export function activeIndex(items: { start_ms: number }[], seconds: number) {
  const ms = seconds * 1000
  let lo = 0, hi = items.length - 1, found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (items[mid].start_ms <= ms) { found = mid; lo = mid + 1 } else hi = mid - 1
  }
  return found
}
