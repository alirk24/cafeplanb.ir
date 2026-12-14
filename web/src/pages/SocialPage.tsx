import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import {
  clearUserToken,
  fetchChatList,
  fetchMe,
  fetchSocialThreadsPage,
  forgetAnswers,
  getUserToken,
  keptAnswer,
  logoutUser,
  THREADS_PAGE_SIZE,
} from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import ThreadMenu from '../components/ThreadMenu'
import TopSearch from '../components/TopSearch'
import SearchEmpty from '../components/SearchEmpty'
import PresenceAvatar from '../components/PresenceAvatar'
import { useThreadEvents } from '../realtime'
import type { SocialThread, User } from '../types'
import { readDrafts } from '../drafts'
import { useHold } from '../useHold'
import { formatListTime } from '../utils'
import { useNearScreen } from '../usePaging'
import { forgetShown, recallShown, rememberShown } from '../shownSnapshots'
import { searchHistoryKey } from '../searchHistory'

/** How long a chat has to be held before its actions open, and how far the finger may drift meanwhile. */

/** The lit row sits on a card that reaches about 9px past the row; the options start this far under the row. */
const ROW_MENU_GAP_PX = 22

/** The search waits for typing to pause this long before asking the server. */
const SEARCH_PAUSE_MS = 250

/** What the chat list last showed (without a search), so coming back to it draws at once. */
type ChatListSnapshot = { threads: SocialThread[]; hasMore: boolean; chatCount: number; canPinMore: boolean }
const LIST_SNAPSHOT = 'chatList'
/**
 * A search that found chats is kept (with the other snapshots: in memory, for the visit, dropped on sign-in or
 * out), so searching it again shows them at once while the server is asked again behind them (product owner,
 * 2026-11-24). One that found nothing is not kept.
 */
const searchSnapshot = (query: string) => `chatSearch:${query}`
/** Where the list was scrolled to. A chat scrolls the same window, so coming back from one would otherwise
 *  land wherever the chat was; the list keeps its own place instead. */
const LIST_SCROLL = 'chatListScroll'

