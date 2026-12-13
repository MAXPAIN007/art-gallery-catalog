import { useEffect, useState } from 'react'

export const SEARCH_DEBOUNCE_MS = 400

/** Returns `value` after it has stopped changing for `delay` ms. An empty string passes at once. */
export function useDebouncedValue(value: string, delay = SEARCH_DEBOUNCE_MS): string {
  const [debounced, setDebounced] = useState(value)

  // Drop a stale value as soon as the field is emptied, so the next text is debounced afresh.
  if (value === '' && debounced !== '') setDebounced('')

  useEffect(() => {
    if (value === '') return
    const timer = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])

  return value === '' ? '' : debounced
}
