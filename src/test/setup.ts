import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { resetArtworksClient } from '../api/artworks.ts'

// The API client keeps a cache and rate-limit state at module level.
beforeEach(() => {
  resetArtworksClient()
})

afterEach(() => {
  cleanup()
  // Theme state lives on <html> and in localStorage, outside React.
  document.documentElement.classList.remove('dark')
  localStorage.clear()
})
