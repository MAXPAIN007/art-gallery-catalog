import { useCallback, useEffect, useState } from 'react'
import { fetchArtworks, type Artwork } from '../api/artworks.ts'

export type ArtworksState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; artworks: Artwork[] }

export function useArtworks() {
  const [state, setState] = useState<ArtworksState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchArtworks(controller.signal)
      .then((artworks) => {
        if (controller.signal.aborted) return
        setState({ status: 'success', artworks })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : 'Unknown error'
        setState({ status: 'error', message })
      })
    return () => controller.abort()
  }, [attempt])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }, [])

  return { state, reload }
}
