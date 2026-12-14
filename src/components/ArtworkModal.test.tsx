import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { UNKNOWN_DATE, type Artwork } from '../api/artworks.ts'
import { ArtworkModal } from './ArtworkModal.tsx'

const full: Artwork = {
  id: 1,
  title: 'Nathaniel Hurd',
  artist: 'John Singleton Copley',
  date: 'c. 1765',
  imageUrl: 'https://example.test/1_web.jpg',
  accessionNumber: '1915.534',
  creators: ['John Singleton Copley (American, 1738–1815)'],
  description: 'First paragraph.\n\nSecond paragraph.',
  didYouKnow: 'A fact.',
  technique: 'oil on canvas',
  measurements: '76 x 64 cm',
  culture: 'United States',
  license: 'CC0',
  museumUrl: 'https://clevelandart.org/art/1915.534',
}
const minimal: Artwork = { id: 2, title: 'Bare', artist: 'Unknown artist', date: 'Date unknown', imageUrl: null }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('ArtworkModal', () => {
  it('shows every available field', () => {
    render(<ArtworkModal artwork={full} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog', { name: 'Nathaniel Hurd' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    for (const label of ['Artist', 'Date', 'Description', 'Did you know?', 'Technique', 'Dimensions', 'Culture', 'Accession number', 'License']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    expect(screen.getByText('First paragraph.')).toBeInTheDocument()
    expect(screen.getByText('Second paragraph.')).toBeInTheDocument()
    expect(screen.getByText('John Singleton Copley (American, 1738–1815)')).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAttribute('src', 'https://example.test/1_web.jpg')
  })

  it('opens the museum page and the CC0 deed in a new tab', () => {
    render(<ArtworkModal artwork={full} onClose={() => {}} />)
    const museum = screen.getByRole('link', { name: /Cleveland Museum of Art website/ })
    expect(museum).toHaveAttribute('href', 'https://clevelandart.org/art/1915.534')
    expect(museum).toHaveAttribute('target', '_blank')
    expect(museum).toHaveAttribute('rel', expect.stringContaining('noopener'))
    const cc0 = screen.getByRole('link', { name: /CC0/ })
    expect(cc0).toHaveAttribute('href', 'https://creativecommons.org/publicdomain/zero/1.0/')
    expect(cc0).toHaveAttribute('target', '_blank')
  })

  it('hides absent fields together with their headings', () => {
    render(<ArtworkModal artwork={minimal} onClose={() => {}} />)
    for (const label of ['Artist', 'Artists', 'Date', 'Description', 'Did you know?', 'Technique', 'Dimensions', 'Culture', 'Accession number', 'License']) {
      expect(screen.queryByText(label)).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText('No image available')).toBeInTheDocument()
    const text = screen.getByRole('dialog').textContent!
    expect(text).not.toMatch(/undefined|null/)
  })

  it('renders two creators with the same description without a duplicate-key warning', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const twin = 'Same Name (French, 1800–1900)'
    render(<ArtworkModal artwork={{ ...full, creators: [twin, twin] }} onClose={() => {}} />)
    expect(screen.getAllByText(twin)).toHaveLength(2)
    expect(screen.getByText('Artists')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  })

  it('hides the Date row for the shared unknown-date value and shows a real date', () => {
    const { rerender } = render(<ArtworkModal artwork={{ ...full, date: UNKNOWN_DATE }} onClose={() => {}} />)
    expect(screen.queryByText('Date')).not.toBeInTheDocument()
    expect(screen.queryByText(UNKNOWN_DATE)).not.toBeInTheDocument()
    rerender(<ArtworkModal artwork={{ ...full, date: 'c. 1765' }} onClose={() => {}} />)
    expect(screen.getByText('Date')).toBeInTheDocument()
  })

  describe('scrolling content', () => {
    // jsdom has no layout: fake the sizes and a ResizeObserver that reports once on observe.
    function stubOverflow(scrollHeight: number, clientHeight: number) {
      class FakeResizeObserver {
        callback: () => void
        constructor(callback: () => void) {
          this.callback = callback
        }
        observe() {
          this.callback()
        }
        unobserve() {}
        disconnect() {}
      }
      vi.stubGlobal('ResizeObserver', FakeResizeObserver)
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight)
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(clientHeight)
    }

    it('gives overflowing content a keyboard stop and an accessible name', async () => {
      stubOverflow(900, 300)
      const user = userEvent.setup()
      render(<ArtworkModal artwork={{ ...full, museumUrl: undefined, license: undefined }} onClose={() => {}} />)
      const outer = await screen.findByRole('region', { name: 'Artwork image and details' })
      const details = screen.getByRole('region', { name: 'Artwork details' })
      expect(outer).toHaveAttribute('tabindex', '0')
      expect(details).toHaveAttribute('tabindex', '0')
      // The text has no link in it, so these stops are the only way to scroll it with the keyboard.
      await user.tab()
      expect(outer).toHaveFocus()
      await user.tab()
      expect(details).toHaveFocus()
      await user.tab() // wraps to Close: the trap still holds
      expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
    })

    it('leaves content that fits out of the tab order', () => {
      stubOverflow(300, 300)
      render(<ArtworkModal artwork={full} onClose={() => {}} />)
      expect(screen.queryByRole('region')).not.toBeInTheDocument()
      expect(document.querySelector('[role=dialog] [tabindex="0"]')).toBeNull()
    })
  })

  it('closes with the close button, Escape and a click outside, but not a click inside', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<ArtworkModal artwork={full} onClose={onClose} />)
    await user.click(screen.getByText('A fact.'))
    await user.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
    const backdrop = screen.getByRole('dialog').parentElement!
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(3)
    // A press that starts inside the panel and ends on the backdrop (text selection) does not close.
    fireEvent.mouseDown(screen.getByText('A fact.'))
    fireEvent.mouseUp(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('moves focus to the close button and keeps Tab inside', async () => {
    const user = userEvent.setup()
    render(<ArtworkModal artwork={full} onClose={() => {}} />)
    const close = screen.getByRole('button', { name: 'Close' })
    expect(close).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('link', { name: /Cleveland Museum of Art website/ })).toHaveFocus()
    await user.tab()
    expect(close).toHaveFocus()
  })

  // jsdom has no layout, so this guards the structure that fixed the clipped top on phones:
  // the image box must not shrink inside the scroller, and Close must sit outside the scroller.
  it('keeps Close outside the scroller and the image box from shrinking', () => {
    render(<ArtworkModal artwork={full} onClose={() => {}} />)
    const dialog = screen.getByRole('dialog')
    const close = screen.getByRole('button', { name: 'Close' })
    expect(close.parentElement).toBe(dialog)
    const scroller = close.nextElementSibling as HTMLElement
    expect(scroller).toHaveClass('overflow-y-auto')
    expect(scroller.contains(close)).toBe(false)
    expect(screen.getByRole('img').parentElement).toHaveClass('shrink-0')
  })

  it('locks page scrolling while open and restores it on close', () => {
    document.documentElement.style.overflow = 'scroll'
    const { unmount } = render(<ArtworkModal artwork={full} onClose={() => {}} />)
    expect(document.documentElement.style.overflow).toBe('hidden')
    unmount()
    expect(document.documentElement.style.overflow).toBe('scroll')
    document.documentElement.style.overflow = ''
  })
})
