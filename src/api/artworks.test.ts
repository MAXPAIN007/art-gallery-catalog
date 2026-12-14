import { vi } from 'vitest'
import { buildArtworksUrl, fetchArtworks, formatArtist, mapArtwork } from './artworks.ts'

describe('formatArtist', () => {
  it('removes nationality and years in parentheses', () => {
    expect(formatArtist([{ description: 'Claude Monet (French, 1840–1926)' }])).toBe('Claude Monet')
  })

  it('keeps names without parentheses', () => {
    expect(formatArtist([{ description: 'Anonymous' }])).toBe('Anonymous')
  })

  it('joins two creators with an ampersand', () => {
    expect(formatArtist([{ description: 'A (X, 1)' }, { description: 'B (Y, 2)' }])).toBe('A & B')
  })

  it('shortens three or more creators', () => {
    const creators = ['A', 'B', 'C'].map((n) => ({ description: `${n} (X, 1)` }))
    expect(formatArtist(creators)).toBe('A et al.')
  })

  it.each([null, undefined, [], [{ description: null }], [{ description: '   ' }]])(
    'falls back for missing creators: %j',
    (creators) => {
      expect(formatArtist(creators)).toBe('Unknown artist')
    },
  )
})

describe('mapArtwork', () => {
  it('maps a complete record', () => {
    expect(
      mapArtwork({
        id: 1,
        title: 'Water Lilies',
        creation_date: '1915',
        creators: [{ description: 'Claude Monet (French, 1840–1926)' }],
        images: { web: { url: 'https://example.test/1_web.jpg' } },
      }),
    ).toEqual({
      id: 1,
      title: 'Water Lilies',
      artist: 'Claude Monet',
      date: '1915',
      imageUrl: 'https://example.test/1_web.jpg',
      creators: ['Claude Monet (French, 1840–1926)'],
    })
  })

  it('uses fallbacks for missing title, artist, date and image', () => {
    expect(mapArtwork({ id: 2, title: '  ', creation_date: null, creators: null, images: null })).toEqual({
      id: 2,
      title: 'Untitled',
      artist: 'Unknown artist',
      date: 'Date unknown',
      imageUrl: null,
    })
  })

  it('returns a null image URL when the web image has no url', () => {
    expect(mapArtwork({ id: 3, images: { web: null } }).imageUrl).toBeNull()
  })
})

describe('buildArtworksUrl', () => {
  it('requests 20 public-domain (CC0) paintings with images', () => {
    const url = new URL(buildArtworksUrl())
    expect(url.origin + url.pathname).toBe('https://openaccess-api.clevelandart.org/api/artworks/')
    expect(url.searchParams.get('cc0')).toBe('1')
    expect(url.searchParams.get('has_image')).toBe('1')
    expect(url.searchParams.get('type')).toBe('Painting')
    expect(url.searchParams.get('limit')).toBe('20')
  })
})

describe('fetchArtworks errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('replaces a raw network failure with a readable message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(fetchArtworks()).rejects.toThrow('Network error. Check your connection and try again.')
  })

  it('replaces a JSON parse failure with a readable message', async () => {
    const json = () => Promise.reject(new SyntaxError('Unexpected token <'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json }))
    await expect(fetchArtworks()).rejects.toThrow('Unexpected response format')
  })

  it('keeps the original error when the request was aborted', async () => {
    const controller = new AbortController()
    const abortError = new DOMException('Aborted', 'AbortError')
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => {
      controller.abort()
      return Promise.reject(abortError)
    }))
    await expect(fetchArtworks(controller.signal)).rejects.toBe(abortError)
  })
})
