import { PAGE_SIZE } from '../api/artworks.ts'
import { pageItems } from './pageItems.ts'

interface PaginationProps {
  page: number
  total: number
  onChange: (page: number) => void
  /** The loaded pages repeat artworks or disagree on the total (see ArtworksPage.inconsistent). */
  inconsistent?: boolean
}

const formatCount = (n: number) => n.toLocaleString('en-US')

const buttonBase =
  'inline-flex h-11 min-w-11 cursor-pointer items-center justify-center border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export function Pagination({ page, total, onChange, inconsistent = false }: PaginationProps) {
  if (total <= PAGE_SIZE) return null

  const pages = Math.ceil(total / PAGE_SIZE)
  const current = Math.min(Math.max(page, 1), pages)
  const first = (current - 1) * PAGE_SIZE + 1
  const last = Math.min(current * PAGE_SIZE, total)
  const atStart = current === 1
  const atEnd = current === pages

  // aria-disabled, not disabled: a disabled button drops keyboard focus, and Next/Previous
  // become disabled right after the user presses them on the first or last page.
  const step = (target: number, blocked: boolean) => () => {
    if (!blocked) onChange(target)
  }
  const stepClass = (blocked: boolean) =>
    `${buttonBase} border-line ${blocked ? 'cursor-not-allowed text-muted opacity-50' : 'text-ink hover:border-accent hover:text-accent'}`

  return (
    <nav aria-label="Pagination" className="mt-16 flex flex-col items-center gap-5 border-t border-line pt-8">
      {inconsistent && (
        <p role="status" className="max-w-xl text-center text-sm text-accent">
          The museum&rsquo;s results changed while you were browsing. Some artworks may repeat or be missing.
          Reload the page to refresh the list.
        </p>
      )}
      <p className="text-center text-xs uppercase tracking-[0.15em] text-muted">
        Showing {formatCount(first)}–{formatCount(last)} of {formatCount(total)} artworks
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          aria-disabled={atStart}
          onClick={step(current - 1, atStart)}
          className={`${stepClass(atStart)} order-2 sm:order-1`}
        >
          Previous
        </button>
        <ul className="order-1 flex w-full flex-wrap items-center justify-center gap-1 sm:order-2 sm:w-auto">
          {pageItems(current, pages).map((item) =>
            typeof item === 'number' ? (
              <li key={item}>
                <button
                  type="button"
                  aria-label={`Page ${item}`}
                  aria-current={item === current ? 'page' : undefined}
                  onClick={() => item !== current && onChange(item)}
                  className={`${buttonBase} ${
                    item === current
                      ? 'border-accent bg-accent text-on-accent'
                      : 'border-line text-ink hover:border-accent hover:text-accent'
                  }`}
                >
                  {item}
                </button>
              </li>
            ) : (
              <li key={item} aria-hidden="true" className="px-1 text-muted">
                …
              </li>
            ),
          )}
        </ul>
        <button
          type="button"
          aria-disabled={atEnd}
          onClick={step(current + 1, atEnd)}
          className={`${stepClass(atEnd)} order-3`}
        >
          Next
        </button>
      </div>
    </nav>
  )
}
