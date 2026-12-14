import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import {
  clearUserToken,
  fetchFunPeople,
  fetchFunTurns,
  fetchMe,
  fetchSocialThreads,
  getUserToken,
  keptAnswer,
  logoutUser,
} from '../api'
import CommunityAppBar from '../components/CommunityAppBar'
import PresenceAvatar from '../components/PresenceAvatar'
import TopSearch from '../components/TopSearch'
import SearchEmpty from '../components/SearchEmpty'
import GameArt from '../components/GameArt'
import { COMPUTER_AVATAR } from '../botLevels'
import { GAMES, isGameKind } from '../games'
import { usePresenceLookup, useThreadEvents } from '../realtime'
import type { FunPerson, FunTurn } from '../api'
import type { SoloGameKind, User } from '../types'
import { useShowMore } from '../usePaging'
import { formatLastSeen } from '../utils'
import { searchHistoryKey } from '../searchHistory'

/** The computer's picture, as the server gives it (bot.js): a robot on the accent orange. */

/** The one-player games, after the others on the games page: each opens straight away. */
const SOLO_GAMES: { kind: SoloGameKind; name: string; blurb: string }[] = [
  { kind: 'balance', name: 'تعادل', blurb: 'تک‌نفره؛ گوشی را کج کن، فنجان نیفتد' },
  { kind: 'tightrope', name: 'طناب‌باز', blurb: 'تک‌نفره؛ گوشی را کج کن، طناب‌باز نیفتد' },
  { kind: 'holes', name: 'توپ و چاله', blurb: 'تک‌نفره؛ توپ را به چالهٔ پرچم‌دار برسان' },
  { kind: 'sniper', name: 'تک‌تیرانداز', blurb: 'تک‌نفره؛ با دوربین بزن، هدشات بگیر' },
]

/**
 * The games page: first the games, as cards two to a row; then, for the game picked, everyone to play it with.
 * Only someone online can be picked (a game needs both). Picking them opens the chat with that game's board up.
 * The game picked is in the address (?game=…), so the back button returns to the cards.
 */
