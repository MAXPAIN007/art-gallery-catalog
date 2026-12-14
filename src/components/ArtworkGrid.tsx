import type { Artwork } from '../api/artworks.ts'
import { ArtworkCard } from './ArtworkCard.tsx'

interface ArtworkGridProps {
  artworks: Artwork[]
  query?: string
  onOpen: (artwork: Artwork, trigger: HTMLElement) => void
}

export function ArtworkGrid({ artworks, query = '', onOpen }: ArtworkGridProps) {
  if (artworks.length === 0) {
    return <p className="py-24 text-center text-sm text-muted">{query ? `No artworks found for "${query}".` : 'No artworks found.'}</p>
  }
  return (
    <ul className="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {artworks.map((artwork) => (
        <li key={artwork.id}>
          <ArtworkCard artwork={artwork} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  )
}
