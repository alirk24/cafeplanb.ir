import { useCallback, useEffect, useRef, useState } from 'react'

/** How many rows a list shows at a time; the next ones join as the reader reaches the end. */
export const LIST_PAGE_SIZE = 50

/** The end of a list counts as reached this far before it is actually on screen, so the next rows are ready. */
const NEAR_MARGIN = '600px 0px'

/**
 * Calls `onNear` when the element given to the returned ref comes near the screen; `null` turns it off (nothing
 * more to load, or a load is already on its way). `round` changes whenever rows were added: the watch starts
 * again then, so a page that left the end still in view asks for the one after it too.
 */
export function useNearScreen(onNear: (() => void) | null, round: unknown) {
  const [element, setElement] = useState<Element | null>(null)
  const latest = useRef(onNear)
  useEffect(() => {
    latest.current = onNear
  }, [onNear])
  const active = onNear !== null
  useEffect(() => {
    if (!element || !active) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) latest.current?.()
      },
      { rootMargin: NEAR_MARGIN },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, active, round])
  return setElement
}

/**
 * A long list already in hand, shown a page at a time: the first LIST_PAGE_SIZE rows, and the next page each
 * time the element given to `endRef` (placed after the rows) nears the screen. A new `resetKey` (a different
 * search or filter) starts again from the first page.
 */
export function useShowMore<T>(items: T[], resetKey: unknown = null) {
  const [state, setState] = useState({ key: resetKey, count: LIST_PAGE_SIZE })
  // Reset during render rather than in an effect, so the long list is never drawn whole for one frame.
  let count = state.count
  if (!Object.is(state.key, resetKey)) {
    count = LIST_PAGE_SIZE
    setState({ key: resetKey, count })
  }
  const hasMore = items.length > count
  const endRef = useNearScreen(
    hasMore ? () => setState((s) => ({ ...s, count: s.count + LIST_PAGE_SIZE })) : null,
    count,
  )
  return { shown: hasMore ? items.slice(0, count) : items, hasMore, endRef }
}

/** One page of a list as the server sends it. */
export type ListPage<T, Meta = undefined> = { items: T[]; hasMore: boolean; meta?: Meta }

/**
 * A list the server sends a page at a time: the first LIST_PAGE_SIZE rows, then the next page each time the
 * element given to `endRef` (placed after the rows) nears the screen. `read(offset, count)` reads one page; a
 * new `read` (another filter) starts again from its first page. `reload` re-reads every row already on screen
 * at once, for a refresh after a change. `keyOf` tells rows apart, so a row that moved while the next page was
 * on its way is not shown twice.
 */
export function usePagedList<T, Meta = undefined>(read: (offset: number, count: number) => Promise<ListPage<T, Meta>>, keyOf: (item: T) => string) {
  const [meta, setMeta] = useState<Meta>()
  const [items, setItems] = useState<T[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  // A read that started before a newer one (another filter, a refresh) must not overwrite it.
  const gen = useRef(0)
  const shown = useRef(LIST_PAGE_SIZE)
  useEffect(() => {
    shown.current = Math.max(LIST_PAGE_SIZE, items.length)
  }, [items.length])

  const reload = useCallback(async () => {
    const g = ++gen.current
    try {
      const page = await read(0, shown.current)
      if (g !== gen.current) return
      setItems(page.items)
      setMeta(page.meta)
      setHasMore(page.hasMore)
      setError('')
    } catch (e) {
      if (g !== gen.current) return
      setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود')
    } finally {
      if (g === gen.current) setLoading(false)
    }
  }, [read])

  // Another filter shows "loading" at once, not the last filter's rows; set during render, not in an effect.
  const [readFor, setReadFor] = useState(() => read)
  if (readFor !== read) {
    setReadFor(() => read)
    setLoading(true)
  }
  useEffect(() => {
    shown.current = LIST_PAGE_SIZE
    reload()
  }, [reload])

  const loadMore = useCallback(async () => {
    const g = gen.current
    setLoadingMore(true)
    try {
      const page = await read(items.length, LIST_PAGE_SIZE)
      if (g !== gen.current) return
      setItems((prev) => {
        const known = new Set(prev.map(keyOf))
        return [...prev, ...page.items.filter((item) => !known.has(keyOf(item)))]
      })
      setMeta(page.meta)
      setHasMore(page.hasMore)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود')
    } finally {
      setLoadingMore(false)
    }
  }, [read, items.length, keyOf])
  const endRef = useNearScreen(hasMore && !loadingMore ? loadMore : null, items.length)

  return { items, setItems, meta: loading ? undefined : meta, hasMore, loading, error, setError, reload, endRef }
}
