import { useEffect, useRef, useState } from 'react'
import { formatSearchedAt, readSearchHistory, rememberSearch, type SearchHistoryEntry } from '../searchHistory'

type Props = {
  value: string
  onChange: (value: string) => void
  placeholder: string
  /** What a screen reader calls the search, e.g. "جستجوی نفر". */
  label: string
  /** Where this search keeps its recent queries (`searchHistoryKey`); without it the search keeps none. */
  historyKey?: string
  /**
   * The query whose results are on screen, when it found something; '' otherwise. Only such a query joins the
   * recent searches (product owner, 2026-11-24): a search that found nothing is not kept.
   */
  found: string
}

/** A query counts as searched once its results have stayed on screen this long (or on Enter, or on leaving the
 * page with them). */
const SETTLED_MS = 1200

/**
 * A page's search: a round button fixed at the top of the screen, where a chat has its options button. Tapping
 * it opens it out into a field that runs to the same distance from the other side; closing it, or leaving it
 * empty, folds it back into the button. While the open field is empty it lists the last five searches that found
 * something, with their dates; tapping one searches it again.
 */
export default function TopSearch({ value, onChange, placeholder, label, historyKey, found }: Props) {
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const [history, setHistory] = useState<SearchHistoryEntry[]>(() => (historyKey ? readSearchHistory(historyKey) : []))
  // What this opening of the search has saved so far. Typing on from it (or back over it) replaces that entry,
  // so a search typed with pauses leaves one entry, not "س", "سا", "سار".
  const savedThisTime = useRef('')

  useEffect(() => {
    setHistory(historyKey ? readSearchHistory(historyKey) : [])
  }, [historyKey])

  // The field only exists for the keyboard once it is open, so it is focused after that render, not in the tap.
  useEffect(() => {
    if (open) field.current?.focus()
    else savedThisTime.current = ''
  }, [open])

  // What has results right now, for the moments that save outside a render (Enter, leaving the page).
  const foundRef = useRef(found)
  useEffect(() => {
    foundRef.current = found
  }, [found])

  function remember(query: string) {
    const q = query.trim()
    if (!historyKey || !q || q !== foundRef.current) return
    const previous = savedThisTime.current
    const sameSearch = previous && (q.startsWith(previous) || previous.startsWith(q))
    setHistory(rememberSearch(historyKey, q, sameSearch ? previous : undefined))
    savedThisTime.current = q
  }

  // Saved once the typing rests with results on screen.
  useEffect(() => {
    if (!historyKey || !value.trim() || value.trim() !== found) return
    const t = window.setTimeout(() => remember(value), SETTLED_MS)
    return () => window.clearTimeout(t)
    // `remember` reads only refs and the key; the value and its results are what restart the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, found, historyKey])

  // Opening a result leaves the page before the typing has rested: what was searched is saved on the way out.
  const latest = useRef({ value, remember })
  latest.current = { value, remember }
  useEffect(() => () => latest.current.remember(latest.current.value), [])

  const showHistory = open && Boolean(historyKey) && !value.trim() && history.length > 0

  return (
    <div className={`top-search${open ? ' open' : ''}`}>
      <form
        className="top-search-pill"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          remember(value)
          field.current?.blur()
        }}
      >
        <button
          type="button"
          className="top-search-icon"
          aria-label={label}
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <circle cx="10.8" cy="10.8" r="5.8" />
            <path d="M15.2 15.2L19.5 19.5" strokeLinecap="round" />
          </svg>
        </button>
        <input
          ref={field}
          placeholder={placeholder}
          aria-label={label}
          value={value}
          tabIndex={open ? 0 : -1}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (!value.trim()) setOpen(false)
          }}
        />
        <button
          type="button"
          className="top-search-close"
          aria-label="بستن جستجو"
          tabIndex={open ? 0 : -1}
          onClick={() => {
            onChange('')
            setOpen(false)
          }}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
            <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" strokeLinecap="round" />
          </svg>
        </button>
      </form>
      {showHistory && (
        // Pressing a row must not take the focus from the field: an empty field that loses it folds the search
        // (and this list) away before the tap lands.
        <div
          className="top-search-history"
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
        >
          <p className="top-search-history-title" id="top-search-history-title">
            جستجوهای اخیر
          </p>
          <ul aria-labelledby="top-search-history-title">
            {history.map((entry) => (
              <li key={entry.query}>
                <button
                  type="button"
                  // Searched again; it moves up (with the time now) once its results are on screen.
                  onClick={() => onChange(entry.query)}
                >
                  <span className="top-search-history-query">{entry.query}</span>
                  <time dateTime={entry.at}>{formatSearchedAt(entry.at)}</time>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
