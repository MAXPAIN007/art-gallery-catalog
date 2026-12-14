import { vi } from 'vitest'
import {
  buildArtworksUrl,
  fetchArtworks,
  fetchArtworksPage,
  getCachedPage,
  PAGE_SIZE,
  RateLimitError,
  SEARCH_CACHE_SIZE,
  SEARCH_MIN_INTERVAL_MS,
  SORT_ORDER,
} from './artworks.ts'
import { makeAllArtworks, okResponse, pagedFetch, statusResponse } from '../test/helpers.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const skipOf = (call: unknown[]) => new URL(String(call[0])).searchParams.get('skip')

describe('buildArtworksUrl with a page', () => {
  it('turns the page number into skip and keeps limit at the page size', () => {
    const at = (page: number) => new URL(buildArtworksUrl('', page)).searchParams
    expect(at(1).get('skip')).toBe('0')
    expect(at(2).get('skip')).toBe(String(PAGE_SIZE))
    expect(at(199).get('skip')).toBe(String(198 * PAGE_SIZE))
    expect(at(3).get('limit')).toBe(String(PAGE_SIZE))
    expect(new URL(buildArtworksUrl()).searchParams.get('skip')).toBe('0')
  })

  it('treats a page below 1 as page 1', () => {
    expect(new URL(buildArtworksUrl('', 0)).searchParams.get('skip')).toBe('0')
    expect(new URL(buildArtworksUrl('', -4)).searchParams.get('skip')).toBe('0')
  })

  it('sorts by a unique key, so skip and limit pages cannot repeat or drop an artwork', () => {
    for (const q of ['', 'Chen Hongshou']) {
      expect(new URL(buildArtworksUrl(q, 2)).searchParams.get('orderby')).toBe(SORT_ORDER)
    }
    expect(SORT_ORDER).toBe('accession_number_sortable')
  })

  it('keeps the catalog filters and q on every page', () => {
    const params = new URL(buildArtworksUrl('Monet', 3)).searchParams
    expect(params.get('q')).toBe('Monet')
    expect(params.get('cc0')).toBe('1')
    expect(params.get('has_image')).toBe('1')
    expect(params.get('type')).toBe('Painting')
  })
})

describe('fetchArtworksPage', () => {
  it('returns the total from info.total, not from the length of the page', async () => {
    vi.stubGlobal('fetch', pagedFetch({ '': makeAllArtworks(3964) }))
    const page = await fetchArtworksPage(undefined, '', 1)
    expect(page.artworks).toHaveLength(PAGE_SIZE)
    expect(page.total).toBe(3964)
    expect(page.inconsistent).toBeUndefined()
  })

  it('falls back to the items seen so far when info.total is missing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(makeAllArtworks(7))))
    expect((await fetchArtworksPage(undefined, 'x', 1)).total).toBe(7)
  })

  it('requests only the chosen page and serves a revisited page from the cache', async () => {
    const fetchMock = pagedFetch({ '': makeAllArtworks(100) })
    vi.stubGlobal('fetch', fetchMock)
    const second = fetchArtworksPage(undefined, '', 2)
    await advance(0)
    expect((await second).artworks[0].id).toBe(21)
    const third = fetchArtworksPage(undefined, '', 3)
    await advance(SEARCH_MIN_INTERVAL_MS)
    expect((await third).artworks[0].id).toBe(41)
    expect(fetchMock.mock.calls.map(skipOf)).toEqual(['20', '40'])

    await fetchArtworks(undefined, '', 2) // cached: no request, no waiting
    await fetchArtworks(undefined, '', 3)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('caches the same page number of different queries apart', async () => {
    vi.stubGlobal('fetch', pagedFetch({ '': makeAllArtworks(60, 'Cat'), monet: makeAllArtworks(60, 'Monet') }))
    const a = fetchArtworksPage(undefined, '', 2)
    await advance(0)
    const b = fetchArtworksPage(undefined, 'monet', 2)
    await advance(SEARCH_MIN_INTERVAL_MS)
    expect((await a).artworks[0].title).toBe('Cat 21')
    expect((await b).artworks[0].title).toBe('Monet 21')
  })

  it('keeps at most SEARCH_CACHE_SIZE pages, and never evicts page 1 of the catalog', async () => {
    vi.stubGlobal('fetch', pagedFetch({ '': makeAllArtworks(2000) }))
    const first = fetchArtworksPage(undefined, '', 1)
    await advance(0)
    await first
    for (let page = 2; page <= SEARCH_CACHE_SIZE + 6; page++) {
      const p = fetchArtworksPage(undefined, '', page)
      await advance(SEARCH_MIN_INTERVAL_MS)
      await p
    }
    expect(getCachedPage('', 1)).not.toBeNull()
    expect(getCachedPage('', 2)).toBeNull() // the oldest of the other pages is gone
    expect(getCachedPage('', SEARCH_CACHE_SIZE + 6)).not.toBeNull()
    const cached = Array.from({ length: SEARCH_CACHE_SIZE + 6 }, (_, i) => getCachedPage('', i + 2)).filter(Boolean)
    expect(cached).toHaveLength(SEARCH_CACHE_SIZE)
  })

  it('does not cache a failed page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse(500))
      .mockResolvedValue(okResponse(makeAllArtworks(20), 40))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchArtworksPage(undefined, '', 2)).rejects.toThrow('status 500')
    expect(getCachedPage('', 2)).toBeNull()
    const retry = fetchArtworksPage(undefined, '', 2)
    await advance(SEARCH_MIN_INTERVAL_MS)
    expect((await retry).total).toBe(40)
  })
})

