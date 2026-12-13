import { useCallback, useEffect, useState } from 'react'
import {
  fetchArtworks,
  getCachedArtworks,
  normalizeQuery,
  touchCachedArtworks,
  type Artwork,
} from '../api/artworks.ts'

export type ArtworksState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; artworks: Artwork[] }

type Settled = { key: string; state: ArtworksState }

/**
 * `query` is the settled (debounced) search text. `inputQuery` is what the field holds now.
 * While they differ, the user is still typing: the request in flight is aborted at once and
 * no new one starts until the text settles.
 *
 * A cached result is returned straight from the cache during render. A fetched result is
 * stored with the query and attempt it belongs to. It is dropped as soon as either changes,
 * so a result for anything else reads as loading.
 */
export function useArtworks(query = '', inputQuery = query) {
  const settled = normalizeQuery(query)
  const pending = normalizeQuery(inputQuery) !== settled
  const [attempt, setAttempt] = useState(0)
  const [fetched, setFetched] = useState<Settled | null>(null)
  const key = `${settled}\u0000${attempt}`

  // `fetched` describes only the request for the current key. When the key changes, drop it,
  // so a later return to an old query starts from loading and not from its earlier outcome.
  // React allows this state update during render and re-renders at once, before any paint.
  if (fetched && fetched.key !== key) setFetched(null)

  useEffect(() => {
    if (pending) return
    if (getCachedArtworks(settled)) {
      touchCachedArtworks(settled) // LRU bookkeeping belongs outside render
      return
    }
    const controller = new AbortController()
    fetchArtworks(controller.signal, settled)
      .then((artworks) => {
        if (controller.signal.aborted) return
        setFetched({ key, state: { status: 'success', artworks } })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'Unknown error'
        setFetched({ key, state: { status: 'error', message } })
      })
    return () => controller.abort()
  }, [settled, pending, key])

  const cached = getCachedArtworks(settled)
  let state: ArtworksState = { status: 'loading' }
  if (cached) state = { status: 'success', artworks: cached }
  else if (fetched?.key === key) state = fetched.state

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  return { state, reload }
}
