import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { UNKNOWN_DATE, type Artwork } from '../api/artworks.ts'

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
const CC0_URL = 'https://creativecommons.org/publicdomain/zero/1.0/'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-t border-line pt-4">
      <dt className="text-xs uppercase tracking-[0.15em] text-muted">{label}</dt>
      <dd className="mt-1 text-sm leading-relaxed text-ink">{children}</dd>
    </div>
  )
}

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {text.split(/\n{2,}/).map((paragraph, i) => (
        <p key={i} className={i > 0 ? 'mt-3 whitespace-pre-line' : 'whitespace-pre-line'}>
          {paragraph}
        </p>
      ))}
    </>
  )
}

/**
 * Props for a scrolling container. While the content overflows, the container gets a keyboard
 * stop and a name: a keyboard user can then scroll text that has no link in it, and a screen
 * reader announces what the stop is. Without overflow it stays out of the tab order.
 */
function useScrollRegion<T extends HTMLElement>(label: string) {
  const ref = useRef<T>(null)
  const [scrollable, setScrollable] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    // Fires once on observe, then whenever the box or a child changes size (image load, resize).
    const observer = new ResizeObserver(() => setScrollable(el.scrollHeight > el.clientHeight + 1))
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [])
  return { ref, ...(scrollable ? { tabIndex: 0, role: 'region', 'aria-label': label } : {}) }
}

/** Blocks page scrolling while mounted and puts the previous inline styles back. */
function useScrollLock() {
  useEffect(() => {
    const html = document.documentElement
    const { overflow, paddingRight } = html.style
    const scrollbar = window.innerWidth - html.clientWidth
    html.style.overflow = 'hidden'
    if (scrollbar > 0) html.style.paddingRight = `${scrollbar}px`
    return () => {
      html.style.overflow = overflow
      html.style.paddingRight = paddingRight
    }
  }, [])
}

export function ArtworkModal({ artwork, onClose }: { artwork: Artwork; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const pressedOnBackdrop = useRef(false)
  const [imageFailed, setImageFailed] = useState(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useScrollLock()
  const outerScroll = useScrollRegion<HTMLDivElement>('Artwork image and details')
  const detailsScroll = useScrollRegion<HTMLDivElement>('Artwork details')

  useEffect(() => {
    closeRef.current?.focus()
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  // Keep Tab inside the dialog. The page behind it is also inert.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return
    const items = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE)
    if (!items || items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || !panelRef.current?.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !panelRef.current?.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }

  const showImage = artwork.imageUrl !== null && !imageFailed
  const authors = artwork.creators ?? []
  const hasCc0 = artwork.license === 'CC0'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-3 sm:p-6"
      onMouseDown={(event) => {
        pressedOnBackdrop.current = event.target === event.currentTarget
      }}
      // Close on click, not on mousedown: the browser moves focus on mousedown, which would undo
      // the focus return. A press that started inside the panel (text selection) must not close.
      onClick={(event) => {
        if (pressedOnBackdrop.current && event.target === event.currentTarget) onClose()
        pressedOnBackdrop.current = false
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="artwork-modal-title"
        onKeyDown={handleKeyDown}
        className="animate-fade-in relative flex max-h-[90vh] w-full max-w-5xl overflow-hidden bg-paper text-ink shadow-2xl"
      >
        <button
          ref={closeRef}
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute top-1 right-1 z-10 md:right-4 flex size-11 cursor-pointer items-center justify-center bg-paper/80 text-2xl leading-none text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
        >
          <span aria-hidden="true">×</span>
        </button>

        {/* The scroller is separate from the dialog, so the close button stays in view. */}
        <div
          {...outerScroll}
          className="flex min-h-0 w-full flex-col overflow-x-hidden overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:flex-row"
        >
          <div className="flex min-h-64 shrink-0 items-center justify-center bg-mat p-5 sm:p-8 md:w-1/2">
            {showImage ? (
              <img
                src={artwork.imageUrl!}
                alt={`${artwork.title}, ${artwork.artist}`}
                onError={() => setImageFailed(true)}
                className="max-h-[60vh] max-w-full object-contain shadow-[0_1px_4px_rgba(28,25,23,0.25)] md:max-h-[80vh] dark:shadow-[0_1px_6px_rgba(0,0,0,0.6)]"
              />
            ) : (
              <p className="text-center text-xs uppercase tracking-[0.2em] text-muted">No image available</p>
            )}
          </div>

          <div
            {...detailsScroll}
            className="min-w-0 shrink-0 p-5 break-words focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:p-8 md:w-1/2 md:shrink md:overflow-y-auto"
          >
            <h2 id="artwork-modal-title" className="pr-10 font-serif text-3xl leading-snug font-semibold">
              {artwork.title}
            </h2>
            <p className="mt-1 text-sm text-muted">{artwork.artist}</p>

            <dl className="mt-6 space-y-4">
              {authors.length > 0 && (
                <Field label={authors.length > 1 ? 'Artists' : 'Artist'}>
                  {authors.map((line, i) => (
                    <p key={`${i}-${line}`}>{line}</p>
                  ))}
                </Field>
              )}
              {artwork.date !== UNKNOWN_DATE && <Field label="Date">{artwork.date}</Field>}
              {artwork.description && (
                <Field label="Description">
                  <Paragraphs text={artwork.description} />
                </Field>
              )}
              {artwork.didYouKnow && (
                <Field label="Did you know?">
                  <Paragraphs text={artwork.didYouKnow} />
                </Field>
              )}
              {artwork.technique && <Field label="Technique">{artwork.technique}</Field>}
              {artwork.measurements && <Field label="Dimensions">{artwork.measurements}</Field>}
              {artwork.culture && <Field label="Culture">{artwork.culture}</Field>}
              {artwork.accessionNumber && <Field label="Accession number">{artwork.accessionNumber}</Field>}
              {hasCc0 && (
                <Field label="License">
                  <a
                    href={CC0_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    CC0 — public domain
                  </a>
                </Field>
              )}
            </dl>

            {artwork.museumUrl && (
              <a
                href={artwork.museumUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-8 inline-block bg-accent px-5 py-3 text-xs tracking-[0.15em] text-on-accent uppercase transition-colors hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                View on the Cleveland Museum of Art website
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
