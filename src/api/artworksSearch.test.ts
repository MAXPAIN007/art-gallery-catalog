import { vi } from 'vitest'
import {
  buildArtworksUrl,
  fetchArtworks,
  getCachedArtworks,
  normalizeQuery,
  RateLimitError,
  REQUEST_TIMEOUT_MS,
  SEARCH_CACHE_SIZE,
  SEARCH_MIN_INTERVAL_MS,
  touchCachedArtworks,
} from './artworks.ts'
import { hangingFetch, makeArtworks, okResponse, queryOf, statusResponse } from '../test/helpers.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('buildArtworksUrl with a query', () => {
  it('omits q for an empty or whitespace-only query', () => {
    expect(new URL(buildArtworksUrl()).searchParams.has('q')).toBe(false)
    expect(new URL(buildArtworksUrl('   ')).searchParams.has('q')).toBe(false)
  })

  it('keeps the catalog filters next to q', () => {
    const params = new URL(buildArtworksUrl('Monet')).searchParams
    expect(params.get('q')).toBe('Monet')
    expect(params.get('cc0')).toBe('1')
    expect(params.get('has_image')).toBe('1')
    expect(params.get('type')).toBe('Painting')
    expect(params.get('limit')).toBe('20')
  })

  it.each([
    'Rock & Roll',
    'a#b',
    'one+two',
    'what?',
    '100%',
    '50%25',
    '"quoted"',
    "l'été",
    'Ван Гог',
    '莫奈',
    'a=b&limit=999',
    '  many   spaces  ',
    '<script>',
  ])('round-trips the special characters in %j', (text) => {
    const url = new URL(buildArtworksUrl(text))
    expect(url.searchParams.get('q')).toBe(normalizeQuery(text))
    expect(url.hash).toBe('')
    expect(url.searchParams.get('limit')).toBe('20')
    expect(url.searchParams.getAll('q')).toHaveLength(1)
  })
})

describe('search rate limit', () => {
  it('starts a second search no sooner than one second after the first', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)

    await fetchArtworks(undefined, 'a')
    const second = fetchArtworks(undefined, 'b')
    await advance(SEARCH_MIN_INTERVAL_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(1)
    await second
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('sends only the first and the latest of three quick searches', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)

    await fetchArtworks(undefined, 'a')
    const superseded = new AbortController()
    const skipped = fetchArtworks(superseded.signal, 'ab')
    skipped.catch(() => {})
    superseded.abort()
    const latest = fetchArtworks(undefined, 'abc')
    await advance(SEARCH_MIN_INTERVAL_MS)
    await latest
    await expect(skipped).rejects.toBeDefined()

    expect(fetchMock.mock.calls.map(queryOf)).toEqual(['a', 'abc'])
  })

  it('does not use the search slot for a request that was aborted before it was sent', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)

    const controller = new AbortController()
    controller.abort()
    await expect(fetchArtworks(controller.signal, 'a')).rejects.toBeDefined()
    expect(fetchMock).not.toHaveBeenCalled()

    // The next search needs no wait: nothing was sent, so no slot was used.
    const next = fetchArtworks(undefined, 'b')
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await next
  })

  it('still counts a search that was sent and then aborted', async () => {
    const fetchMock = vi.fn().mockImplementation(hangingFetch())
    vi.stubGlobal('fetch', fetchMock)

    const controller = new AbortController()
    const first = fetchArtworks(controller.signal, 'a')
    first.catch(() => {})
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    controller.abort()
    await expect(first).rejects.toBeDefined()

    fetchMock.mockResolvedValue(okResponse(makeArtworks(1)))
    const second = fetchArtworks(undefined, 'b')
    await advance(SEARCH_MIN_INTERVAL_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1) // one search per second, aborted or not
    await advance(1)
    await second
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('waits one second after a search before it sends a catalog request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)
    await fetchArtworks(undefined, 'a')
    const catalog = fetchArtworks(undefined, '')
    await advance(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await advance(SEARCH_MIN_INTERVAL_MS)
    await catalog
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('cache', () => {
  it('serves a repeated search without a request and ignores case and spacing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(2)))
    vi.stubGlobal('fetch', fetchMock)
    const first = await fetchArtworks(undefined, 'Monet')
    const again = await fetchArtworks(undefined, '  monet ')
    expect(again).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('caches an empty result', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchArtworks(undefined, 'nothing')).toEqual([])
    expect(await fetchArtworks(undefined, 'nothing')).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not cache a failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse(500))
      .mockResolvedValueOnce(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)
    await expect(fetchArtworks(undefined, 'x')).rejects.toThrow('status 500')
    expect(getCachedArtworks('x')).toBeNull()
    const retry = fetchArtworks(undefined, 'x')
    await advance(SEARCH_MIN_INTERVAL_MS)
    await expect(retry).resolves.toHaveLength(1)
  })

  it('evicts the oldest search after the limit, but never the catalog', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)
    await fetchArtworks(undefined, '')
    for (let i = 0; i < SEARCH_CACHE_SIZE + 5; i++) {
      const p = fetchArtworks(undefined, `query ${i}`)
      await advance(SEARCH_MIN_INTERVAL_MS)
      await p
    }
    expect(getCachedArtworks('query 0')).toBeNull()
    expect(getCachedArtworks(`query ${SEARCH_CACHE_SIZE + 4}`)).not.toBeNull()
    expect(getCachedArtworks('')).not.toBeNull()
    const calls = fetchMock.mock.calls.length
    await fetchArtworks(undefined, '')
    expect(fetchMock).toHaveBeenCalledTimes(calls)
  })

  it('does not cache a response whose request was aborted', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn().mockImplementation(async () => {
      controller.abort()
      return okResponse(makeArtworks(1))
    })
    vi.stubGlobal('fetch', fetchMock)
    await fetchArtworks(controller.signal, '').catch(() => {})
    expect(getCachedArtworks('')).toBeNull()
  })
})

