import { useEffect, useRef, useState } from 'react'
import { ApiError, searchSocialThread, type ChatSearchHit } from '../api'
import { formatSearchedAt } from '../searchHistory'
import SearchEmpty from './SearchEmpty'

type Props = {
  peerId: string
  peerName: string
  myUserId: string
  /** The search is put away. */
  onClose: () => void
  /** A result was chosen: the chat goes to that message. */
  onPick: (messageId: string) => void
}

/** The server is asked once typing pauses this long. */
const SEARCH_PAUSE_MS = 250
/** Text shown before the match in a result, so the match itself is in view. */
const LEAD_CHARS = 24

/**
 * Searching inside a chat (product owner, 2026-11-24): a field in place of the chat's top row and, under it, the
 * messages that hold what is typed, newest first. Every search asks the server again; nothing is kept, not the
 * results and not what was searched.
 */
export default function ChatSearch({ peerId, peerName, myUserId, onClose, onPick }: Props) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<ChatSearchHit[]>([])
  // The query `hits` answer; while it differs from what is typed, a newer answer is on its way.
  const [answered, setAnswered] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    field.current?.focus()
  }, [])

  const wanted = query.trim()
  useEffect(() => {
    if (!wanted) return
    // A newer search cancels the one before, so an older answer can never replace a newer one.
    const abort = new AbortController()
    const t = window.setTimeout(async () => {
      try {
        const data = await searchSocialThread(peerId, wanted, abort.signal)
        setHits(data.messages)
        setAnswered(wanted)
        setError('')
      } catch (e) {
        if (abort.signal.aborted) return
        setError(e instanceof ApiError || e instanceof Error ? e.message : 'جستجو ناموفق بود')
      }
    }, SEARCH_PAUSE_MS)
    return () => {
      window.clearTimeout(t)
      abort.abort()
    }
  }, [peerId, wanted])

  const showing = wanted !== '' && answered === wanted

  return (
    <div className="chat-search">
      <form
        className="chat-search-bar"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          field.current?.blur()
        }}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <circle cx="10.8" cy="10.8" r="5.8" />
          <path d="M15.2 15.2L19.5 19.5" strokeLinecap="round" />
        </svg>
        <input
          ref={field}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`جستجو در گفتگو با ${peerName}…`}
          aria-label={`جستجو در گفتگو با ${peerName}`}
        />
        <button type="button" className="chat-search-close" aria-label="بستن جستجو" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
            <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" strokeLinecap="round" />
          </svg>
        </button>
      </form>
      {wanted && (
        <div className="chat-search-results" aria-live="polite">
          {error ? (
            <p className="error-text">{error}</p>
          ) : !showing ? (
            <p className="empty">در حال جستجو…</p>
          ) : hits.length === 0 ? (
            <SearchEmpty query={wanted} hint="کلمهٔ دیگری از پیام‌ها را امتحان کن." />
          ) : (
            <ul>
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button type="button" onClick={() => onPick(hit.id)}>
                    <span className="chat-search-meta">
                      <strong>{hit.fromUserId === myUserId ? 'تو' : peerName}</strong>
                      <time dateTime={hit.createdAt}>{formatSearchedAt(hit.createdAt)}</time>
                    </span>
                    <span className="chat-search-text">
                      {hit.type === 'file' && '📎 '}
                      <Snippet text={(hit.type === 'file' ? hit.file?.name : hit.text) || ''} match={wanted} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** The part of `text` around its first `match`, the match marked. */
function Snippet({ text, match }: { text: string; match: string }) {
  const at = text.toLowerCase().indexOf(match.toLowerCase())
  if (at < 0) return <>{text}</>
  const from = Math.max(0, at - LEAD_CHARS)
  return (
    <>
      {from > 0 && '…'}
      {text.slice(from, at)}
      <mark>{text.slice(at, at + match.length)}</mark>
      {text.slice(at + match.length)}
    </>
  )
}
