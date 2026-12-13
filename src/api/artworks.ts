const API_URL = 'https://openaccess-api.clevelandart.org/api/artworks/'

export const ARTWORKS_LIMIT = 20
export const SEARCH_MIN_INTERVAL_MS = 1000
export const REQUEST_TIMEOUT_MS = 10_000
export const SEARCH_CACHE_SIZE = 20
const DEFAULT_BLOCK_SECONDS = 5

export interface Artwork {
  id: number
  title: string
  artist: string
  date: string
  imageUrl: string | null
}

interface ApiCreator {
  description?: string | null
}

export interface ApiArtwork {
  id: number
  title?: string | null
  creation_date?: string | null
  creators?: ApiCreator[] | null
  images?: { web?: { url?: string | null } | null } | null
}

interface ApiResponse {
  data: ApiArtwork[]
}

/** "Claude Monet (French, 1840–1926)" -> "Claude Monet" */
function creatorName(description: string | null | undefined): string {
  return (description ?? '').replace(/\s*\([^)]*\)\s*$/, '').trim()
}

export function formatArtist(creators: ApiCreator[] | null | undefined): string {
  const names = (creators ?? []).map((c) => creatorName(c.description)).filter(Boolean)
  if (names.length === 0) return 'Unknown artist'
  if (names.length <= 2) return names.join(' & ')
  return `${names[0]} et al.`
}

export function mapArtwork(raw: ApiArtwork): Artwork {
  const title = raw.title?.trim() || 'Untitled'
  const artist = formatArtist(raw.creators)
  return {
    id: raw.id,
    title,
    artist,
    date: raw.creation_date?.trim() || 'Date unknown',
    imageUrl: raw.images?.web?.url || null,
  }
}

/** Trims the query and collapses inner whitespace. An empty result means "no search". */
export function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ')
}

export function buildArtworksUrl(query = ''): string {
  const params = new URLSearchParams({
    cc0: '1',
    has_image: '1',
    type: 'Painting',
    limit: String(ARTWORKS_LIMIT),
    fields: 'id,accession_number,title,creators,creation_date,images',
  })
  const q = normalizeQuery(query)
  if (q) params.set('q', q)
  return `${API_URL}?${params}`
}

export class RateLimitError extends Error {
  retryAfterSeconds: number

  constructor(retryAfterSeconds: number) {
    super(`Too many requests. Try again in ${retryAfterSeconds} s.`)
    this.name = 'RateLimitError'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

// Module-level client state. Tests reset it with resetArtworksClient().
// The initial catalog is kept apart from the search cache so it is never evicted.
let catalogCache: Artwork[] | null = null
const searchCache = new Map<string, Artwork[]>()
let lastSearchStartedAt = Number.NEGATIVE_INFINITY
let blockedUntil = 0

export function resetArtworksClient(): void {
  catalogCache = null
  searchCache.clear()
  lastSearchStartedAt = Number.NEGATIVE_INFINITY
  blockedUntil = 0
}

function cacheKey(query: string): string {
  return normalizeQuery(query).toLowerCase()
}

/** Pure read: does not change the LRU order. Safe to call during render. */
export function getCachedArtworks(query: string): Artwork[] | null {
  const key = cacheKey(query)
  if (key === '') return catalogCache
  return searchCache.get(key) ?? null
}

/** Marks a cached search as most recently used. Call it outside render. */
export function touchCachedArtworks(query: string): void {
  const key = cacheKey(query)
  if (key === '') return
  const hit = searchCache.get(key)
  if (!hit) return
  searchCache.delete(key)
  searchCache.set(key, hit)
}

function storeArtworks(query: string, artworks: Artwork[]): void {
  const key = cacheKey(query)
  if (key === '') {
    catalogCache = artworks
    return
  }
  searchCache.delete(key)
  searchCache.set(key, artworks)
  if (searchCache.size > SEARCH_CACHE_SIZE) {
    const oldest = searchCache.keys().next().value
    if (oldest !== undefined) searchCache.delete(oldest)
  }
}

/** Seconds from a Retry-After header (delta-seconds or HTTP-date). A valid value is never shortened. */
function parseRetryAfter(header: string | null | undefined): number {
  let seconds = DEFAULT_BLOCK_SECONDS
  const value = header?.trim()
  if (value) {
    if (/^\d+$/.test(value)) {
      seconds = Number(value)
    } else {
      const date = Date.parse(value)
      if (!Number.isNaN(date)) seconds = Math.ceil((date - Date.now()) / 1000)
    }
  }
  return Math.max(seconds, 1)
}

function throwIfBlocked(): void {
  const remaining = blockedUntil - Date.now()
  if (remaining > 0) throw new RateLimitError(Math.ceil(remaining / 1000))
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Aborted', 'AbortError')
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal))
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortReason(signal as AbortSignal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Claims the search slot if SEARCH_MIN_INTERVAL_MS has passed since the last search started.
 * Otherwise returns the milliseconds still to wait. It never awaits, so a successful claim and
 * the fetch call after it run in one synchronous step: nothing can abort between them.
 * A caller that is already aborted claims nothing.
 */
function tryClaimSearchSlot(signal?: AbortSignal): number {
  if (signal?.aborted) throw abortReason(signal)
  const wait = lastSearchStartedAt + SEARCH_MIN_INTERVAL_MS - Date.now()
  if (wait > 0) return wait
  throwIfBlocked()
  lastSearchStartedAt = Date.now()
  return 0
}

export async function fetchArtworks(signal?: AbortSignal, query = ''): Promise<Artwork[]> {
  const cached = getCachedArtworks(query)
  if (cached) {
    touchCachedArtworks(query)
    return cached
  }

  throwIfBlocked()
  if (normalizeQuery(query)) {
    for (let wait = tryClaimSearchSlot(signal); wait > 0; wait = tryClaimSearchSlot(signal)) {
      await delay(wait, signal)
    }
  }

  // The timeout covers only the request itself, not the wait for a search slot.
  const controller = new AbortController()
  let timedOut = false
  const onCallerAbort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', onCallerAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  try {
    let response: Response
    try {
      response = await fetch(buildArtworksUrl(query), { signal: controller.signal })
    } catch (error) {
      // Let the caller see its own cancellation; everything else is a connectivity problem.
      if (signal?.aborted) throw error
      if (timedOut) throw new Error('Request timed out. Try again.')
      throw new Error('Network error. Check your connection and try again.')
    }
    if (response.status === 429) {
      const seconds = parseRetryAfter(response.headers?.get?.('Retry-After'))
      blockedUntil = Date.now() + seconds * 1000
      throw new RateLimitError(seconds)
    }
    if (!response.ok) {
      throw new Error(`Request failed with status ${response.status}`)
    }
    let body: Partial<ApiResponse>
    try {
      body = (await response.json()) as Partial<ApiResponse>
    } catch (error) {
      if (signal?.aborted) throw error
      if (timedOut) throw new Error('Request timed out. Try again.')
      throw new Error('Unexpected response format')
    }
    if (!Array.isArray(body.data)) {
      throw new Error('Unexpected response format')
    }
    const artworks = body.data.map(mapArtwork)
    if (!signal?.aborted) storeArtworks(query, artworks)
    return artworks
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
  }
}