describe('LRU order', () => {
  async function fill(count: number) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(makeArtworks(1))))
    for (let i = 0; i < count; i++) {
      const p = fetchArtworks(undefined, `q${i}`)
      await advance(SEARCH_MIN_INTERVAL_MS)
      await p
    }
  }
  const add = async (query: string) => {
    const p = fetchArtworks(undefined, query)
    await advance(SEARCH_MIN_INTERVAL_MS)
    await p
  }

  it('getCachedArtworks is a pure read: it does not refresh the order', async () => {
    await fill(SEARCH_CACHE_SIZE)
    expect(getCachedArtworks('q0')).not.toBeNull()
    await add('extra')
    expect(getCachedArtworks('q0')).toBeNull() // still the oldest, so it was evicted
  })

  it('touchCachedArtworks makes an entry the most recently used', async () => {
    await fill(SEARCH_CACHE_SIZE)
    touchCachedArtworks('Q0')
    await add('extra')
    expect(getCachedArtworks('q0')).not.toBeNull()
    expect(getCachedArtworks('q1')).toBeNull()
  })

  it('a cache hit in fetchArtworks refreshes the order', async () => {
    await fill(SEARCH_CACHE_SIZE)
    await fetchArtworks(undefined, 'q0')
    await add('extra')
    expect(getCachedArtworks('q0')).not.toBeNull()
    expect(getCachedArtworks('q1')).toBeNull()
  })
})

describe('timeout', () => {
  it('fails after 10 seconds with a readable message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(hangingFetch()))
    const request = fetchArtworks(undefined, '')
    const outcome = expect(request).rejects.toThrow('Request timed out. Try again.')
    await advance(REQUEST_TIMEOUT_MS)
    await outcome
  })

  it('does not count the wait for a search slot', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(1)))
      .mockImplementation(hangingFetch())
    vi.stubGlobal('fetch', fetchMock)
    await fetchArtworks(undefined, 'a')
    const request = fetchArtworks(undefined, 'b')
    const outcome = expect(request).rejects.toThrow('Request timed out')
    await advance(SEARCH_MIN_INTERVAL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await advance(REQUEST_TIMEOUT_MS - 1)
    let settled = false
    request.catch(() => (settled = true))
    await advance(0)
    expect(settled).toBe(false)
    await advance(1)
    await outcome
  })

  it('lets a new request run while an older one is still hanging', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(hangingFetch())
      .mockResolvedValueOnce(okResponse(makeArtworks(3)))
    vi.stubGlobal('fetch', fetchMock)
    const stale = new AbortController()
    const hanging = fetchArtworks(stale.signal, '')
    hanging.catch(() => {})
    stale.abort()
    // The aborted request was sent, so it holds the slot: the new one starts one interval later.
    const next = fetchArtworks(undefined, 'new')
    await advance(SEARCH_MIN_INTERVAL_MS)
    await expect(next).resolves.toHaveLength(3)
  })
})

describe('HTTP 429', () => {
  it('refuses requests inside the interval and allows them after it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(statusResponse(429, { 'Retry-After': '5' }))
      .mockResolvedValue(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchArtworks(undefined, '')).rejects.toBeInstanceOf(RateLimitError)
    await advance(2000)
    expect(fetchMock).toHaveBeenCalledTimes(1) // no automatic retry
    await expect(fetchArtworks(undefined, '')).rejects.toThrow('Too many requests. Try again in 3 s.')
    await expect(fetchArtworks(undefined, 'monet')).rejects.toThrow('Try again in 3 s.')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await advance(3000)
    await expect(fetchArtworks(undefined, '')).resolves.toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps serving cached results while blocked', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okResponse(makeArtworks(2)))
      .mockResolvedValueOnce(statusResponse(429, { 'Retry-After': '30' }))
    vi.stubGlobal('fetch', fetchMock)
    await fetchArtworks(undefined, '')
    const blocked = expect(fetchArtworks(undefined, 'x')).rejects.toBeInstanceOf(RateLimitError)
    await advance(SEARCH_MIN_INTERVAL_MS)
    await blocked
    await expect(fetchArtworks(undefined, '')).resolves.toHaveLength(2)
  })

  it.each([
    ['no header', undefined, 5],
    ['an invalid header', 'soon', 5],
    ['a zero delay', '0', 1],
    ['a very large valid delay (not capped)', '99999', 99999],
  ])('uses a safe delay for %s', async (_name, header, seconds) => {
    const headers: Record<string, string> = header === undefined ? {} : { 'Retry-After': header }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(429, headers)))
    await expect(fetchArtworks(undefined, '')).rejects.toMatchObject({ retryAfterSeconds: seconds })
  })

  it('reads an HTTP-date Retry-After', async () => {
    vi.setSystemTime(new Date('2026-12-13T12:00:00Z'))
    const date = new Date('2026-12-13T12:00:30Z').toUTCString()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(statusResponse(429, { 'Retry-After': date })))
    await expect(fetchArtworks(undefined, '')).rejects.toMatchObject({ retryAfterSeconds: 30 })
  })
})
