import { vi } from 'vitest'
import type { ApiArtwork } from '../api/artworks.ts'

export function makeArtworks(count: number, prefix = 'Painting'): ApiArtwork[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    title: `${prefix} ${i + 1}`,
    creation_date: `${1800 + i}`,
    creators: [{ description: `Artist ${i + 1} (French, 1800–1900)` }],
    images: { web: { url: `https://example.test/${prefix}${i + 1}_web.jpg` } },
  }))
}

export function okResponse(data: ApiArtwork[], total?: number) {
  const body = total === undefined ? { data } : { info: { total }, data }
  return { ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(body) }
}

/** `count` artworks with ids 1..count. Titles are `${prefix} ${id}`. */
export function makeAllArtworks(count: number, prefix = 'Painting'): ApiArtwork[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    title: `${prefix} ${i + 1}`,
    creation_date: `${1800 + (i % 100)}`,
    creators: [{ description: `Artist ${i + 1} (French, 1800–1900)` }],
    images: { web: { url: `https://example.test/${prefix}${i + 1}_web.jpg` } },
  }))
}

/**
 * A fake API that pages like the real one: it reads skip and limit from the URL and reports the
 * size of the whole set as info.total. `sets` maps a query ('' for the catalog) to its full list.
 */
export function pagedFetch(sets: Record<string, ApiArtwork[]>) {
  return vi.fn().mockImplementation(async (url: string) => {
    const params = new URL(url).searchParams
    const all = sets[params.get('q') ?? ''] ?? []
    const skip = Number(params.get('skip') ?? 0)
    const limit = Number(params.get('limit') ?? 20)
    return okResponse(all.slice(skip, skip + limit), all.length)
  })
}

export function statusResponse(status: number, headers: Record<string, string> = {}) {
  return { ok: false, status, headers: new Headers(headers), json: () => Promise.resolve({}) }
}

/** A fetch mock that never answers by itself and rejects when its signal aborts. */
export function hangingFetch() {
  return (_url: unknown, init?: { signal?: AbortSignal }) =>
    new Promise<never>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    })
}

export function queryOf(call: unknown[]): string | null {
  return new URL(String(call[0])).searchParams.get('q')
}
