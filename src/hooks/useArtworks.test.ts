import { act, renderHook } from '@testing-library/react'
import { vi } from 'vitest'
import type { ApiArtwork } from '../api/artworks.ts'
import { useArtworks } from './useArtworks.ts'

function deferred() {
  let resolve!: (data: ApiArtwork[]) => void
  const promise = new Promise<{ ok: true; json: () => Promise<{ data: ApiArtwork[] }> }>((res) => {
    resolve = (data) => res({ ok: true, json: () => Promise.resolve({ data }) })
  })
  return { promise, resolve }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useArtworks', () => {
  it('ignores a response from a superseded attempt', async () => {
    const first = deferred()
    const second = deferred()
    // The mocks ignore the abort signal, like a response that arrived just before cleanup.
    const fetchMock = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    vi.stubGlobal('fetch', fetchMock)

    const { result } = renderHook(() => useArtworks())
    act(() => result.current.reload())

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
