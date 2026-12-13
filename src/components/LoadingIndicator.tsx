export function LoadingIndicator() {
  return (
    <div role="status" className="flex flex-col items-center gap-4 py-24 text-muted">
      <span
        aria-hidden="true"
        className="size-9 animate-spin rounded-full border-2 border-line border-t-accent"
      />
      <p className="text-sm tracking-wide">Loading artworks…</p>
    </div>
  )
}
