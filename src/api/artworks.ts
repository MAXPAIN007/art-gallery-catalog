const API_URL = 'https://openaccess-api.clevelandart.org/api/artworks/'

export const ARTWORKS_LIMIT = 20
export const PAGE_SIZE = ARTWORKS_LIMIT
export const SEARCH_MIN_INTERVAL_MS = 1000
export const REQUEST_TIMEOUT_MS = 10_000
export const SEARCH_CACHE_SIZE = 20
/** Shown for an artwork without a creation date. The details dialog hides its Date row for it. */
export const UNKNOWN_DATE = 'Date unknown'
const DEFAULT_BLOCK_SECONDS = 5

export interface Artwork {
  id: number
  title: string
  artist: string
  date: string
  imageUrl: string | null
  // Detail fields for the modal. Each is set only when the API gave a non-empty value.
  accessionNumber?: string
  creators?: string[]
  description?: string
  didYouKnow?: string
  technique?: string
  measurements?: string
  culture?: string
  license?: string
  museumUrl?: string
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
  accession_number?: string | null
  description?: string | null
  did_you_know?: string | null
  technique?: string | null
  measurements?: string | null
  culture?: string[] | null
  share_license_status?: string | null
  url?: string | null
}

interface ApiResponse {
  info?: { total?: number | null } | null
  data: ApiArtwork[]
}

export interface ArtworksPage {
  artworks: Artwork[]
  /** Number of artworks that match the filters, from the API's info.total. */
  total: number
  /**
   * True when this page repeats an artwork from another cached page of the same query, or the
   * total changed between pages. The list is then not a consistent snapshot. It is reported, not
   * repaired: nothing is removed or merged.
   */
  inconsistent?: boolean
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

const PARAGRAPH_END_TAGS = /<\/(p|div|h[1-6])\s*>/gi
const LINE_END_TAGS = /<\/li\s*>|<br\s*\/?>/gi

/**
 * Plain text from API text that may hold markup or HTML entities. Paragraph ends become a blank
 * line and <br> a line break, so paragraphs survive. DOMParser builds an inert document: nothing in it runs.
 * Returns undefined for an empty result.
 */
export function cleanText(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const withBreaks = value.replace(/\r\n?/g, '\n').replace(PARAGRAPH_END_TAGS, '\n\n').replace(LINE_END_TAGS, '\n')
  const text = new DOMParser().parseFromString(withBreaks, 'text/html').body.textContent ?? ''
  const cleaned = text
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return cleaned || undefined
}

const MUSEUM_HOST = 'clevelandart.org'

/** Only https links on the museum's own domain (or a subdomain) are kept. */
export function safeMuseumUrl(value: string | null | undefined): string | undefined {
  const text = value?.trim()
  if (!text) return undefined
  try {
    const url = new URL(text)
    const host = url.hostname.toLowerCase()
    const ok = url.protocol === 'https:' && (host === MUSEUM_HOST || host.endsWith(`.${MUSEUM_HOST}`))
    return ok ? url.href : undefined
  } catch {
    return undefined
  }
}

function creatorLines(creators: ApiCreator[] | null | undefined): string[] | undefined {
  const lines = (creators ?? []).map((c) => cleanText(c.description)).filter((l): l is string => !!l)
  return lines.length > 0 ? lines : undefined
}

export function mapArtwork(raw: ApiArtwork): Artwork {
  const title = raw.title?.trim() || 'Untitled'
  const artist = formatArtist(raw.creators)
  return {
    id: raw.id,
    title,
    artist,
    date: raw.creation_date?.trim() || UNKNOWN_DATE,
    imageUrl: raw.images?.web?.url || null,
    accessionNumber: cleanText(raw.accession_number),
    creators: creatorLines(raw.creators),
    description: cleanText(raw.description),
    didYouKnow: cleanText(raw.did_you_know),
    technique: cleanText(raw.technique),
    measurements: cleanText(raw.measurements),
    culture: Array.isArray(raw.culture)
      ? raw.culture.map(cleanText).filter(Boolean).join(' · ') || undefined
      : undefined,
    license: raw.share_license_status?.trim().toUpperCase() === 'CC0' ? 'CC0' : undefined,
    museumUrl: safeMuseumUrl(raw.url),
  }
}

/** Trims the query and collapses inner whitespace. An empty result means "no search". */
export function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ')
}

/**
 * Paging by skip/limit is only safe with a total order. The API's default order for a text search
 * is not stable: ties between equal matches can repeat or drop an artwork between pages. Sorting
 * by the unique accession number gives every page the same, repeatable position.
 */
export const SORT_ORDER = 'accession_number_sortable'

