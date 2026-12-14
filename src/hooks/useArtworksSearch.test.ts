import { act, renderHook } from '@testing-library/react'
import { vi } from 'vitest'
import { hangingFetch, makeArtworks, okResponse, queryOf, statusResponse } from '../test/helpers.ts'
import { fetchArtworks, getCachedArtworks, SEARCH_CACHE_SIZE, SEARCH_MIN_INTERVAL_MS } from '../api/artworks.ts'
import { useArtworks } from './useArtworks.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const flush = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('useArtworks with a query', () => {
  it('fetches the settled query and shows it from the cache next time', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(3)))
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(({ q }) => useArtworks(q, q), { initialProps: { q: 'Monet' } })
    expect(result.current.state).toEqual({ status: 'loading' })
    await flush()
    expect(result.current.state).toMatchObject({ status: 'success' })
    expect(queryOf(fetchMock.mock.calls[0])).toBe('Monet')

    rerender({ q: '' })
    await flush(1000)
    rerender({ q: 'Monet' })
    expect(result.current.state).toMatchObject({ status: 'success' }) // no loading flash
    await flush(1000)
    expect(fetchMock.mock.calls.filter((c) => queryOf(c) === 'Monet')).toHaveLength(1)
  })

  it('aborts the request in flight as soon as the input differs, before the debounce ends', async () => {
    const signals: AbortSignal[] = []
    const hang = hangingFetch()
    vi.stubGlobal('fetch', vi.fn().mockImplementation((url: unknown, init: { signal: AbortSignal }) => {
      signals.push(init.signal)
      return hang(url, init)
    }))
    const { rerender } = renderHook(({ q, input }) => useArtworks(q, input), {
      initialProps: { q: '', input: '' },
    })
    await flush()
    expect(signals).toHaveLength(1)
    expect(signals[0].aborted).toBe(false)

    rerender({ q: '', input: 'm' }) // the user typed; debounce has not fired
    expect(signals[0].aborted).toBe(true)
  })

  it('does not start a request while the input is still unsettled', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)
    const { rerender } = renderHook(({ q, input }) => useArtworks(q, input), {
      initialProps: { q: 'a', input: 'ab' },
    })
    await flush(5000)
    expect(fetchMock).not.toHaveBeenCalled()
    rerender({ q: 'ab', input: 'ab' })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(queryOf(fetchMock.mock.calls[0])).toBe('ab')
  })

  it('refetches when the input returns to the query after an abort', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(hangingFetch())
      .mockResolvedValueOnce(okResponse(makeArtworks(2)))
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(({ q, input }) => useArtworks(q, input), {
      initialProps: { q: '', input: '' },
    })
    await flush()
    rerender({ q: '', input: 'x' })
    rerender({ q: '', input: '' })
    await flush(SEARCH_MIN_INTERVAL_MS) // the aborted request was sent, so the retry waits one interval
    expect(result.current.state).toMatchObject({ status: 'success', artworks: [{}, {}] })
  })

  it('shows the latest query when an older response arrives late', async () => {
    let resolveOld!: (r: unknown) => void
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(new Promise((res) => (resolveOld = res)))
      .mockResolvedValueOnce(okResponse(makeArtworks(1, 'New')))
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(({ q }) => useArtworks(q, q), { initialProps: { q: 'old' } })
    await flush()
    rerender({ q: 'new' })
    await flush(1000)
    await flush()
    expect(result.current.state).toMatchObject({ artworks: [{ title: 'New 1' }] })
    resolveOld(okResponse(makeArtworks(1, 'Old')))
    await flush()
    expect(result.current.state).toMatchObject({ artworks: [{ title: 'New 1' }] })
  })

  it('reading the cache during render does not reorder it; the effect does', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(makeArtworks(1))))
    for (let i = 0; i < SEARCH_CACHE_SIZE; i++) {
      const p = fetchArtworks(undefined, `q${i}`)
      await vi.advanceTimersByTimeAsync(SEARCH_MIN_INTERVAL_MS)
      await p
    }
    const { result } = renderHook(() => useArtworks('q0', 'q0'))
    expect(result.current.state).toMatchObject({ status: 'success' })
    await flush()

    const p = fetchArtworks(undefined, 'extra')
    await vi.advanceTimersByTimeAsync(SEARCH_MIN_INTERVAL_MS)
    await p
    expect(getCachedArtworks('q0')).not.toBeNull() // refreshed by the hook's effect
    expect(getCachedArtworks('q1')).toBeNull() // the real oldest entry was evicted
  })

  it('shows loading, not an old error, when the user returns to a query that failed earlier', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init: { signal?: AbortSignal }) => {
      if (queryOf([url]) === 'degas') return Promise.resolve(okResponse(makeArtworks(2, 'Degas')))
      // The first "monet" request fails; the second one is still in flight.
      return fetchMock.mock.calls.filter((c) => queryOf(c) === 'monet').length === 1
        ? Promise.resolve(statusResponse(500))
        : hangingFetch()(url, init)
    })
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(({ q }) => useArtworks(q, q), { initialProps: { q: 'degas' } })
    await flush()
    expect(result.current.state).toMatchObject({ status: 'success' })

    rerender({ q: 'monet' })
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(result.current.state).toMatchObject({ status: 'error' })

    rerender({ q: 'degas' }) // served from the cache: no fetch runs
    expect(result.current.state).toMatchObject({ status: 'success' })

    rerender({ q: 'monet' }) // a new request starts for it
    expect(result.current.state).toEqual({ status: 'loading' })
    await flush(SEARCH_MIN_INTERVAL_MS)
    expect(result.current.state).toEqual({ status: 'loading' })
    expect(fetchMock.mock.calls.filter((c) => queryOf(c) === 'monet')).toHaveLength(2)
  })
})
