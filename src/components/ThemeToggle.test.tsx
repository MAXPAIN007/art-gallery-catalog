import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import indexHtml from '../../index.html?raw'
import App from '../App.tsx'
import { makeArtworks, okResponse } from '../test/helpers.ts'
import { ThemeToggle } from './ThemeToggle.tsx'

const root = document.documentElement

// Runs the real inline script from index.html, as the browser does before first paint.
function runThemeScript() {
  const code = indexHtml.match(/<script>([\s\S]*?)<\/script>/)![1]
  new Function(code)()
}

function stubMatchMedia(dark: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: dark && query.includes('dark') }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('theme init script', () => {
  it('uses the saved theme over the system theme', () => {
    stubMatchMedia(true)
    localStorage.setItem('theme', 'light')
    runThemeScript()
    expect(root).not.toHaveClass('dark')
  })

  it('applies a saved dark theme', () => {
    stubMatchMedia(false)
    localStorage.setItem('theme', 'dark')
    runThemeScript()
    expect(root).toHaveClass('dark')
  })

  it('falls back to prefers-color-scheme when nothing is saved or the value is invalid', () => {
    stubMatchMedia(true)
    runThemeScript()
    expect(root).toHaveClass('dark')
    root.classList.remove('dark')
    localStorage.setItem('theme', 'purple')
    runThemeScript()
    expect(root).toHaveClass('dark')
  })

  it('falls back to prefers-color-scheme when reading localStorage throws', () => {
    stubMatchMedia(true)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    runThemeScript()
    expect(root).toHaveClass('dark')
  })

  it('stays light when there is no saved value and no matchMedia', () => {
    runThemeScript()
    expect(root).not.toHaveClass('dark')
  })
})

describe('ThemeToggle', () => {
  it('has a constant label and reports state through aria-pressed', async () => {
    render(<ThemeToggle />)
    const button = screen.getByRole('button', { name: 'Dark mode' })
    expect(button).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(button)
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true')
    expect(root).toHaveClass('dark')
    expect(localStorage.getItem('theme')).toBe('dark')

    await userEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(root).not.toHaveClass('dark')
    expect(localStorage.getItem('theme')).toBe('light')
  })

  it('starts pressed when the page is already dark', () => {
    root.classList.add('dark')
    render(<ThemeToggle />)
    expect(screen.getByRole('button', { name: 'Dark mode' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('still switches when localStorage throws on write', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    render(<ThemeToggle />)
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }))
    expect(root).toHaveClass('dark')
  })

  it('does not refetch or reset search results when the theme changes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(3)))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    await userEvent.type(screen.getByRole('searchbox'), 'monet')
    const input = screen.getByRole('searchbox')
    const calls = fetchMock.mock.calls.length

    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }))
    await userEvent.click(screen.getByRole('button', { name: 'Dark mode' }))

    expect(fetchMock.mock.calls.length).toBe(calls)
    expect(screen.getByRole('searchbox')).toBe(input)
    expect(input).toHaveValue('monet')
  })
})
