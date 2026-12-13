const API_URL = 'https://openaccess-api.clevelandart.org/api/artworks/'

export const ARTWORKS_LIMIT = 20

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

export function buildArtworksUrl(): string {
  const params = new URLSearchParams({
    cc0: '1',
    has_image: '1',
    type: 'Painting',
    limit: String(ARTWORKS_LIMIT),
    fields: 'id,accession_number,title,creators,creation_date,images',
  })
  return `${API_URL}?${params}`
}

export async function fetchArtworks(signal?: AbortSignal): Promise<Artwork[]> {
  let response: Response
  try {
    response = await fetch(buildArtworksUrl(), { signal })
  } catch (error) {
    // Let the caller see its own cancellation; everything else is a connectivity problem.
    if (signal?.aborted) throw error
    throw new Error('Network error. Check your connection and try again.')
  }
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`)
  }
  let body: Partial<ApiResponse>
  try {
    body = (await response.json()) as Partial<ApiResponse>
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error('Unexpected response format')
  }
  if (!Array.isArray(body.data)) {
    throw new Error('Unexpected response format')
  }
  return body.data.map(mapArtwork)
}