describe('request interval for catalog and search pages', () => {
  it('sends the first request at once and spaces every later network request by one second', async () => {
    const fetchMock = pagedFetch({ '': makeAllArtworks(100), monet: makeAllArtworks(30) })
    vi.stubGlobal('fetch', fetchMock)
    const times: number[] = []
    fetchMock.mockImplementation(async () => {
      times.push(Date.now())
      return okResponse(makeAllArtworks(20), 100)
    })
    const start = Date.now()
    const requests = [
      fetchArtworksPage(undefined, '', 1), // catalog
      fetchArtworksPage(undefined, '', 2), // catalog page
      fetchArtworksPage(undefined, 'monet', 1), // search
      fetchArtworksPage(undefined, 'monet', 2), // search page
    ]
    await advance(0)
    expect(times).toEqual([start])
    await advance(SEARCH_MIN_INTERVAL_MS * 3)
    await Promise.all(requests)
    expect(times.map((t) => t - start)).toEqual([0, 1000, 2000, 3000])
  })

  it('does not make a cached page wait, and does not use the slot for it', async () => {
    const fetchMock = pagedFetch({ '': makeAllArtworks(100) })
    vi.stubGlobal('fetch', fetchMock)
    const a = fetchArtworksPage(undefined, '', 1)
    await advance(0)
    await a
    await fetchArtworksPage(undefined, '', 1) // cache hit right away
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(SEARCH_MIN_INTERVAL_MS)
    const b = fetchArtworksPage(undefined, '', 2)
    await advance(0)
    await b // the cache hit did not move the interval: page 2 is sent at once
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not hold the slot for a request aborted before it was sent', async () => {
    const fetchMock = pagedFetch({ '': makeAllArtworks(100) })
    vi.stubGlobal('fetch', fetchMock)
    const first = fetchArtworksPage(undefined, '', 1)
    await advance(0)
    await first
    const controller = new AbortController()
    const waiting = fetchArtworksPage(controller.signal, '', 2)
    waiting.catch(() => {})
    await advance(300)
    controller.abort() // still waiting for the slot: nothing was sent
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const next = fetchArtworksPage(undefined, '', 3)
    await advance(SEARCH_MIN_INTERVAL_MS - 300) // the slot is free one interval after the first send
    await next
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('holds the slot for a request that was sent and then aborted', async () => {
    const hang = new Promise<never>(() => {})
    const fetchMock = vi.fn().mockReturnValueOnce(hang).mockResolvedValue(okResponse(makeAllArtworks(20), 100))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    fetchArtworksPage(controller.signal, '', 1).catch(() => {})
    await advance(0)
    controller.abort()
    const next = fetchArtworksPage(undefined, '', 2)
    await advance(SEARCH_MIN_INTERVAL_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(1)
    await next
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('refuses page requests until Retry-After ends, but still serves cached pages', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeAllArtworks(20), 100))
      .mockResolvedValueOnce(statusResponse(429, { 'Retry-After': '10' }))
      .mockResolvedValue(okResponse(makeAllArtworks(20), 100))
    vi.stubGlobal('fetch', fetchMock)
    const a = fetchArtworksPage(undefined, '', 1)
    await advance(0)
    await a
    const blocked = expect(fetchArtworksPage(undefined, '', 2)).rejects.toBeInstanceOf(RateLimitError)
    await advance(SEARCH_MIN_INTERVAL_MS)
    await blocked
    await expect(fetchArtworksPage(undefined, '', 3)).rejects.toThrow('Try again in')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((await fetchArtworksPage(undefined, '', 1)).total).toBe(100) // cached
    await advance(10_000)
    await expect(fetchArtworksPage(undefined, '', 2)).resolves.toBeDefined()
  })
})

describe('inconsistent pages', () => {
  it('reports an artwork that appears on two pages, and keeps both copies', async () => {
    const page1 = makeAllArtworks(20)
    const page2 = [...makeAllArtworks(40).slice(20, 39), page1[5]] // id 6 again
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(page1, 40))
      .mockResolvedValueOnce(okResponse(page2, 40))
    vi.stubGlobal('fetch', fetchMock)
    const a = fetchArtworksPage(undefined, 'x', 1)
    await advance(0)
    expect((await a).inconsistent).toBeUndefined()
    const b = fetchArtworksPage(undefined, 'x', 2)
    await advance(SEARCH_MIN_INTERVAL_MS)
    const second = await b
    expect(second.inconsistent).toBe(true)
    expect(second.artworks).toHaveLength(20) // nothing is removed to hide the problem
    expect(second.artworks.filter((x) => x.id === 6)).toHaveLength(1)
  })

  it('reports a changed total and drops the other cached pages of that query', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeAllArtworks(20), 40))
      .mockResolvedValueOnce(okResponse(makeAllArtworks(40).slice(20), 41))
    vi.stubGlobal('fetch', fetchMock)
    const a = fetchArtworksPage(undefined, 'x', 1)
    await advance(0)
    await a
    const b = fetchArtworksPage(undefined, 'x', 2)
    await advance(SEARCH_MIN_INTERVAL_MS)
    expect((await b).inconsistent).toBe(true)
    expect(getCachedPage('x', 1)).toBeNull()
    expect(getCachedPage('x', 2)?.total).toBe(41)
  })

  it('does not flag pages that agree', async () => {
    vi.stubGlobal('fetch', pagedFetch({ x: makeAllArtworks(45) }))
    const a = fetchArtworksPage(undefined, 'x', 1)
    await advance(0)
    await a
    const b = fetchArtworksPage(undefined, 'x', 2)
    await advance(SEARCH_MIN_INTERVAL_MS)
    expect((await b).inconsistent).toBeUndefined()
  })
})
