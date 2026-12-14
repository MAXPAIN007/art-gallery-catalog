import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import App from './App.tsx'
import { makeArtworks, okResponse } from './test/helpers.ts'

beforeEach(() => {
  vi.stubGlobal('fetch', routedFetch())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function routedFetch() {
  return vi.fn().mockImplementation(async (url: string) => {
    const q = new URL(url).searchParams.get('q')
    const data = makeArtworks(q === null ? 5 : 3, q ?? 'Painting').map((a) => ({
      ...a,
      description: `About ${a.title}`,
      url: `https://clevelandart.org/art/${a.id}`,
    }))
    return okResponse(data)
  })
}

const openButton = (title: string) => screen.getByRole('button', { name: title })
const dialog = () => screen.queryByRole('dialog')

describe('App artwork details', () => {
  it('opens the dialog for the chosen artwork and closes it with Escape', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Painting 3' })
    await user.click(openButton('Painting 3'))
    expect(screen.getByRole('dialog', { name: 'Painting 3' })).toBeInTheDocument()
    expect(screen.getByText('About Painting 3')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(dialog()).not.toBeInTheDocument()
  })

  it('opens with Enter and Space, makes the page inert and returns focus to the card', async () => {
    const user = userEvent.setup()
    const { container } = render(<App />)
    const card = await screen.findByRole('button', { name: 'Painting 2' })
    card.focus()
    await user.keyboard('{Enter}')
    expect(dialog()).toBeInTheDocument()
    expect(container.querySelector('[inert]')).not.toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(dialog()).not.toBeInTheDocument()
    expect(container.querySelector('[inert]')).toBeNull()
    expect(card).toHaveFocus()

    await user.keyboard(' ')
    expect(dialog()).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(card).toHaveFocus()
  })

  it('shows a different artwork on each reopen', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Painting 1' })
    for (const n of [4, 1, 5]) {
      await user.click(openButton(`Painting ${n}`))
      expect(screen.getByRole('dialog', { name: `Painting ${n}` })).toBeInTheDocument()
      await user.keyboard('{Escape}')
    }
  })

  it('opens a card from search results and causes no extra requests, no reset of search or theme', async () => {
    const user = userEvent.setup()
    document.documentElement.classList.add('dark')
    render(<App />)
    await screen.findByRole('button', { name: 'Painting 1' })
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'monet' } })
    const hit = await screen.findByRole('button', { name: 'monet 2' }, { timeout: 4000 })
    const fetchMock = vi.mocked(fetch)
    const calls = fetchMock.mock.calls.length

    await user.click(hit)
    expect(screen.getByRole('dialog', { name: 'monet 2' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await act(async () => {})

    expect(fetchMock.mock.calls.length).toBe(calls)
    expect(screen.getByRole('searchbox')).toHaveValue('monet')
    expect(document.documentElement).toHaveClass('dark')
  })
})
