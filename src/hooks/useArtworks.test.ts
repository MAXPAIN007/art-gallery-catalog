import { act, renderHook } from '@testing-library/react'
import { vi } from 'vitest'
import { SEARCH_MIN_INTERVAL_MS, type ApiArtwork } from '../api/artworks.ts'
import { useArtworks } from './useArtworks.ts'

function deferred() {
  let resolve!: (data: ApiArtwork[]) => void
  const promise = new Promise<{ ok: true; json: () => Promise<{ data: ApiArtwork[] }> }>((res) => {
    resolve = (data) => res({ ok: true, json: () => Promise.resolve({ data }) })
  })
  return { promise, resolve }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useArtworks', () => {
  it('ignores a response from a superseded attempt', async () => {
    vi.useFakeTimers()
    const first = deferred()
    const second = deferred()
    // The mocks ignore the abort signal, like a response that arrived just before cleanup.
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useArtworks())
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
    act(() => result.current.reload())
    // The first request was sent, so the second one starts one interval later.
    await act(async () => void (await vi.advanceTimersByTimeAsync(SEARCH_MIN_INTERVAL_MS)))

    await act(async () => {
      first.resolve([{ id: 1, title: 'Stale' }])
    })
    expect(result.current.state).toEqual({ status: 'loading' })

    await act(async () => {
      second.resolve([{ id: 2, title: 'Fresh' }])
    })
    expect(result.current.state).toMatchObject({ status: 'success', artworks: [{ id: 2, title: 'Fresh' }] })
  })
})
