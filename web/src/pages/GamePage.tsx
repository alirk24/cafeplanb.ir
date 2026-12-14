import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { clearUserToken, fetchMe, fetchSocialThread, getUserToken, setBotLevel } from '../api'
import { GAMES, isGameKind } from '../games'
import { BOT_LEVELS, COMPUTER_AVATAR, botLevelLabel } from '../botLevels'
import { usePresence, useRealtimeConnected, useThreadEvents } from '../realtime'
import { formatLastSeen } from '../utils'
import GameBar from '../components/GameBar'
import GameArt from '../components/GameArt'
import PresenceAvatar from '../components/PresenceAvatar'
import SoundToggle from '../components/SoundToggle'
import DozGame, { type DozScore } from '../components/DozGame'
import LaddersGame from '../components/LaddersGame'
import Connect4Game from '../components/Connect4Game'
import RpsGame from '../components/RpsGame'
import DotsGame from '../components/DotsGame'
import SumoGame from '../components/SumoGame'
import SoccerGame from '../components/SoccerGame'
import PoolGame from '../components/PoolGame'
import BattleGame from '../components/BattleGame'
import TanksGame from '../components/TanksGame'
import BackgammonGame from '../components/BackgammonGame'
import ChessGame from '../components/ChessGame'
import CheckersGame from '../components/CheckersGame'
import SiegeGame from '../components/SiegeGame'
import type {
  BackgammonGame as BackgammonState,
  BattleGame as BattleState,
  BotLevel,
  ChatGame,
  CheckersGame as CheckersState,
  SiegeGame as SiegeState,
  ChessGame as ChessState,
  Connect4Game as Connect4State,
  DotsGame as DotsState,
  DozGame as DozGameState,
  GameKind,
  LaddersGame as LaddersState,
  PoolGame as PoolState,
  RpsGame as RpsState,
  SoccerGame as SoccerState,
  SocialMessage,
  SocialPeer,
  SumoGame as SumoState,
  TanksGame as TanksState,
  User,
} from '../types'

/** How often the game is read again: rarely with the live socket up (it brings each move), else often. */
const POLL_LIVE_MS = 20_000
const POLL_MS = 1800

const kindOfGame = (g: ChatGame): GameKind => g.kind ?? 'doz'

/** The newest game of `kind` among the game messages. */
function latestOf(messages: SocialMessage[], kind: GameKind): ChatGame | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const g = messages[i].game
    if (g && kindOfGame(g) === kind) return g
  }
  return null
}

/** Whether `g` is waiting for a move of mine (the "your turn" dot). */
function awaitsMe(g: ChatGame | null, userId: string | undefined) {
  if (!g || !userId || g.status !== 'active') return false
  if (g.kind === 'rps') return !g.chosen.includes(userId)
  if (g.kind === 'sumo') return userId === g.opponentId && g.rounds.length === 0
  if (g.kind === 'battle') return userId === g.opponentId && !g.begun
  return g.turnUserId === userId
}

/** Kinds whose board is wide (a picture, not a grid): the stage is let out to the screen's width. */
const WIDE: GameKind[] = ['ladders', 'sumo', 'soccer', 'pool', 'battle', 'tanks', 'backgammon', 'chess', 'checkers', 'siege']

/**
 * A two-player game on a page of its own (product owner, 2026-11-25), no longer laid over the chat: `/play/:peerId/
 * :kind`. The game is still kept in the chat between the two (a game message, as before), so a move made here
 * reaches the other person wherever they are; this page reads only the games, keeps them up to date (the live
 * socket, else a read every couple of seconds), and shows the one picked, with the other games a tap away.
 */
