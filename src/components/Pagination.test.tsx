import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { Pagination } from './Pagination.tsx'
import { pageItems } from './pageItems.ts'

describe('pageItems', () => {
  it('lists every page when there are few', () => {
    expect(pageItems(1, 3)).toEqual([1, 2, 3])
    expect(pageItems(2, 5)).toEqual([1, 2, 3, 4, 5])
  })

  it('collapses long ranges and never hides a single page behind a gap', () => {
    expect(pageItems(1, 199)).toEqual([1, 2, 'gap-end', 199])
    expect(pageItems(3, 199)).toEqual([1, 2, 3, 4, 'gap-end', 199])
    expect(pageItems(100, 199)).toEqual([1, 'gap-start', 99, 100, 101, 'gap-end', 199])
    expect(pageItems(199, 199)).toEqual([1, 'gap-start', 198, 199])
    expect(pageItems(5, 7)).toEqual([1, 'gap-start', 4, 5, 6, 7])
  })

  it('always includes the first, the current and the last page', () => {
    for (const page of [1, 7, 50, 198, 199]) {
      const numbers = pageItems(page, 199).filter((i): i is number => typeof i === 'number')
      expect(numbers).toEqual(expect.arrayContaining([1, page, 199]))
    }
  })
})

describe('Pagination', () => {
  it.each([0, 1, 20])('renders nothing for %i results', (total) => {
    const { container } = render(<Pagination page={1} total={total} onChange={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the range and the total with a thousands separator', () => {
    const { rerender } = render(<Pagination page={1} total={3964} onChange={() => {}} />)
    expect(screen.getByText('Showing 1–20 of 3,964 artworks')).toBeInTheDocument()
    rerender(<Pagination page={2} total={3964} onChange={() => {}} />)
    expect(screen.getByText('Showing 21–40 of 3,964 artworks')).toBeInTheDocument()
    rerender(<Pagination page={199} total={3964} onChange={() => {}} />)
    expect(screen.getByText('Showing 3,961–3,964 of 3,964 artworks')).toBeInTheDocument()
  })

  it('marks the current page and labels the others', () => {
    render(<Pagination page={2} total={100} onChange={() => {}} />)
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Page 3' })).not.toHaveAttribute('aria-current')
  })

  it('calls onChange for a page number, Previous and Next', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Pagination page={3} total={100} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Page 5' }))
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('button', { name: 'Page 3' })) // the current page: no change
    expect(onChange.mock.calls).toEqual([[5], [2], [4]])
  })

  it('does not move past the first or the last page, and keeps keyboard focus on the button', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<Pagination page={1} total={100} onChange={onChange} />)
    const previous = screen.getByRole('button', { name: 'Previous' })
    expect(previous).toHaveAttribute('aria-disabled', 'true')
    expect(previous).not.toBeDisabled()
    previous.focus()
    await user.keyboard('{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    expect(previous).toHaveFocus()

    rerender(<Pagination page={5} total={100} onChange={onChange} />)
    const next = screen.getByRole('button', { name: 'Next' })
    expect(next).toHaveAttribute('aria-disabled', 'true')
    next.focus()
    await user.keyboard(' ')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('is reachable with Tab and activates with Enter and Space', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Pagination page={1} total={100} onChange={onChange} />)
    await user.tab() // Previous
    await user.tab() // Page 1
    await user.tab() // Page 2
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(onChange.mock.calls).toEqual([[2], [2]])
  })

  it('warns, without hiding anything, when the pages are inconsistent', () => {
    const { rerender } = render(<Pagination page={1} total={100} onChange={() => {}} />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    rerender(<Pagination page={1} total={100} onChange={() => {}} inconsistent />)
    expect(screen.getByRole('status')).toHaveTextContent('may repeat or be missing')
  })
})
