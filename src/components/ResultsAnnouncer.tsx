import { PAGE_SIZE } from '../api/artworks.ts'

interface ResultsAnnouncerProps {
  /** Number of artworks found (the API total), or null while loading or after an error. */
  count: number | null
  query: string
  /** Current page. It is announced with the page count when the results span several pages. */
  page?: number
}

/**
 * A visually hidden live region for screen readers. It stays in the page, so a change of its text
 * is announced. It is empty while loading and on error: the loading indicator and the error
 * message already announce those states.
 */
export function ResultsAnnouncer({ count, query, page = 1 }: ResultsAnnouncerProps) {
  let message = ''
  if (count === 0) message = query ? `No artworks found for "${query}"` : 'No artworks found'
  else if (count !== null) {
    message = `${count.toLocaleString('en-US')} ${count === 1 ? 'artwork' : 'artworks'} found`
    if (count > PAGE_SIZE) message += `, page ${page} of ${Math.ceil(count / PAGE_SIZE)}`
  }
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  )
}
