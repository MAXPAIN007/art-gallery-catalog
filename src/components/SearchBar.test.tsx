import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { vi } from 'vitest'
import { SearchBar } from './SearchBar.tsx'

describe('SearchBar', () => {
  it('has an accessible label and reports typing', () => {
    const onChange = vi.fn()
    render(<SearchBar value="" onChange={onChange} />)
    const input = screen.getByRole('searchbox', { name: /search artworks/i })
    fireEvent.change(input, { target: { value: 'Monet' } })
    expect(onChange).toHaveBeenCalledWith('Monet')
    expect(screen.queryByRole('button', { name: /clear search/i })).not.toBeInTheDocument()
  })

  it('clears the text with the clear button', () => {
    const onChange = vi.fn()
    render(<SearchBar value="Monet" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /clear search/i }))
    expect(onChange).toHaveBeenCalledWith('')
  })

  it('moves focus to the search field after the clear button removes itself', () => {
    function Harness() {
      const [value, setValue] = useState('Monet')
      return <SearchBar value={value} onChange={setValue} />
    }
    render(<Harness />)
    const clear = screen.getByRole('button', { name: /clear search/i })
    clear.focus()
    fireEvent.click(clear)
    expect(screen.queryByRole('button', { name: /clear search/i })).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })
})