export default function GamePage() {
  const { peerId = '', kind = '' } = useParams()
  const navigate = useNavigate()
  // Where back goes: the page that opened this one (the games page or the chat), else the chat (the games page
  // for the computer, which has no chat).
  const back = (useLocation().state as { back?: string } | null)?.back

  const [user, setUser] = useState<User | null>(null)
  const [authChecking, setAuthChecking] = useState(() => Boolean(getUserToken()))
  const [peer, setPeer] = useState<SocialPeer | null>(null)
  const [blocked, setBlocked] = useState<'me' | 'them' | null>(null)
  const [games, setGames] = useState<SocialMessage[]>([])
  const [dozScore, setDozScore] = useState<DozScore>({ mine: 0, theirs: 0, draws: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [levelSaving, setLevelSaving] = useState(false)
  // The other person's chat messages I have not read yet (the chat button is ringed while there are any).
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (!getUserToken()) return
    fetchMe()
      .then((data) => setUser(data.user))
      .catch(() => clearUserToken())
      .finally(() => setAuthChecking(false))
  }, [])

  // A read that started before a local change (a move just made) must not overwrite it.
  const loadGen = useRef(0)
  const load = useCallback(async () => {
    if (!peerId) return
    const gen = ++loadGen.current
    try {
      const data = await fetchSocialThread(peerId)
      if (gen !== loadGen.current) return
      setPeer(data.peer)
      setBlocked(data.blocked ?? null)
      setGames(data.games)
      setDozScore(data.dozScore)
      // New in the chat: theirs, sent after the newest message I have seen (reading this does not mark it read).
      const seen = data.readAt || ''
      setUnread(data.messages.filter((m) => m.fromUserId === peerId && m.createdAt > seen).length)
      setError('')
    } catch (e) {
      if (gen === loadGen.current) setError(e instanceof Error ? e.message : 'بازی خوانده نشد')
    } finally {
      if (gen === loadGen.current) setLoading(false)
    }
  }, [peerId])
  const markLocalChange = useCallback(() => {
    loadGen.current += 1
  }, [])

  /** A game message (a move's answer, or one from the socket): added, or put in place of its older copy. */
  const applyMessage = useCallback((message: SocialMessage) => {
    if (!message.game) return
    loadGen.current += 1
    setGames((prev) => {
      const at = prev.findIndex((m) => m.id === message.id || m.game?.id === message.game?.id)
      if (at === -1) return [...prev, message]
      const next = prev.slice()
      next[at] = message
      return next
    })
  }, [])

  const live = useRealtimeConnected()
  useEffect(() => {
    if (!user || !peerId) return
    load()
  }, [user, peerId, load])
  useEffect(() => {
    if (!user || !peerId) return
    const t = window.setInterval(load, live ? POLL_LIVE_MS : POLL_MS)
    return () => window.clearInterval(t)
  }, [user, peerId, load, live])
  useThreadEvents((event) => {
    if (event.peerId !== peerId) return
    if (event.message) applyMessage(event.message)
    load()
  })

  const presence = usePresence(peerId)
  const peerOnline = presence.online ?? peer?.online ?? false
  const peerLastSeen = presence.lastSeenAt || peer?.lastSeenAt || null
  const vsComputer = Boolean(peer?.bot)
  const latest = useMemo(() => Object.fromEntries(GAMES.map((g) => [g.kind, latestOf(games, g.kind)])) as Record<GameKind, ChatGame | null>, [games])

  if (!isGameKind(kind)) return <Navigate to={peerId ? `/social/${peerId}` : '/fun'} replace />
  if (authChecking) {
    return (
      <div className="game-page">
        <p className="empty">در حال بررسی ورود…</p>
      </div>
    )
  }
  if (!user) return <Navigate to="/skills" replace />

  const name = GAMES.find((g) => g.kind === kind)?.name ?? 'بازی'
  const backTo = back || (vsComputer ? '/fun' : `/social/${peerId}`)
  const common = { peerId, peerName: peer?.name, userId: user.id, onGameMessage: applyMessage, onLocalChange: markLocalChange }
  const key = `${peerId}-${kind}`
  // Against the computer, before a game starts (none yet, or the last one over): how hard it plays is asked here,
  // on the game's own page (product owner, 2026-11-29). Not in snakes and ladders, which is the die alone.
  const askLevel = vsComputer && kind !== 'ladders' && latest[kind]?.status !== 'active'
  /** Shows the new level at once and saves it; puts the old one back if the save fails. */
  const chooseLevel = async (level: BotLevel) => {
    if ((user.botLevel ?? 'medium') === level) return
    const before = user
    setUser({ ...user, botLevel: level })
    setLevelSaving(true)
    try {
      setUser(await setBotLevel(level))
      setError('')
    } catch (e) {
      setUser(before)
      setError(e instanceof Error ? e.message : 'سطح ذخیره نشد')
    } finally {
      setLevelSaving(false)
    }
  }
  const myTurnIn = (k: GameKind) => awaitsMe(latest[k], user.id)

  let board: React.ReactNode
  if (kind === 'doz') {
    board = <DozGame key={key} peerId={peerId} peerName={peer?.name} user={user} game={latest.doz as DozGameState | null} score={dozScore} onGameMessage={applyMessage} onLocalChange={markLocalChange} reload={load} />
  } else if (kind === 'ladders') {
    board = <LaddersGame key={key} peerId={peerId} peerName={peer?.name} user={user} game={latest.ladders as LaddersState | null} onGameMessage={applyMessage} onLocalChange={markLocalChange} />
  } else if (kind === 'connect4') board = <Connect4Game key={key} {...common} game={latest.connect4 as Connect4State | null} />
  else if (kind === 'rps') board = <RpsGame key={key} {...common} game={latest.rps as RpsState | null} />
  else if (kind === 'dots') board = <DotsGame key={key} {...common} game={latest.dots as DotsState | null} />
  else if (kind === 'sumo') board = <SumoGame key={key} {...common} game={latest.sumo as SumoState | null} visible />
  else if (kind === 'soccer') board = <SoccerGame key={key} {...common} game={latest.soccer as SoccerState | null} />
  else if (kind === 'pool') board = <PoolGame key={key} {...common} game={latest.pool as PoolState | null} />
  else if (kind === 'battle') board = <BattleGame key={key} {...common} game={latest.battle as BattleState | null} visible />
  else if (kind === 'tanks') board = <TanksGame key={key} {...common} game={latest.tanks as TanksState | null} visible />
  else if (kind === 'chess') board = <ChessGame key={key} {...common} game={latest.chess as ChessState | null} />
  else if (kind === 'checkers') board = <CheckersGame key={key} {...common} game={latest.checkers as CheckersState | null} />
  else if (kind === 'siege') board = <SiegeGame key={key} {...common} game={latest.siege as SiegeState | null} visible />
  else board = <BackgammonGame key={key} {...common} game={latest.backgammon as BackgammonState | null} visible />

  const stageClass = [
    'doz-page-stage',
    myTurnIn(kind) ? 'my-turn' : '',
    WIDE.includes(kind) ? 'ladders-stage' : '',
    kind === 'tanks' || kind === 'siege' ? 'tanks-stage' : '',
    kind === 'backgammon' ? 'bg-page' : '',
    kind === 'chess' || kind === 'checkers' ? 'square-page' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="game-page">
      {/* The same bar as every game's (GameBar): who the game is with in a capsule in the middle, the chat with
          them inside it (ringed, with a count, while they have written something I have not read), and back. */}
      <GameBar
        picture={peer ? <PresenceAvatar userId={peer.id} avatar={vsComputer ? COMPUTER_AVATAR : peer.avatar || null} size="sm" /> : <GameArt kind={kind} />}
        name={peer?.name ?? name}
        line={
          peer && (
            <>
              {name}
              {' · '}
              {vsComputer ? (
                <>سطح {botLevelLabel(user.botLevel)}</>
              ) : peerOnline ? (
                <span className="presence-line online">آنلاین</span>
              ) : peerLastSeen ? (
                formatLastSeen(peerLastSeen)
              ) : (
                'آفلاین'
              )}
            </>
          )
        }
        chat={
          peer && !vsComputer
            ? { label: unread ? `گفتگو با ${peer.name}، ${unread.toLocaleString('fa-IR')} پیام تازه` : `گفتگو با ${peer.name}`, onClick: () => navigate(`/social/${peerId}`), unread }
            : undefined
        }
        back={{ label: vsComputer ? 'بازگشت به بازی‌ها' : 'بازگشت به گفتگو', onClick: () => navigate(backTo) }}
      />


      {error && <p className="error-text">{error}</p>}
      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : blocked ? (
        <div className="chat-empty chat-blocked">
          <strong>{blocked === 'me' ? `${peer?.name || 'این کاربر'} را مسدود کرده‌ای` : 'این بازی در دسترس نیست'}</strong>
        </div>
      ) : (
        <>
          {askLevel && (
            <div className="game-level">
              <span id="game-level-label">کامپیوتر چقدر سخت بازی کند؟</span>
              <div className="bot-levels" role="radiogroup" aria-labelledby="game-level-label">
                {BOT_LEVELS.map(({ level, label }) => {
                  const chosen = (user.botLevel ?? 'medium') === level
                  return (
                    <button
                      key={level}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      className={`bot-level${chosen ? ' chosen' : ''}`}
                      disabled={levelSaving}
                      onClick={() => chooseLevel(level)}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div className={stageClass}>
            <SoundToggle className="stage-sound" />
            {board}
          </div>
        </>
      )}
    </div>
  )
}
