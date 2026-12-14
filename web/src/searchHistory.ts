/**
 * A search's recent queries, kept in this browser for one member and one search (chats, games): the last five,
 * newest first, each with when it was searched. A café device is shared, so the key carries the member's id and
 * one member never sees another's searches.
 */
export type SearchHistoryEntry = { query: string; at: string }

export const SEARCH_HISTORY_LIMIT = 5

const PREFIX = 'planb_search_history'

export function searchHistoryKey(scope: string, userId: string) {
  return `${PREFIX}:${scope}:${userId}`
}

export function readSearchHistory(key: string): SearchHistoryEntry[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(kept)) return []
    return kept
      .filter(
        (e): e is SearchHistoryEntry =>
          Boolean(e) && typeof e.query === 'string' && e.query.trim() !== '' && typeof e.at === 'string',
      )
      .slice(0, SEARCH_HISTORY_LIMIT)
  } catch {
    // Storage blocked (private mode) or a damaged value: no history, and the search still works.
    return []
  }
}

/**
 * Puts `query` first with the time now. The same query searched again moves up rather than appearing twice;
 * `replacing` (the query this same search already saved, which the person has since typed on from or
 * shortened) is taken out, so one search leaves one entry, not one per pause in the typing.
 */
export function rememberSearch(key: string, query: string, replacing?: string): SearchHistoryEntry[] {
  const q = query.trim()
  const next = [
    { query: q, at: new Date().toISOString() },
    ...readSearchHistory(key).filter((e) => e.query !== q && e.query !== replacing),
  ].slice(0, SEARCH_HISTORY_LIMIT)
  try {
    localStorage.setItem(key, JSON.stringify(next))
  } catch {
    // Not kept this time; the search itself is unaffected.
  }
  return next
}

/** When a query was searched: «۳ آذر ۱۴۰۵، ساعت ۱۲:۵۸» (words between the two numbers, so right-to-left text
 * cannot run the year into the time). */
export function formatSearchedAt(iso: string) {
  const at = new Date(iso)
  const day = at.toLocaleDateString('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' })
  const time = at.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false })
  return `${day}، ساعت ${time}`
}
