import { useRef } from 'react'

interface SearchBarProps {
  value: string
  onChange: (value: string) => void
}

export function SearchBar({ value, onChange }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  // The clear button unmounts once the field is empty. Move focus to the field first,
  // or keyboard focus falls back to <body>.
  const handleClear = () => {
    onChange('')
    inputRef.current?.focus()
  }

  return (
    <div role="search" className="mx-auto mb-12 max-w-xl">
      <label htmlFor="artwork-search" className="sr-only">
        Search artworks by title, artist or keyword
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id="artwork-search"
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Search by title, artist or keyword"
          autoComplete="off"
          className="w-full rounded-sm border border-field-border bg-field py-3 pr-11 pl-4 text-sm text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-search-cancel-button]:hidden"
        />
        {value !== '' && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={handleClear}
            className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center text-muted transition-colors hover:text-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        )}
      </div>
    </div>
  )
}
