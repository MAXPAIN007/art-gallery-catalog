import { useState } from 'react'
import type { Artwork } from '../api/artworks.ts'

export function ArtworkCard({
  artwork,
  onOpen,
}: {
  artwork: Artwork
  onOpen: (artwork: Artwork, trigger: HTMLElement) => void
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const showImage = artwork.imageUrl !== null && !imageFailed

  return (
    <article className="group animate-fade-in relative has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-accent">
      <div className="flex aspect-[4/5] items-center justify-center overflow-hidden bg-mat p-5 sm:p-6">
        {showImage ? (
          <img
            src={artwork.imageUrl!}
            // Decorative: the title and artist are in the caption right below.
            alt=""
            loading="lazy"
            onError={() => setImageFailed(true)}
            className="max-h-full max-w-full object-contain shadow-[0_1px_4px_rgba(28,25,23,0.25)] dark:shadow-[0_1px_6px_rgba(0,0,0,0.6)] transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <p className="text-center text-xs uppercase tracking-[0.2em] text-muted">
            No image available
          </p>
        )}
      </div>
      <div className="mt-4 border-t border-line pt-3">
        <h2 className="line-clamp-2 font-serif text-xl leading-snug font-semibold transition-colors group-hover:text-accent">
          <button
            type="button"
            onClick={(event) => onOpen(artwork, event.currentTarget)}
            className="cursor-pointer text-left outline-none after:absolute after:inset-0 after:content-['']"
          >
            {artwork.title}
          </button>
        </h2>
        <p className="mt-1 text-sm text-ink">{artwork.artist}</p>
        <p className="mt-1 text-xs uppercase tracking-[0.15em] text-muted">{artwork.date}</p>
      </div>
    </article>
  )
}
