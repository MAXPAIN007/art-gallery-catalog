import { useCallback, useEffect, useState } from 'react'
import {
  fetchArtworksPage,
  getCachedPage,
  normalizeQuery,
  touchCachedArtworks,
  type Artwork,
} from '../api/artworks.ts'

export type ArtworksState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; artworks: Artwork[]; total: number; inconsistent: boolean }

type Settled = { key: string; state: ArtworksState }
type KnownTotal = { query: string; total: number }

/**
 * `query` is the settled (debounced) search text. `inputQuery` is what the field holds now.
 * While they differ, the user is still typing: the request in flight is aborted at once and
 * no new one starts until the text settles.
 *
 * `page` is the 1-based page of that query. `total` is the API's count for the query. It is kept
 * while another page of the same query loads, so the pager stays on screen and keeps focus.
 *
 * A cached result is returned straight from the cache during render. A fetched result is
 * stored with the query and attempt it belongs to. It is dropped as soon as either changes,
 * so a result for anything else reads as loading.
 */
export function useArtworks(query = '', inputQuery = query, page = 1) {
  const settled = normalizeQuery(query)
  const pending = normalizeQuery(inputQuery) !== settled
  const [attempt, setAttempt] = useState(0)
  const [fetched, setFetched] = useState<Settled | null>(null)
  const [known, setKnown] = useState<KnownTotal | null>(null)
  const key = `${settled}\u0000${page}\u0000${attempt}`

  // `fetched` describes only the request for the current key. When the key changes, drop it,
  // so a later return to an old query starts from loading and not from its earlier outcome.
  // React allows this state update during render and re-renders at once, before any paint.
  if (fetched && fetched.key !== key) setFetched(null)

  useEffect(() => {
    if (pending) return
    const hit = getCachedPage(settled, page)
    if (hit) {
      touchCachedArtworks(settled, page) // LRU bookkeeping belongs outside render
      return
    }
    const controller = new AbortController()
    fetchArtworksPage(controller.signal, settled, page)
      .then((result) => {
        if (controller.signal.aborted) return
        setFetched({
          key,
          state: {
            status: 'success',
            artworks: result.artworks,
            total: result.total,
            inconsistent: result.inconsistent === true,
          },
        })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'Unknown error'
        setFetched({ key, state: { status: 'error', message } })
      })
    return () => controller.abort()
  }, [settled, pending, page, key])

  const cached = getCachedPage(settled, page)
  let state: ArtworksState = { status: 'loading' }
  if (cached) {
    state = {
      status: 'success',
      artworks: cached.artworks,
      total: cached.total,
      inconsistent: cached.inconsistent === true,
    }
  } else if (fetched?.key === key) state = fetched.state

  // Remember the count for this query while a result is on screen. Set during render, which React
  // allows, so the count survives the loading state of the next page.
  if (state.status === 'success' && (known?.query !== settled || known.total !== state.total)) {
    setKnown({ query: settled, total: state.total })
  }
  const total = state.status === 'success' ? state.total : known?.query === settled ? known.total : null

  const reload = useCallback(() => setAttempt((n) => n + 1), [])

  return { state, reload, total }
}