export default function FunPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const picked = isGameKind(searchParams.get('game')) ? GAMES.find((g) => g.kind === searchParams.get('game')) : null
  // What an earlier tab already read is used for the first render, so coming back to this tab shows it at once
  // instead of "loading" again.
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))
  // Every member except me and anyone a block keeps apart from me (the server decides), skill profile or not.
  const [everyone, setEveryone] = useState<FunPerson[]>(() => keptAnswer<{ people: FunPerson[] }>('funPeople')?.people ?? [])
  // The computer, to play against when nobody else is around (server/bot.js); first in the list of people.
  const [computerId, setComputerId] = useState<string | null>(() => keptAnswer<{ computerId?: string }>('funPeople')?.computerId ?? null)
  const [loading, setLoading] = useState(() => !keptAnswer('funPeople'))
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')

  const [turnPeerIds, setTurnPeerIds] = useState<Set<string>>(() => new Set())
  // Every game waiting for my move, with whom (product owner, 2026-11-24): a card each above the games.
  const [myTurns, setMyTurns] = useState<FunTurn[]>([])

  const loadTurns = useCallback(() => {
    fetchSocialThreads()
      .then((data) =>
        setTurnPeerIds(new Set(data.threads.filter((t) => t.dozTurn).map((t) => t.peer.id))),
      )
      .catch(() => undefined)
    fetchFunTurns()
      .then((data) => setMyTurns(data.turns))
      .catch(() => undefined)
  }, [])

  // A game can only be asked of someone who is online. `presence.version` changes when anyone comes or goes,
  // which also changes whose turn counts (a game with an offline person cannot be played now).
  const presence = usePresenceLookup()
  useEffect(() => {
    if (user) loadTurns()
  }, [user, loadTurns, presence.version])

  useThreadEvents(() => {
    if (user) loadTurns()
  })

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
    if (!keptAnswer('funPeople')) setLoading(true)
    fetchFunPeople()
      .then((data) => {
        setEveryone(data.people)
        setComputerId(data.computerId ?? null)
        setError('')
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'بارگذاری افراد ناموفق بود'))
      .finally(() => setLoading(false))
  }, [user])

  // Only those online can be played with, so only they are listed (product owner, 2026-11-24): waiting for my
  // move first, then by name. Those offline are counted under the list, with the pictures of the three here most
  // recently. Unknown (the live connection is down) is not offline: they stay listed, the server still decides.
  const { people, offline } = useMemo(() => {
    if (!user) return { people: [], offline: [] }
    const q = query.trim()
    const all = everyone
      .filter((p) => !q || p.name.includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'fa'))
    const isOff = (p: FunPerson) => presence.isOnline(p.userId) === false
    const seen = (p: FunPerson) => presence.lastSeenAt(p.userId) || p.lastSeenAt || ''
    return {
      // The sort is stable, so ties keep the names' order.
      people: all.filter((p) => !isOff(p)).sort((a, b) => Number(turnPeerIds.has(b.userId)) - Number(turnPeerIds.has(a.userId))),
      // The most recently here first, and those never seen last.
      offline: all.filter(isOff).sort((a, b) => seen(b).localeCompare(seen(a))),
    }
    // `presence.isOnline` reads the live set; `presence.version` is what changes when that set does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [everyone, user, query, turnPeerIds, presence.version])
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

  // The games waiting for my move, gathered by who they are with, in the order the first of each came.
  const turnsByPeer: { peer: FunTurn['peer']; turns: FunTurn[] }[] = []
  for (const turn of myTurns) {
    const group = turnsByPeer.find((g) => g.peer.id === turn.peer.id)
    if (group) group.turns.push(turn)
    else turnsByPeer.push({ peer: turn.peer, turns: [turn] })
  }

  return (
    <div className="skills-page has-appbar fun-page">
      <CommunityAppBar
        user={user}
        onLogout={async () => {
          await logoutUser()
          setUser(null)
        }}
        onUserChange={setUser}
      />

      {picked && (
        <TopSearch
          value={query}
          onChange={setQuery}
          placeholder="جستجوی اسم…"
          label="جستجوی نفر"
          historyKey={searchHistoryKey('players', user.id)}
          found={query.trim() && people.length > 0 ? query.trim() : ''}
        />
      )}

      <div className={`app-shell skills-body${picked ? ' top-search-body' : ''}`}>
        {!picked ? (
          <>
            {myTurns.length > 0 && (
              <section className="fun-turns" aria-label="بازی‌هایی که نوبت توست">
                {turnsByPeer.map(({ peer, turns }) => (
                  // One card for each person (product owner, 2026-11-29), however many games with them wait for my
                  // move: who it is, then a button for each of those games, straight to its board.
                  <div key={peer.id} className="fun-turn">
                    <PresenceAvatar userId={peer.id} avatar={peer.avatar} size="md" />
                    <span className="fun-turn-text">
                      <span className="fun-turn-kicker">
                        {turns.length > 1 ? `نوبت توست · ${turns.length.toLocaleString('fa-IR')} بازی` : 'نوبت توست'}
                      </span>
                      <strong>{peer.name}</strong>
                    </span>
                    <div className="fun-turn-games">
                      {turns.map((turn) => (
                        <button
                          key={turn.gameId}
                          type="button"
                          className="fun-turn-game"
                          onClick={() => navigate(`/play/${peer.id}/${turn.kind}`, { state: { back: '/fun' } })}
                        >
                          <GameArt kind={turn.kind} />
                          <span>{turn.gameName}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
            <h1 className="fun-title">یک بازی انتخاب کن</h1>
            <div className="fun-games">
              {GAMES.map((g) => (
                <button key={g.kind} type="button" className="fun-game" title={g.blurb} onClick={() => setSearchParams({ game: g.kind })}>
                  <GameArt kind={g.kind} />
                  <strong>{g.name}</strong>
                </button>
              ))}
              {/* One player, so no one to pick: straight to the game (product owner, 2026-11-25). */}
              {SOLO_GAMES.map((g) => (
                <button key={g.kind} type="button" className="fun-game" title={g.blurb} onClick={() => navigate(`/fun/${g.kind}`)}>
                  <GameArt kind={g.kind} />
                  <span className="fun-game-tag">تک‌نفره</span>
                  <strong>{g.name}</strong>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
        <div className="fun-picked">
          <button type="button" className="fun-picked-back" onClick={() => setSearchParams({})} aria-label="بازگشت به بازی‌ها">
            <GameArt kind={picked.kind} />
          </button>
          <div>
            <strong>{picked.name}</strong>
            <span>با چه کسی بازی می‌کنی؟</span>
          </div>
          <button type="button" className="fun-picked-change" onClick={() => setSearchParams({})}>
            تغییر بازی
          </button>
        </div>
        {error && <p className="error-text">{error}</p>}
        {loading ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : people.length + offline.length === 0 && query.trim() ? (
          <SearchEmpty query={query} hint="اسم را جور دیگری بنویس، یا بخشی از آن را." />
        ) : people.length + offline.length === 0 && !computerId ? (
          <p className="empty">کسی برای بازی پیدا نشد.</p>
        ) : (
          <div className="social-thread-list fun-people">
            {computerId && !query.trim() && (
              <>
                <button
                  type="button"
                  className="social-thread-item fun-person fun-computer"
                  onClick={() => navigate(`/play/${computerId}/${picked.kind}`, { state: { back: `/fun?game=${picked.kind}` } })}
                >
                  <PresenceAvatar userId={computerId} avatar={COMPUTER_AVATAR} size="lg" />
                  <div className="social-thread-main">
                    <div className="social-thread-top">
                      <strong>کامپیوتر</strong>
                      <span className="fun-person-cta">بازی</span>
                    </div>
                    <div className="social-thread-bottom">
                      {/* How hard it plays is asked on the game's own page, before a game starts (GamePage). */}
                      <p className="social-thread-preview">همیشه آماده</p>
                    </div>
                  </div>
                </button>
              </>
            )}
            {shownPeople.map((person) => {
              const seenAt = presence.lastSeenAt(person.userId) || person.lastSeenAt
              return (
                // Laid out as a row of the chat list: large avatar, the name with the action on its line, and
                // whether they are online under it.
                <button
                  key={person.userId}
                  type="button"
                  className="social-thread-item fun-person"
                  onClick={() => navigate(`/play/${person.userId}/${picked.kind}`, { state: { back: `/fun?game=${picked.kind}` } })}
                >
                  <PresenceAvatar userId={person.userId} avatar={person.avatar} size="lg" />
                  <div className="social-thread-main">
                    <div className="social-thread-top">
                      <strong>{person.name}</strong>
                      {turnPeerIds.has(person.userId) ? (
                        <span className="fun-person-cta my-turn">نوبت تو</span>
                      ) : (
                        <span className="fun-person-cta">بازی</span>
                      )}
                    </div>
                    {/* When they were last here, as a chat shows it: online now, or when last seen. Both follow the
                        live connection: someone who leaves while the list is open shows the moment they left. "Online"
                        only when the connection says so; while it is down, the last visit known is shown. */}
                    {(presence.isOnline(person.userId) === true || seenAt) && (
                      <div className="social-thread-bottom">
                        {presence.isOnline(person.userId) === true ? (
                          <p className="social-thread-preview fun-online">آنلاین</p>
                        ) : (
                          <p className="social-thread-preview">{formatLastSeen(seenAt as string)}</p>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
            {morePeople && <div ref={endPeople} className="list-end" aria-hidden />}
            {people.length === 0 && <p className="empty fun-none-online">الان کسی آنلاین نیست؛ با کامپیوتر بازی کن.</p>}
            {/* Those offline, counted at the end with the three here most recently; listed rows are only for
                someone a game can be asked of now. */}
            {offline.length > 0 && !morePeople && (
              <div className="fun-offline" aria-label={`${offline.length.toLocaleString('fa-IR')} نفر دیگر آفلاین‌اند`}>
                <span className="fun-offline-faces" aria-hidden>
                  {offline.slice(0, 3).map((p) => (
                    <PresenceAvatar key={p.userId} userId={p.userId} avatar={p.avatar} size="sm" />
                  ))}
                </span>
                <span>
                  {people.length > 0 ? `${offline.length.toLocaleString('fa-IR')} نفر دیگر` : `${offline.length.toLocaleString('fa-IR')} نفر`}{' '}
                  آفلاین‌اند
                </span>
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  )
}
