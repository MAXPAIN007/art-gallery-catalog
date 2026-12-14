import { act, fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { SEARCH_MIN_INTERVAL_MS } from './api/artworks.ts'
import App from './App.tsx'
import { hangingFetch, makeArtworks, okResponse, queryOf, statusResponse } from './test/helpers.ts'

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

/** Answers the catalog with 20 paintings and any search with 3 results (or none for `nothing`). */
function routedFetch() {
  return vi.fn().mockImplementation(async (url: string) => {
    const q = new URL(url).searchParams.get('q')
    if (q === null) return okResponse(makeArtworks(20))
    if (q === 'zzzzqqqxx') return okResponse([])
    return okResponse(makeArtworks(3, q))
  })
}

describe('App search', () => {
  it('shows the search field above the catalog', async () => {
    vi.stubGlobal('fetch', routedFetch())
    render(<App />)
    await flush()
    const list = screen.getByRole('list')
    expect(box().compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
  })

  it('searches after the debounce, shows a loading indicator, then the results', async () => {
    const fetchMock = routedFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()

    type('Monet')
    await flush(399)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)))
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1) // the debounce has ended, but the interval has not
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(queryOf(fetchMock.mock.calls[1])).toBe('Monet')
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText('Monet 1')).toBeInTheDocument()
  })

  it('shows the loading indicator while a search is in flight', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockImplementation(hangingFetch())
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('Monet')
    await flush(400)
    expect(screen.getByRole('status')).toHaveTextContent('Loading artworks')
    expect(box()).toBeEnabled()
  })

  it('shows a message when nothing is found', async () => {
    vi.stubGlobal('fetch', routedFetch())
    render(<App />)
    await flush()
    type('zzzzqqqxx')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByText('No artworks found for "zzzzqqqxx".')).toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('restores the 20-card catalog at once after clearing, without a new request', async () => {
    const fetchMock = routedFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    const calls = fetchMock.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: /clear search/i }))
    // Right after the click, before any timer or promise runs: no spinner, 20 cards, no request.
    expect(box()).toHaveValue('')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    await flush(5000)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    expect(fetchMock).toHaveBeenCalledTimes(calls)
  })

  it('cancels the search in flight when the field is cleared', async () => {
    const signals: AbortSignal[] = []
    const hang = hangingFetch()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockImplementation((url: unknown, init: { signal: AbortSignal }) => {
        signals.push(init.signal)
        return hang(url, init)
      })
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(signals[0].aborted).toBe(false)
    type('')
    expect(signals[0].aborted).toBe(true)
    await flush()
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
  })

  it('aborts the request in flight on typing, before the debounce ends', async () => {
    const signals: AbortSignal[] = []
    const hang = hangingFetch()
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: unknown, init: { signal: AbortSignal }) => {
      signals.push(init.signal)
      return hang(url, init)
    }))
    render(<App />)
    await flush()
    expect(signals[0].aborted).toBe(false)
    type('m')
    expect(signals[0].aborted).toBe(true)
    expect(signals).toHaveLength(1)
  })

  it('sends only the latest text when it changes before the debounce ends', async () => {
    const fetchMock = routedFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('mo')
    await flush(200)
    type('mon')
    await flush(399)
    type('mone')
    await flush(399)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(1) // the debounce has ended; the interval ends 1 ms later
    await flush(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(queryOf(fetchMock.mock.calls[1])).toBe('mone')
  })

  it('shows the newer results when an older response arrives afterwards', async () => {
    let resolveOld!: (r: unknown) => void
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockReturnValueOnce(new Promise((res) => (resolveOld = res)))
      .mockResolvedValueOnce(okResponse(makeArtworks(2, 'Newer')))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('first')
    await flush(SEARCH_MIN_INTERVAL_MS)
    type('second')
    await flush(1400)
    expect(screen.getByText('Newer 1')).toBeInTheDocument()
    resolveOld(okResponse(makeArtworks(5, 'Older')))
    await flush()
    expect(screen.getByText('Newer 1')).toBeInTheDocument()
    expect(screen.queryByText('Older 1')).not.toBeInTheDocument()
  })

  it('shows an API error with a retry button and keeps the field usable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockResolvedValueOnce(statusResponse(500))
      .mockResolvedValue(okResponse(makeArtworks(3, 'Retry')))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByRole('alert')).toHaveTextContent('Request failed with status 500')
    expect(box()).toBeEnabled()

    await flush(1000)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush(1000)
    expect(screen.getByText('Retry 1')).toBeInTheDocument()
  })

  it('on HTTP 429 refuses new requests until Retry-After, but still lets the user type and clear', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockResolvedValueOnce(statusResponse(429, { 'Retry-After': '10' }))
      .mockResolvedValue(okResponse(makeArtworks(3, 'After')))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByRole('alert')).toHaveTextContent('Too many requests. Try again in 10 s.')

    await flush(1400)
    type('Degas')
    await flush(400)
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in 9 s.')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    type('')
    await flush()
    expect(screen.getAllByRole('listitem')).toHaveLength(20) // cached catalog

    type('Degas')
    await flush(10_000)
    expect(screen.getByText('After 1')).toBeInTheDocument()
  })

  it('on HTTP 429, "Try again" sends no request before Retry-After ends, then retries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockResolvedValueOnce(statusResponse(429, { 'Retry-After': '30' }))
      .mockResolvedValue(okResponse(makeArtworks(3, 'Later')))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('Monet')
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in 30 s.')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    await flush(5000)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush()
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in 25 s.')
    expect(fetchMock).toHaveBeenCalledTimes(2) // still no new network request

    await flush(24_000)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush()
    expect(screen.getByRole('alert')).toHaveTextContent('Try again in 1 s.')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    await flush(1000)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(screen.getByText('Later 1')).toBeInTheDocument()
  })

  it('times out after 10 seconds without blocking a new search', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(20)))
      .mockImplementationOnce(hangingFetch())
      .mockResolvedValue(okResponse(makeArtworks(3, 'Next')))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    await flush()
    type('slow')
    await flush(SEARCH_MIN_INTERVAL_MS)
    await flush(10_000)
    expect(screen.getByRole('alert')).toHaveTextContent('Request timed out')
    type('fast')
    await flush(400)
    expect(screen.getByText('Next 1')).toBeInTheDocument()
  })

  describe('result announcements for screen readers', () => {
    const live = () => document.querySelector<HTMLElement>('[aria-live="polite"]')

    it('announces the number of results, and stays silent while loading', async () => {
      let resolveSearch!: (r: unknown) => void
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(okResponse(makeArtworks(20)))
        .mockReturnValueOnce(new Promise((res) => (resolveSearch = res)))
      vi.stubGlobal('fetch', fetchMock)
      render(<App />)
      expect(live()).toBeEmptyDOMElement()
      expect(screen.getAllByRole('status')).toHaveLength(1) // only the loading indicator
      await flush()
      expect(live()).toHaveTextContent('20 artworks found')

      type('Monet')
      await flush(SEARCH_MIN_INTERVAL_MS)
      expect(live()).toBeEmptyDOMElement() // loading is announced by the loading indicator alone
      expect(screen.getAllByRole('status')).toHaveLength(1)
      resolveSearch(okResponse(makeArtworks(3)))
      await flush()
      expect(live()).toHaveTextContent('3 artworks found')
    })

    it('uses the singular for one result', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(makeArtworks(1))))
      render(<App />)
      await flush()
      expect(live()).toHaveTextContent('1 artwork found')
    })

    it('announces when nothing is found', async () => {
      vi.stubGlobal('fetch', routedFetch())
      render(<App />)
      await flush()
      type('zzzzqqqxx')
      await flush(SEARCH_MIN_INTERVAL_MS)
      expect(live()).toHaveTextContent('No artworks found for "zzzzqqqxx"')
    })

    it('does not announce an error twice', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(500)))
      render(<App />)
      await flush()
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(live()).toBeEmptyDOMElement()
    })
  })
})