export function buildArtworksUrl(query = '', page = 1): string {
  const params = new URLSearchParams({
    cc0: '1',
    has_image: '1',
    type: 'Painting',
    limit: String(PAGE_SIZE),
    skip: String((Math.max(1, Math.floor(page)) - 1) * PAGE_SIZE),
    orderby: SORT_ORDER,
    fields:
      'id,accession_number,title,creators,creation_date,images,description,did_you_know,technique,measurements,culture,share_license_status,url',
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
// Page 1 of the catalog is kept apart from the page cache so it is never evicted.
// Every other page, of the catalog or of a search, shares one LRU of SEARCH_CACHE_SIZE pages.
let catalogCache: ArtworksPage | null = null
const pageCache = new Map<string, ArtworksPage>()
let lastRequestStartedAt = Number.NEGATIVE_INFINITY
let blockedUntil = 0

export function resetArtworksClient(): void {
  catalogCache = null
  pageCache.clear()
  lastRequestStartedAt = Number.NEGATIVE_INFINITY
  blockedUntil = 0
}

function cacheKey(query: string): string {
  return normalizeQuery(query).toLowerCase()
}

function pageKey(query: string, page: number): string {
  return `${cacheKey(query)}\u0000${page}`
}

function isCatalogFirstPage(query: string, page: number): boolean {
  return cacheKey(query) === '' && page === 1
}

/** Pure read: does not change the LRU order. Safe to call during render. */
export function getCachedPage(query: string, page = 1): ArtworksPage | null {
  if (isCatalogFirstPage(query, page)) return catalogCache
  return pageCache.get(pageKey(query, page)) ?? null
}

export function getCachedArtworks(query: string, page = 1): Artwork[] | null {
  return getCachedPage(query, page)?.artworks ?? null
}

/** Marks a cached page as most recently used. Call it outside render. */
export function touchCachedArtworks(query: string, page = 1): void {
  if (isCatalogFirstPage(query, page)) return
  const key = pageKey(query, page)
  const hit = pageCache.get(key)
  if (!hit) return
  pageCache.delete(key)
  pageCache.set(key, hit)
}

/** The other cached pages of the same query. */
function siblingPages(query: string, page: number): ArtworksPage[] {
  const prefix = `${cacheKey(query)}\u0000`
  const own = pageKey(query, page)
  const found: ArtworksPage[] = []
  for (const [key, value] of pageCache) if (key.startsWith(prefix) && key !== own) found.push(value)
  if (cacheKey(query) === '' && page !== 1 && catalogCache) found.push(catalogCache)
  return found
}

function dropSiblingPages(query: string, page: number): void {
  const prefix = `${cacheKey(query)}\u0000`
  const own = pageKey(query, page)
  for (const key of [...pageCache.keys()]) if (key.startsWith(prefix) && key !== own) pageCache.delete(key)
  if (cacheKey(query) === '' && page !== 1) catalogCache = null
}

function storePage(query: string, page: number, value: ArtworksPage): void {
  if (isCatalogFirstPage(query, page)) {
    catalogCache = value
    return
  }
  const key = pageKey(query, page)
  pageCache.delete(key)
  pageCache.set(key, value)
  if (pageCache.size > SEARCH_CACHE_SIZE) {
    const oldest = pageCache.keys().next().value
    if (oldest !== undefined) pageCache.delete(oldest)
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
 * Claims the request slot if SEARCH_MIN_INTERVAL_MS has passed since the last request started.
 * Otherwise returns the milliseconds still to wait. It never awaits, so a successful claim and
 * the fetch call after it run in one synchronous step: nothing can abort between them.
 * A caller that is already aborted claims nothing.
 */
function tryClaimSearchSlot(signal?: AbortSignal): number {
  if (signal?.aborted) throw abortReason(signal)
  const wait = lastRequestStartedAt + SEARCH_MIN_INTERVAL_MS - Date.now()
  if (wait > 0) return wait
  throwIfBlocked()
  lastRequestStartedAt = Date.now()
  return 0
}

export async function fetchArtworks(signal?: AbortSignal, query = '', page = 1): Promise<Artwork[]> {
  return (await fetchArtworksPage(signal, query, page)).artworks
}

export async function fetchArtworksPage(signal?: AbortSignal, query = '', page = 1): Promise<ArtworksPage> {
  const cached = getCachedPage(query, page)
  if (cached) {
    touchCachedArtworks(query, page)
    return cached
  }

  throwIfBlocked()
  for (let wait = tryClaimSearchSlot(signal); wait > 0; wait = tryClaimSearchSlot(signal)) {
    await delay(wait, signal)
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
      response = await fetch(buildArtworksUrl(query, page), { signal: controller.signal })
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
    const reported = body.info?.total
    // Without info.total (not expected from the API) the best known count is what we have seen.
    const total =
      typeof reported === 'number' && Number.isFinite(reported) && reported >= 0
        ? reported
        : (page - 1) * PAGE_SIZE + artworks.length
    const result: ArtworksPage = { artworks, total }

    // Report, do not repair: a repeated artwork or a changed total means the pages are not one snapshot.
    const siblings = siblingPages(query, page)
    const seen = new Set(siblings.flatMap((other) => other.artworks.map((a) => a.id)))
    const totalChanged = siblings.some((other) => other.total !== total)
    if (totalChanged || artworks.some((a) => seen.has(a.id))) result.inconsistent = true

    if (!signal?.aborted) {
      if (totalChanged) dropSiblingPages(query, page)
      storePage(query, page, result)
    }
    return result
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
  }
}
