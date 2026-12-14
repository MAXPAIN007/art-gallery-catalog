import { useLayoutEffect, useRef, useState } from 'react'
import { normalizeQuery, PAGE_SIZE, type Artwork } from './api/artworks.ts'
import { ArtworkGrid } from './components/ArtworkGrid.tsx'
import { ArtworkModal } from './components/ArtworkModal.tsx'
import { Pagination } from './components/Pagination.tsx'
import { ErrorMessage } from './components/ErrorMessage.tsx'
import { LoadingIndicator } from './components/LoadingIndicator.tsx'
import { ResultsAnnouncer } from './components/ResultsAnnouncer.tsx'
import { SearchBar } from './components/SearchBar.tsx'
import { ThemeToggle } from './components/ThemeToggle.tsx'
import { useArtworks } from './hooks/useArtworks.ts'
import { useDebouncedValue } from './hooks/useDebouncedValue.ts'

function App() {
  const [inputValue, setInputValue] = useState('')
  const inputQuery = normalizeQuery(inputValue)
  const query = useDebouncedValue(inputQuery)
  // The page belongs to the settled query. A new query starts on page 1: the stored page is
  // reset during render, so the old page number is never used with the new query.
  const [paging, setPaging] = useState({ query, page: 1 })
  if (paging.query !== query) setPaging({ query, page: 1 })
  const page = paging.query === query ? paging.page : 1
  const { state, reload, total } = useArtworks(query, inputQuery, page)
  const mainRef = useRef<HTMLElement>(null)

  // The museum's total can shrink while the user browses. A response whose page lies past the
  // last page goes back to the last page that exists (page 1 for no results). The page only
  // ever moves down, so this cannot loop.
  if (state.status === 'success') {
    const lastPage = Math.max(1, Math.ceil(state.total / PAGE_SIZE))
    if (page > lastPage) setPaging({ query, page: lastPage })
  }
  const showPager = total !== null && total > PAGE_SIZE
  const pagerWasUsed = useRef(false)
  const [selected, setSelected] = useState<Artwork | null>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const restoreFocus = useRef(false)

  const handleOpen = (artwork: Artwork, trigger: HTMLElement) => {
    triggerRef.current = trigger
    setSelected(artwork)
  }

  const handleClose = () => {
    restoreFocus.current = true
    setSelected(null)
  }

  // Runs after the page behind the dialog is no longer inert, so focus can move back.
  // If the card is gone (new search results), fall back to <main>.
  useLayoutEffect(() => {
    if (selected !== null || !restoreFocus.current) return
    restoreFocus.current = false
    const trigger = triggerRef.current
    triggerRef.current = null
    if (trigger?.isConnected) trigger.focus()
    else mainRef.current?.focus()
  }, [selected])

  // Focus stays on the pager button that was pressed: it remains mounted while the page loads
  // (the pager keeps the known total), and Previous and Next stay focusable at the ends. Only the
  // view moves, to the start of the results. Focusing <main> here would pull a keyboard user out
  // of the pager after every press.
  const handlePageChange = (next: number) => {
    pagerWasUsed.current = true
    setPaging({ query, page: next })
    mainRef.current?.scrollIntoView?.({ block: 'start' })
  }

  // If the pager itself goes away after a page change (the results shrank to one page), the
  // focused button is removed and focus would fall to <body>. Move it to <main> instead.
  useLayoutEffect(() => {
    if (!pagerWasUsed.current || showPager) return
    pagerWasUsed.current = false
    if (document.activeElement === document.body) mainRef.current?.focus({ preventScroll: true })
  }, [showPager])

  // The retry button unmounts when loading starts, so move focus to the persistent
  // <main> first. Otherwise keyboard focus falls back to <body>.
  const handleRetry = () => {
    mainRef.current?.focus()
    reload()
  }

  return (
    <>
      <div inert={selected !== null} className="mx-auto flex min-h-screen max-w-7xl flex-col px-5 sm:px-8 lg:px-12">
        <header className="relative border-b border-line pb-12 pt-14 text-center sm:py-16">
          <ThemeToggle />
          <h1 className="font-serif text-5xl font-semibold tracking-tight sm:text-6xl">Art Gallery</h1>
          <p className="mt-3 text-xs uppercase tracking-[0.25em] text-muted">
            Public-domain paintings from the Cleveland Museum of Art
          </p>
        </header>

        <main ref={mainRef} tabIndex={-1} className="flex-1 py-12 outline-none sm:py-16">
          <SearchBar value={inputValue} onChange={setInputValue} />
          <ResultsAnnouncer count={state.status === 'success' ? state.total : null} query={query} page={page} />
          {state.status === 'loading' && <LoadingIndicator />}
          {state.status === 'error' && <ErrorMessage message={state.message} onRetry={handleRetry} />}
          {state.status === 'success' && <ArtworkGrid artworks={state.artworks} query={query} onOpen={handleOpen} />}
          {showPager && total !== null && (
            <Pagination
              page={page}
              total={total}
              onChange={handlePageChange}
              inconsistent={state.status === 'success' && state.inconsistent}
            />
          )}
        </main>

        <footer className="border-t border-line py-8 text-center text-xs leading-relaxed text-muted">
          <p>
            Images and data courtesy of the Cleveland Museum of Art, released under{' '}
            <a
              href="https://creativecommons.org/publicdomain/zero/1.0/"
              className="underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              CC0
            </a>
            . Source:{' '}
            <a
              href="https://openaccess-api.clevelandart.org/"
              className="underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
            >
              Open Access API
            </a>
            .
          </p>
        </footer>
      </div>
      {selected && <ArtworkModal artwork={selected} onClose={handleClose} />}
    </>
  )
}

export default App
