import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { vi } from 'vitest'
import { SEARCH_MIN_INTERVAL_MS } from './api/artworks.ts'
import App from './App.tsx'
import { makeAllArtworks, okResponse, pagedFetch } from './test/helpers.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const box = () => screen.getByRole('searchbox')
const type = (text: string) => fireEvent.change(box(), { target: { value: text } })
const pager = () => screen.queryByRole('navigation', { name: 'Pagination' })
const goTo = (name: string) => fireEvent.click(within(pager()!).getByRole('button', { name }))
// The pager's page numbers are list items too, so count only the cards in the first list.
const cards = () => within(screen.getAllByRole('list')[0]).getAllByRole('listitem')
const skips = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map((c) => {
    const p = new URL(String(c[0])).searchParams
    return `${p.get('q') ?? ''}@${p.get('skip')}`
  })

const SETS = {
  '': makeAllArtworks(45, 'Cat'),
  Rousseau: makeAllArtworks(28, 'Rousseau'),
  Monet: makeAllArtworks(12, 'Monet'),
}

describe('App pagination', () => {
  it('shows the first page with a range, the total from the API and numbered pages', async () => {
    vi.stubGlobal('fetch', pagedFetch(SETS))
    render(<App />)
    await flush()
    expect(cards()).toHaveLength(20)
    expect(screen.getByText('Cat 1')).toBeInTheDocument()
    expect(screen.getByText('Showing 1–20 of 45 artworks')).toBeInTheDocument()
    expect(within(pager()!).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page')
    expect(within(pager()!).getByRole('button', { name: 'Page 3' })).toBeInTheDocument()
  })

  it('loads only the chosen page and shows the right range on page 2 and on the last page', async () => {
    const fetchMock = pagedFetch(SETS)
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByText('Cat 21')).toBeInTheDocument()
    expect(screen.queryByText('Cat 1')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 21–40 of 45 artworks')).toBeInTheDocument()
    goTo('Next')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(cards()).toHaveLength(5)
    expect(screen.getByText('Showing 41–45 of 45 artworks')).toBeInTheDocument()
    expect(within(pager()!).getByRole('button', { name: 'Next' })).toHaveAttribute('aria-disabled', 'true')
    expect(skips(fetchMock)).toEqual(['@0', '@20', '@40']) // never the whole catalog at once
  })

  it('serves a visited page from the cache without a request', async () => {
    const fetchMock = pagedFetch(SETS)
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    goTo('Page 1')
    await flush()
    expect(screen.getByText('Cat 1')).toBeInTheDocument()
    goTo('Page 2')
    await flush()
    expect(screen.getByText('Cat 21')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the pager on screen and its button focused while the next page loads', async () => {
    vi.stubGlobal('fetch', pagedFetch(SETS))
    render(<App />)
    await flush()
    const next = within(pager()!).getByRole('button', { name: 'Next' })
    next.focus()
    fireEvent.click(next)
    expect(screen.getByRole('status')).toHaveTextContent('Loading artworks')
    expect(pager()).toBeInTheDocument()
    expect(within(pager()!).getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(within(pager()!).getByRole('button', { name: 'Next' })).toBe(next)
  })

  it('shows no pager for 20 results or fewer', async () => {
    vi.stubGlobal('fetch', pagedFetch(SETS))
    render(<App />)
    await flush()
    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(cards()).toHaveLength(12)
    expect(pager()).not.toBeInTheDocument()
    expect(screen.queryByText(/Showing/)).not.toBeInTheDocument()
  })

  it('pages through search results and starts on page 1 for a new query', async () => {
    const fetchMock = pagedFetch(SETS)
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByText('Showing 21–40 of 45 artworks')).toBeInTheDocument()

    type('Rousseau')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByText('Showing 1–20 of 28 artworks')).toBeInTheDocument()
    expect(screen.getByText('Rousseau 1')).toBeInTheDocument()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(cards()).toHaveLength(8)
    expect(screen.getByText('Showing 21–28 of 28 artworks')).toBeInTheDocument()

    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    type('Rousseau')
    await flush(SEARCH_MIN_INTERVAL_MS)
    // Page 2 of Rousseau was cached, but a new search always opens page 1.
    expect(screen.getByText('Showing 1–20 of 28 artworks')).toBeInTheDocument()
    expect(skips(fetchMock)).toEqual(['@0', '@20', 'Rousseau@0', 'Rousseau@20', 'Monet@0'])
  })

  it('returns to page 1 of the catalog when the search is cleared', async () => {
    const fetchMock = pagedFetch(SETS)
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    type('Rousseau')
    await flush(SEARCH_MIN_INTERVAL_MS)
    fireEvent.click(screen.getByRole('button', { name: /clear search/i }))
    await flush()
    expect(screen.getByText('Showing 1–20 of 45 artworks')).toBeInTheDocument()
    expect(screen.getByText('Cat 1')).toBeInTheDocument()
    expect(box()).toHaveValue('')
  })

  it('on a rapid switch sends only the last page and ignores the abandoned ones', async () => {
    const fetchMock = pagedFetch(SETS)
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    goTo('Page 2')
    goTo('Page 3')
    goTo('Page 1') // cached
    await flush()
    expect(screen.getByText('Cat 1')).toBeInTheDocument()
    goTo('Page 2')
    goTo('Page 3')
    await flush(SEARCH_MIN_INTERVAL_MS * 3)
    expect(screen.getByText('Cat 41')).toBeInTheDocument()
    expect(screen.getByText('Showing 41–45 of 45 artworks')).toBeInTheDocument()
    expect(skips(fetchMock)).not.toContain('@20') // page 2 was abandoned before it was sent
    expect(skips(fetchMock)).toEqual(['@0', '@40'])
  })

  it('opens the details of the clicked artwork on page 2', async () => {
    vi.stubGlobal('fetch', pagedFetch(SETS))
    render(<App />)
    await flush()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    fireEvent.click(screen.getByRole('button', { name: 'Cat 23' }))
    expect(screen.getByRole('dialog', { name: 'Cat 23' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Showing 21–40 of 45 artworks')).toBeInTheDocument()
  })

  it('announces the page to screen readers', async () => {
    vi.stubGlobal('fetch', pagedFetch(SETS))
    render(<App />)
    await flush()
    const live = () => document.querySelector<HTMLElement>('[aria-live="polite"]')
    expect(live()).toHaveTextContent('45 artworks found, page 1 of 3')
    goTo('Page 3')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(live()).toHaveTextContent('45 artworks found, page 3 of 3')
  })

  it('keeps the pager after an error, and the retry loads the same page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(SETS[''].slice(0, 20), 45))
      .mockResolvedValueOnce({ ok: false, status: 500, headers: new Headers(), json: () => Promise.resolve({}) })
      .mockResolvedValue(okResponse(SETS[''].slice(20, 40), 45))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByRole('alert')).toHaveTextContent('status 500')
    expect(within(pager()!).getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByText('Cat 21')).toBeInTheDocument()
  })

  describe('when the total shrinks', () => {
    it('goes back to the last page that exists, once, without a request loop', async () => {
      const sets: Record<string, ReturnType<typeof makeAllArtworks>> = { '': makeAllArtworks(45, 'Cat') }
      const fetchMock = pagedFetch(sets)
      vi.stubGlobal('fetch', fetchMock)
      render(<App />)
      await flush()
      sets[''] = makeAllArtworks(25, 'Cat') // the museum removed 20 works meanwhile
      goTo('Page 3')
      await flush(SEARCH_MIN_INTERVAL_MS * 5)
      expect(screen.getByText('Showing 21–25 of 25 artworks')).toBeInTheDocument()
      expect(cards()).toHaveLength(5)
      expect(within(pager()!).getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
      expect(skips(fetchMock)).toEqual(['@0', '@40', '@20']) // one extra request, then it stops
      await flush(SEARCH_MIN_INTERVAL_MS * 5)
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })

    it('falls back to page 1 and drops the pager when results fit on one page, and keeps focus in the page', async () => {
      const sets: Record<string, ReturnType<typeof makeAllArtworks>> = { '': makeAllArtworks(45, 'Cat') }
      const fetchMock = pagedFetch(sets)
      vi.stubGlobal('fetch', fetchMock)
      render(<App />)
      await flush()
      sets[''] = makeAllArtworks(10, 'Cat')
      const button = within(pager()!).getByRole('button', { name: 'Page 3' })
      button.focus()
      fireEvent.click(button)
      await flush(SEARCH_MIN_INTERVAL_MS * 5)
      expect(pager()).not.toBeInTheDocument()
      expect(cards()).toHaveLength(10)
      expect(skips(fetchMock)).toEqual(['@0', '@40', '@0'])
      expect(document.querySelector('main')).toHaveFocus() // the focused button was removed
    })

    it('shows page 1 of an empty result when the total drops to zero', async () => {
      const sets: Record<string, ReturnType<typeof makeAllArtworks>> = { '': makeAllArtworks(45, 'Cat') }
      const fetchMock = pagedFetch(sets)
      vi.stubGlobal('fetch', fetchMock)
      render(<App />)
      await flush()
      sets[''] = []
      goTo('Page 2')
      await flush(SEARCH_MIN_INTERVAL_MS * 5)
      expect(screen.getByText('No artworks found.')).toBeInTheDocument()
      expect(pager()).not.toBeInTheDocument()
      expect(skips(fetchMock)).toEqual(['@0', '@20', '@0']) // back on page 1, and it stops there
    })
  })

  describe('focus and scrolling on a page change', () => {
    it('keeps keyboard focus on the pressed pager button and scrolls the results into view', async () => {
      const scrollIntoView = vi.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      vi.stubGlobal('fetch', pagedFetch(SETS))
      render(<App />)
      await flush()
      const next = within(pager()!).getByRole('button', { name: 'Next' })
      next.focus()
      fireEvent.click(next)
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
      expect(next).toHaveFocus() // while the page loads
      await flush(SEARCH_MIN_INTERVAL_MS)
      expect(screen.getByText('Showing 21–40 of 45 artworks')).toBeInTheDocument()
      expect(next).toHaveFocus() // and after it
      expect(document.querySelector('main')).not.toHaveFocus()
    })

    it('keeps focus on Next at the last page, where it is aria-disabled', async () => {
      Element.prototype.scrollIntoView = vi.fn()
      vi.stubGlobal('fetch', pagedFetch(SETS))
      render(<App />)
      await flush()
      goTo('Page 3')
      await flush(SEARCH_MIN_INTERVAL_MS)
      const next = within(pager()!).getByRole('button', { name: 'Next' })
      next.focus()
      fireEvent.click(next)
      await flush()
      expect(next).toHaveAttribute('aria-disabled', 'true')
      expect(next).toHaveFocus()
      expect(screen.getByText('Showing 41–45 of 45 artworks')).toBeInTheDocument()
    })
  })

  it('tells the user when the pages of a search disagree', async () => {
    const page1 = makeAllArtworks(20, 'Dup')
    const page2 = [...makeAllArtworks(40, 'Dup').slice(20, 39), page1[0]]
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(okResponse(page1, 40))
        .mockResolvedValueOnce(okResponse(page2, 40)),
    )
    render(<App />)
    await flush()
    expect(screen.queryByText(/may repeat or be missing/)).not.toBeInTheDocument()
    goTo('Page 2')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByText(/may repeat or be missing/)).toBeInTheDocument()
    expect(cards()).toHaveLength(20) // shown as received
  })
})
