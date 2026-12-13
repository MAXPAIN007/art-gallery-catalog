import { act, renderHook } from '@testing-library/react'
import { vi } from 'vitest'
import { useDebouncedValue } from './useDebouncedValue.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useDebouncedValue', () => {
  it('updates 400 ms after the last change', () => {
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v), { initialProps: { v: 'a' } })
    rerender({ v: 'ab' })
    act(() => void vi.advanceTimersByTime(399))
    expect(result.current).toBe('a')
    rerender({ v: 'abc' })
    act(() => void vi.advanceTimersByTime(399))
    expect(result.current).toBe('a')
    act(() => void vi.advanceTimersByTime(1))
    expect(result.current).toBe('abc')
  })

  it('passes an empty value at once', () => {
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v), { initialProps: { v: 'abc' } })
    rerender({ v: '' })
    expect(result.current).toBe('')
  })

  it('debounces again after the field was emptied', () => {
    const { result, rerender } = renderHook(({ v }) => useDebouncedValue(v), { initialProps: { v: '' } })
    rerender({ v: 'abc' })
    act(() => void vi.advanceTimersByTime(400))
    expect(result.current).toBe('abc')
    rerender({ v: '' })
    rerender({ v: 'a' })
    expect(result.current).toBe('')
    act(() => void vi.advanceTimersByTime(400))
    expect(result.current).toBe('a')
  })
})