export default function SocialPage() {
  const navigate = useNavigate()
  // What an earlier tab already read is used for the first render, so coming back to this tab shows it at once
  // instead of "loading" again.
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))
  // The chats on screen: the first page, then one more each time the reader nears the end of the list.
  // Drawn first from the list's snapshot, or else from a whole list another tab has read; the server's answer
  // follows either way.
  const [snapshot] = useState(() => {
    const own = recallShown<ChatListSnapshot>(LIST_SNAPSHOT)
    if (own) return own
    const whole = keptAnswer<{ threads: SocialThread[]; canPinMore?: boolean }>('threads')
    if (!whole) return undefined
    return {
      threads: whole.threads.slice(0, THREADS_PAGE_SIZE),
      hasMore: whole.threads.length > THREADS_PAGE_SIZE,
      chatCount: whole.threads.length,
      canPinMore: whole.canPinMore !== false,
    }
  })
  const [threads, setThreads] = useState<SocialThread[]>(snapshot?.threads ?? [])
  const [hasMore, setHasMore] = useState(snapshot?.hasMore ?? false)
  const [chatCount, setChatCount] = useState(snapshot?.chatCount ?? 0)
  const [loadingMore, setLoadingMore] = useState(false)
  // A live update re-reads every chat already on screen at once, not only the first page.
  const shownCount = useRef(THREADS_PAGE_SIZE)
  useEffect(() => {
    shownCount.current = Math.max(THREADS_PAGE_SIZE, threads.length)
  }, [threads.length])
  // A read that started before a newer one (another search, a live update) must not overwrite it.
  const readGen = useRef(0)
  // Drafts live on this device. They are read when the list opens and again when the tab comes back to the
  // front or another tab changes them, so the list never shows a draft that was sent or cleared elsewhere.
  const [drafts, setDrafts] = useState(() => ({}) as ReturnType<typeof readDrafts>)
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    const refresh = () => setDrafts(readDrafts(userId))
    refresh()
    window.addEventListener('storage', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [userId])
  const [loading, setLoading] = useState(!snapshot)
  const [error, setError] = useState('')

  // `quiet` re-reads the list behind what is already on screen, for live updates.
  // Holding a chat (or right-clicking it) opens its actions: pin, mute, delete.
  const [actionsFor, setActionsFor] = useState<SocialThread | null>(null)
  // The row that was held: the actions menu is drawn around it.
  const [actionsAnchor, setActionsAnchor] = useState<HTMLElement | null>(null)
  const [canPinMore, setCanPinMore] = useState(snapshot?.canPinMore ?? true)
  // A hold that opened the actions must not also count as the tap that opens the chat.
  const hold = useHold()
  const [query, setQuery] = useState('')
  // The search is sent to the server (it looks through every chat, not only the pages on screen), once typing
  // pauses.
  const wanted = query.trim()
  const [searched, setSearched] = useState('')
  // The search the chats on screen answer ('' for the whole list). Until a new search's answer arrives the
  // previous one stays on screen, and must not count as the new one's results.
  const [listFor, setListFor] = useState('')
  useEffect(() => {
    // Nothing changed (the page opening, or the search just settled): the list is already on its way.
    if (wanted === searched) return
    // A search kept from before (or the whole list, when the field is emptied) is shown at once, without waiting
    // for the typing to pause; the server's answer follows it.
    const kept = recallShown<ChatListSnapshot>(wanted ? searchSnapshot(wanted) : LIST_SNAPSHOT)
    const t = window.setTimeout(
      () => {
        if (kept) {
          readGen.current += 1
          setThreads(kept.threads)
          setHasMore(kept.hasMore)
          setChatCount(kept.chatCount)
          setCanPinMore(kept.canPinMore)
          setListFor(wanted)
          setLoading(false)
        }
        setSearched(wanted)
      },
      kept ? 0 : SEARCH_PAUSE_MS,
    )
    return () => window.clearTimeout(t)
  }, [wanted, searched])

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet && !snapshot) setLoading(true)
      const gen = ++readGen.current
      try {
        // Without a search the list comes from what is kept (fetchChatList): switching back to this tab reads
        // nothing; a live event or a change of my own drops it, and then it is read again here.
        const data = searched
          ? await fetchSocialThreadsPage({ count: shownCount.current, query: searched })
          : await fetchChatList(shownCount.current)
        if (gen !== readGen.current) return
        setThreads(data.threads)
        setHasMore(data.hasMore)
        setChatCount(data.chatCount)
        setCanPinMore(data.canPinMore !== false)
        setListFor(searched)
        setError('')
        if (searched) {
          const answer = { threads: data.threads, hasMore: data.hasMore, chatCount: data.chatCount, canPinMore: data.canPinMore !== false }
          if (data.threads.length > 0) rememberShown(searchSnapshot(searched), answer satisfies ChatListSnapshot)
          else forgetShown(searchSnapshot(searched))
        }
      } catch (e) {
        if (gen !== readGen.current) return
        setError(e instanceof Error ? e.message : 'بارگذاری گفتگوها ناموفق بود')
      } finally {
        if (gen === readGen.current) setLoading(false)
      }
    },
    [searched, snapshot],
  )

  // The list as it stands without a search becomes its snapshot, for the next time this tab opens.
  useEffect(() => {
    if (loading || searched) return
    rememberShown(LIST_SNAPSHOT, { threads, hasMore, chatCount, canPinMore } satisfies ChatListSnapshot)
  }, [loading, searched, threads, hasMore, chatCount, canPinMore])

  const loadMore = useCallback(async () => {
    const gen = readGen.current
    setLoadingMore(true)
    try {
      const data = await fetchSocialThreadsPage({ offset: threads.length, query: searched })
      if (gen !== readGen.current) return
      // A chat that moved up meanwhile can arrive twice; it is kept where it already is.
      setThreads((prev) => [...prev, ...data.threads.filter((t) => !prev.some((p) => p.peer.id === t.peer.id))])
      setHasMore(data.hasMore)
      // The kept list holds fewer chats than are now on screen: the next time the tab opens it reads them all.
      if (!searched) forgetAnswers('threadsList')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری گفتگوها ناموفق بود')
    } finally {
      setLoadingMore(false)
    }
  }, [threads.length, searched])
  const endRef = useNearScreen(hasMore && !loadingMore ? loadMore : null, threads.length)

  useEffect(() => {
    const token = getUserToken()
    if (!token) {
      setAuthChecking(false)
      return
    }
    fetchMe()
      .then((data) => setUser(data.user))
      .catch(() => clearUserToken())
      .finally(() => setAuthChecking(false))
  }, [])

  // The list's own place: saved as it scrolls, and taken back before the list is first painted (or as soon as it
  // has loaded), never the place a chat left the window at.
  useEffect(() => {
    const save = () => rememberShown(LIST_SCROLL, window.scrollY)
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [])
  const placed = useRef(false)
  useLayoutEffect(() => {
    if (placed.current || loading) return
    placed.current = true
    window.scrollTo({ top: recallShown<number>(LIST_SCROLL) ?? 0, behavior: 'instant' })
  }, [loading])

  // A new search starts again from its first page.
  useEffect(() => {
    if (!user) return
    shownCount.current = THREADS_PAGE_SIZE
    load(true)
  }, [user, load])

  useThreadEvents(() => {
    if (user) load(true)
  })

  function openActions(thread: SocialThread, row: HTMLElement) {
    setActionsAnchor(row)
    setActionsFor(thread)
  }

  function closeActions() {
    // With a mouse the release lands on the menu, not the row, so the row's own tap never clears this.
    hold.reset()
    setActionsFor(null)
  }

  if (authChecking) {
    return (
      <div className="skills-page">
        <div className="app-shell">
          <p className="empty">در حال بررسی ورود…</p>
        </div>
      </div>
    )
  }

  if (!user) return <Navigate to="/skills" replace />

  return (
    <div className="skills-page has-appbar social-list-page">
      <CommunityAppBar
        user={user}
        onLogout={async () => {
          await logoutUser()
          setUser(null)
        }}
        onUserChange={setUser}
      />
      <TopSearch
        value={query}
        onChange={setQuery}
        placeholder="جستجوی گفتگو…"
        label="جستجوی گفتگو"
        historyKey={searchHistoryKey('chats', user.id)}
        found={!loading && listFor === wanted && threads.length > 0 ? listFor : ''}
      />

      <div className="app-shell skills-body top-search-body">
        {error && <p className="error-text">{error}</p>}
        {loading ? (
          <p className="empty">در حال بارگذاری گفتگوها…</p>
        ) : chatCount === 0 ? (
          <div className="skill-empty" role="status">
            {/* The skills page's empty picture, with people standing where its buildings are. */}
            <div className="skill-empty-visual" aria-hidden="true">
              <div className="skill-empty-ring" />
              <div className="skill-empty-ring delay" />
              <div className="skill-empty-city">
                <svg className="skill-empty-skyline" viewBox="0 0 160 56" fill="none">
                  <path d="M0 52h160" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <g fill="currentColor">
                    {/* Each figure: a round head over rounded shoulders, standing on the ground line. */}
                    <circle cx="22" cy="27" r="6" />
                    <path d="M11 52v-8a11 11 0 0 1 22 0v8z" />
                    <circle cx="52" cy="17" r="7" />
                    <path d="M39 52v-13a13 13 0 0 1 26 0v13z" />
                    <circle cx="82" cy="24" r="6.5" />
                    <path d="M70 52v-9a12 12 0 0 1 24 0v9z" />
                    <circle cx="110" cy="14" r="7" />
                    <path d="M97 52v-16a13 13 0 0 1 26 0v16z" />
                    <circle cx="139" cy="26" r="6" />
                    <path d="M128 52v-8a11 11 0 0 1 22 0v8z" />
                  </g>
                </svg>
                <svg className="skill-empty-search" viewBox="0 0 64 64" width="52" height="52" fill="none">
                  <circle cx="28" cy="28" r="14" stroke="currentColor" strokeWidth="4.5" />
                  <path d="M39 39 L52 52" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
                </svg>
              </div>
            </div>
            <p>هنوز گفتگویی نداری. برای هر کدام از اعضا می‌تونی پیام بفرستی.</p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/social/new')}>
              پیام جدید
            </button>
          </div>
        ) : listFor && threads.length === 0 ? (
          <SearchEmpty query={listFor} hint="اسم دیگری یا کلمه‌ای از آخرین پیام را امتحان کن." />
        ) : (
          <div className="social-thread-list">
            {threads.map((t) => {
              const unread = t.unread > 0
              // Something typed in this chat and not sent: shown in place of the latest message.
              const draft = drafts[t.peer.id]?.text
              return (
                <button
                  key={t.peer.id}
                  type="button"
                  className={`social-thread-item${unread ? ' unread' : ''}${t.muted ? ' muted' : ''}`}
                  onClick={() => {
                    if (hold.wasHeld()) return
                    navigate(`/social/${t.peer.id}`)
                  }}
                  // Hold (touch or mouse) for the chat's actions; scrolling or lifting early cancels the hold.
                  {...hold.handlers((row) => openActions(t, row))}
                >
                  <PresenceAvatar userId={t.peer.id} avatar={t.peer.avatar || null} size="lg" />
                  <div className="social-thread-main">
                    <div className="social-thread-top">
                      <strong>
                        {t.peer.name}
                        {t.muted && (
                          <span className="social-thread-mark" role="img" aria-label="بی‌صدا">
                            🔕
                          </span>
                        )}
                      </strong>
                      <span>
                        {t.pinnedAt && (
                          <span className="social-thread-mark" role="img" aria-label="سنجاق‌شده">
                            📌
                          </span>
                        )}
                        {formatListTime(t.updatedAt)}
                      </span>
                    </div>
                    <div className="social-thread-bottom">
                      <p className="social-thread-preview">
                        {draft ? (
                          <>
                            <span className="social-thread-draft">پیش‌نویس:</span> {draft}
                          </>
                        ) : (
                          t.preview
                        )}
                      </p>
                      {unread && (
                        <span
                          className="social-thread-dot"
                          role="img"
                          aria-label={`${t.unread.toLocaleString('fa-IR')} پیام خوانده‌نشده`}
                        />
                      )}
                    </div>
                  </div>
                </button>
              )
            })}
            {hasMore && <div ref={endRef} className="list-end" aria-hidden />}
          </div>
        )}
      </div>

      {/* The chat's actions open like a message's: the list dims, the held row stays lit, the options sit under it. */}
      {actionsFor && actionsAnchor && (
        <ThreadMenu
          peer={actionsFor.peer}
          pinned={Boolean(actionsFor.pinnedAt)}
          muted={Boolean(actionsFor.muted)}
          canPinMore={canPinMore}
          anchor={actionsAnchor}
          gap={ROW_MENU_GAP_PX}
          onClose={closeActions}
          onError={setError}
          onDone={() => {
            closeActions()
            // Re-read, so the order and the marks are the server's.
            load(true)
          }}
        />
      )}
    </div>
  )
}
