import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import {
  clearUserToken,
  fetchFunPeople,
  fetchMe,
  getUserToken,
  keptAnswer,
  logoutUser,
} from '../api'
import type { FunPerson } from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import PresenceAvatar from '../components/PresenceAvatar'
import { BackButton } from '../components/RoundButton'
import { usePresenceLookup } from '../realtime'
import type { User } from '../types'
import { useShowMore } from '../usePaging'
import { formatLastSeen } from '../utils'

/**
 * A new message: everyone to write to (every member but me and anyone a block keeps apart from me, the same list
 * as the games page), each with whether they are online or when they were last here (product owner,
 * 2026-11-23: no skills here). Someone offline can still be written to; they read it when they come back.
 */
export default function SocialNewChatPage() {
  const navigate = useNavigate()
  const [user, setUser] = useState<User | null>(null)
  const [authChecking, setAuthChecking] = useState(true)
  const [everyone, setEveryone] = useState<FunPerson[]>(() => keptAnswer<{ people: FunPerson[] }>('funPeople')?.people ?? [])
  const [loading, setLoading] = useState(() => !keptAnswer('funPeople'))
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const presence = usePresenceLookup()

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

  useEffect(() => {
    if (!user) return
    fetchFunPeople()
      .then((data) => {
        setEveryone(data.people)
        setError('')
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'بارگذاری افراد ناموفق بود'))
      .finally(() => setLoading(false))
  }, [user])

  // Online first, by name; then everyone else by when they were last here, the most recent first, and those never
  // seen last. `presence.version` changes when anyone comes or goes.
  const people = useMemo(() => {
    const q = query.trim()
    const all = everyone.filter((p) => !q || p.name.includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'fa'))
    const online = (p: FunPerson) => presence.isOnline(p.userId) === true
    const seen = (p: FunPerson) => presence.lastSeenAt(p.userId) || p.lastSeenAt || ''
    return all.sort((a, b) => Number(online(b)) - Number(online(a)) || (online(a) ? 0 : seen(b).localeCompare(seen(a))))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyone, query, presence.version])
  // Shown a page at a time; the next rows join as the reader nears the end of the list.
  const { shown: shownPeople, hasMore: morePeople, endRef: endPeople } = useShowMore(people, query)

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
    <div className="skills-page has-appbar">
      <CommunityAppBar
        user={user}
        onLogout={async () => {
          await logoutUser()
          setUser(null)
        }}
        onUserChange={setUser}
      />

      <header className="social-new-head">
        <div>
          <h1>پیام جدید</h1>
          <p>با چه کسی گفتگو می‌کنی؟</p>
        </div>
        <BackButton label="بازگشت به گفتگوها" onClick={() => navigate('/social')} />
      </header>

      <div className="app-shell skills-body">
        <input
          className="skill-input social-new-search"
          placeholder="جستجوی نام…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {error && <p className="error-text">{error}</p>}

        {loading ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : people.length === 0 ? (
          <div className="skill-empty" role="status">
            <p>
              {query.trim()
                ? 'کسی با این جستجو پیدا نشد.'
                : 'هنوز عضو دیگری نیست.'}
            </p>
          </div>
        ) : (
          <div className="social-people-grid">
            {shownPeople.map((person) => {
              // Online only when the live connection says so; otherwise when they were last here, if known
              // (from the connection when they left during this visit, else as the server last saw them).
              const online = presence.isOnline(person.userId) === true
              const seenAt = presence.lastSeenAt(person.userId) || person.lastSeenAt
              return (
                <button
                  key={person.userId}
                  type="button"
                  className="social-person-card"
                  onClick={() => navigate(`/social/${person.userId}`)}
                >
                  <PresenceAvatar userId={person.userId} avatar={person.avatar} />
                  <strong>{person.name}</strong>
                  <span className={`social-person-presence${online ? ' online' : ''}`}>
                    {online ? 'آنلاین' : seenAt ? formatLastSeen(seenAt) : 'آفلاین'}
                  </span>
                </button>
              )
            })}
            {morePeople && <div ref={endPeople} className="list-end" aria-hidden />}
          </div>
        )}
      </div>
    </div>
  )
}
