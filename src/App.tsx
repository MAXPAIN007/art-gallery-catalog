import { useRef, useState } from 'react'
import { normalizeQuery } from './api/artworks.ts'
import { ArtworkGrid } from './components/ArtworkGrid.tsx'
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
  const { state, reload } = useArtworks(query, inputQuery)
  const mainRef = useRef<HTMLElement>(null)

  // The retry button unmounts when loading starts, so move focus to the persistent
  // <main> first. Otherwise keyboard focus falls back to <body>.
  const handleRetry = () => {
    mainRef.current?.focus()
    reload()
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-5 sm:px-8 lg:px-12">
      <header className="relative border-b border-line pb-12 pt-14 text-center sm:py-16">
        <ThemeToggle />
        <h1 className="font-serif text-5xl font-semibold tracking-tight sm:text-6xl">Art Gallery</h1>
        <p className="mt-3 text-xs uppercase tracking-[0.25em] text-muted">
          Public-domain paintings from the Cleveland Museum of Art
        </p>
      </header>

      <main ref={mainRef} tabIndex={-1} className="flex-1 py-12 outline-none sm:py-16">
        <SearchBar value={inputValue} onChange={setInputValue} />
        <ResultsAnnouncer count={state.status === 'success' ? state.artworks.length : null} query={query} />
        {state.status === 'loading' && <LoadingIndicator />}
        {state.status === 'error' && <ErrorMessage message={state.message} onRetry={handleRetry} />}
        {state.status === 'success' && <ArtworkGrid artworks={state.artworks} query={query} />}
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
  )
}

export default App
