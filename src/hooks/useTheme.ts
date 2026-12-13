import { useCallback, useState } from 'react'

const STORAGE_KEY = 'theme'

// The inline script in index.html sets the `dark` class before first paint (saved choice,
// else prefers-color-scheme). The class is the single source of truth.
const isDark = () => document.documentElement.classList.contains('dark')

export function useTheme() {
  const [dark, setDark] = useState(isDark)

  const toggle = useCallback(() => {
    const next = !isDark()
    document.documentElement.classList.toggle('dark', next)
    setDark(next)
    try {
      localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light')
    } catch {
      // Storage is unavailable (e.g. blocked): the theme still works for this visit.
    }
  }, [])

  return { dark, toggle }
}
