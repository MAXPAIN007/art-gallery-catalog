interface ResultsAnnouncerProps {
  /** Number of artworks shown, or null while loading or after an error. */
  count: number | null
  query: string
}

/**
 * A visually hidden live region for screen readers. It stays in the page, so a change of its text
 * is announced. It is empty while loading and on error: the loading indicator and the error
 * message already announce those states.
 */
export function ResultsAnnouncer({ count, query }: ResultsAnnouncerProps) {
  let message = ''
  if (count === 0) message = query ? `No artworks found for "${query}"` : 'No artworks found'
  else if (count !== null) message = `${count} ${count === 1 ? 'artwork' : 'artworks'} found`
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  )
}
