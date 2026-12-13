import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { ApiArtwork } from './api/artworks.ts'
import App from './App.tsx'

function makeArtworks(count: number): ApiArtwork[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    title: `Painting ${i + 1}`,
    creation_date: `${1800 + i}`,
    creators: [{ description: `Artist ${i + 1} (French, 1800–1900)` }],
    images: { web: { url: `https://example.test/${i + 1}_web.jpg` } },
  }))
}

function okResponse(data: ApiArtwork[]) {
  return { ok: true, status: 200, json: () => Promise.resolve({ info: { total: data.length }, data }) }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('shows a loading indicator, then 20 cards with image, title, artist and date', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(makeArtworks(20))))
    const { container } = render(<App />)

    expect(screen.getByRole('status')).toHaveTextContent('Loading artworks')

    expect(await screen.findAllByRole('listitem')).toHaveLength(20)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    expect(screen.getByRole('heading', { name: 'Painting 1' })).toBeInTheDocument()
    expect(screen.getAllByText('Artist 1')).toHaveLength(1)
    expect(screen.getByText('1800')).toBeInTheDocument()
    const image = container.querySelector('img')
    expect(image).toHaveAttribute('src', 'https://example.test/1_web.jpg')
    // Decorative: title and artist are already in the caption.
    expect(image).toHaveAttribute('alt', '')
  })

  it('shows an error with a retry button, and loads artworks after retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.resolve({}) })
      .mockResolvedValueOnce(okResponse(makeArtworks(3)))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed with status 500')

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('shows an error when the network request rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Network error. Check your connection and try again.')
  })

  it('shows fallbacks for missing data and a placeholder for a missing image', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse([{ id: 1, title: null, creators: [], images: null }])))
    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Untitled' })).toBeInTheDocument()
    expect(screen.getByText('Unknown artist')).toBeInTheDocument()
    expect(screen.getByText('Date unknown')).toBeInTheDocument()
    expect(screen.getByText('No image available')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('moves focus to the main region when Try again removes the button', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.resolve({}) })
      .mockResolvedValueOnce(okResponse(makeArtworks(1)))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    const button = await screen.findByRole('button', { name: 'Try again' })
    await userEvent.click(button)

    expect(button).not.toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
    await screen.findAllByRole('listitem')
  })

  it('shows a placeholder when an image fails to load', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(makeArtworks(1))))
    const { container } = render(<App />)

    await screen.findAllByRole('listitem')
    fireEvent.error(container.querySelector('img')!)

    await waitFor(() => expect(screen.getByText('No image available')).toBeInTheDocument())
    expect(container.querySelector('img')).toBeNull()
  })

  it('shows an error for an unexpected response format', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({}) }))
    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Unexpected response format')
  })
})
