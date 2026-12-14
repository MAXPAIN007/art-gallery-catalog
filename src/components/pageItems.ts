export type PageItem = number | 'gap-start' | 'gap-end'

/** 1 … 4 5 6 … 199: first, last and the current page with one neighbour each side. */
export function pageItems(page: number, pages: number): PageItem[] {
  const wanted = new Set([1, pages, page - 1, page, page + 1])
  const numbers = [...wanted].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b)
  const items: PageItem[] = []
  numbers.forEach((n, i) => {
    const prev = numbers[i - 1]
    if (prev !== undefined && n - prev === 2) items.push(prev + 1) // a one-page gap is shown, not hidden
    else if (prev !== undefined && n - prev > 2) items.push(i === numbers.length - 1 ? 'gap-end' : 'gap-start')
    items.push(n)
  })
  return items
}
