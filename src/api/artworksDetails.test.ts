import { buildArtworksUrl, cleanText, mapArtwork, safeMuseumUrl, UNKNOWN_DATE } from './artworks.ts'

describe('buildArtworksUrl', () => {
  it('requests every detail field in the same list request', () => {
    const fields = new URL(buildArtworksUrl('monet')).searchParams.get('fields')!.split(',')
    for (const f of [
      'description', 'did_you_know', 'technique', 'measurements', 'culture',
      'accession_number', 'share_license_status', 'url', 'creators', 'images',
    ]) {
      expect(fields).toContain(f)
    }
  })
})

describe('cleanText', () => {
  it('returns undefined for empty, blank or non-string values', () => {
    expect(cleanText(undefined)).toBeUndefined()
    expect(cleanText(null)).toBeUndefined()
    expect(cleanText('   \n ')).toBeUndefined()
    expect(cleanText('<p> </p><br>')).toBeUndefined()
  })

  it('removes tags, decodes entities and keeps paragraphs', () => {
    expect(cleanText('<p>Tom &amp; Jerry&#8217;s</p><p>Second&nbsp;line</p>')).toBe('Tom & Jerry’s\n\nSecond line')
    expect(cleanText('One<br>Two')).toBe('One\nTwo')
    expect(cleanText('A\r\n\r\n\r\n\r\nB')).toBe('A\n\nB')
  })

  it('does not run script content', () => {
    expect(cleanText('Hi <img src=x onerror="window.__x=1">')).toBe('Hi')
    expect((window as unknown as { __x?: number }).__x).toBeUndefined()
  })
})

describe('safeMuseumUrl', () => {
  it('accepts https URLs on the museum domain', () => {
    expect(safeMuseumUrl('https://clevelandart.org/art/1915.534')).toBe('https://clevelandart.org/art/1915.534')
    expect(safeMuseumUrl('https://www.clevelandart.org/art/1')).toBe('https://www.clevelandart.org/art/1')
  })

  it('rejects other hosts, other schemes and bad values', () => {
    for (const bad of [
      'http://clevelandart.org/art/1',
      'https://clevelandart.org.evil.test/art/1',
      'https://evilclevelandart.org/art/1',
      'https://evil.test/?u=clevelandart.org',
      'javascript:alert(1)',
      'not a url',
      '',
      null,
      undefined,
    ]) {
      expect(safeMuseumUrl(bad)).toBeUndefined()
    }
  })
})

describe('UNKNOWN_DATE', () => {
  it('is the date mapArtwork gives an artwork without one', () => {
    expect(mapArtwork({ id: 1 }).date).toBe(UNKNOWN_DATE)
    expect(mapArtwork({ id: 1, creation_date: '   ' }).date).toBe(UNKNOWN_DATE)
    expect(mapArtwork({ id: 1, creation_date: '1765' }).date).toBe('1765')
  })
})

describe('mapArtwork details', () => {
  it('maps the detail fields', () => {
    const a = mapArtwork({
      id: 1,
      accession_number: '1915.534',
      description: '<p>Text</p>',
      did_you_know: 'Fact',
      technique: 'oil on canvas',
      measurements: '76 x 64 cm',
      culture: ['United States', 'Colonial'],
      share_license_status: 'cc0',
      url: 'https://clevelandart.org/art/1915.534',
      creators: [{ description: 'A (French, 1800–1900)' }, { description: 'B (Dutch, 1700–1790)' }, { description: 'C' }],
    })
    expect(a).toMatchObject({
      accessionNumber: '1915.534',
      description: 'Text',
      didYouKnow: 'Fact',
      technique: 'oil on canvas',
      measurements: '76 x 64 cm',
      culture: 'United States · Colonial',
      license: 'CC0',
      museumUrl: 'https://clevelandart.org/art/1915.534',
      creators: ['A (French, 1800–1900)', 'B (Dutch, 1700–1790)', 'C'],
    })
  })

  it('leaves missing, blank and non-CC0 values undefined', () => {
    const a = mapArtwork({
      id: 2, description: '  ', did_you_know: null, technique: '', culture: [], accession_number: ' ',
      share_license_status: 'Copyrighted', url: 'https://evil.test/x', creators: [],
    })
    for (const key of ['description', 'didYouKnow', 'technique', 'measurements', 'culture', 'accessionNumber', 'license', 'museumUrl', 'creators'] as const) {
      expect(a[key]).toBeUndefined()
    }
  })
})
