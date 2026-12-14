import { useCallback, useEffect, useRef, useState } from 'react'
import { inviteDozGame, moveDozGame } from '../api'
import { playSound } from '../sound'
import Confetti from './Confetti'
import TicTacToe from './TicTacToe'
import { useOnChange, useOutcome, useNewGameReady } from './useGameRequest'
import type { DozCell, DozGame as DozGameState, SocialMessage, User } from '../types'

const BOARD_CELLS = 9
const FIRST_MOVE_HINT = 'اولین خونه رو بزن تا درخواست بره'
const WAITING_FOR_PEER = 'در انتظار حرکت حریف'
const NEW_GAME_HINT = 'بازی جدید: اولین خونه رو بزن'

function emptyBoard(): DozCell[] {
  return Array.from({ length: BOARD_CELLS }, () => null)
}

function cloneBoard(board?: DozCell[] | null | Record<string, DozCell>): DozCell[] {
  const next = emptyBoard()
  if (!board) return next
  for (let i = 0; i < BOARD_CELLS; i += 1) {
    const value = Array.isArray(board) ? board[i] : board[String(i)]
    next[i] = value === 'X' || value === 'O' ? value : null
  }
  return next
}

function statusFor(game: DozGameState | null, me: User): string {
  if (!game) return FIRST_MOVE_HINT
  const mark = game.challengerId === me.id ? 'X' : 'O'
  if (game.status === 'active') {
    return game.turnUserId === me.id ? `نوبت تو (${mark})` : WAITING_FOR_PEER
  }
  if (game.status === 'pending') {
    return game.challengerId === me.id ? WAITING_FOR_PEER : 'اولین خونه رو بزن تا بازی شروع بشه'
  }
  if (game.status === 'finished') {
    if (game.winner === 'draw') return 'مساوی شد'
    return game.winner === mark ? 'بردی!' : 'باختی'
  }
  if (game.status === 'declined') return 'درخواست رد شد'
  return FIRST_MOVE_HINT
}

/** Finished games between the two players: how many each won and how many were drawn. */
export type DozScore = { mine: number; theirs: number; draws: number }

type Props = {
  peerId: string
  peerName?: string
  user: User
  /** The conversation's latest game, from the chat page's own polling. */
  game: DozGameState | null
  /** How the finished games between these two have gone so far. */
  score: DozScore
  /** Hands a game message the server returned to the chat page, which owns the message list. */
  onGameMessage: (message: SocialMessage) => void
  /** Tells the chat page a move is on its way, so a thread read that started before it is dropped. */
  onLocalChange: () => void
  reload: () => Promise<void>
}

/**
 * The Doz board inside a chat. The chat page keeps polling the thread while a move is in flight, so the board the
 * player sees is held here: a cell they just tapped stays until the server's answer carries that mark.
 */
export default function DozGame({
  peerId,
  peerName,
  user,
  game,
  score,
  onGameMessage,
  onLocalChange,
  reload,
}: Props) {
  const [board, setBoard] = useState<DozCell[]>(() => emptyBoard())
  const [statusText, setStatusText] = useState(FIRST_MOVE_HINT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const placingRef = useRef(false)
  const pendingMoveRef = useRef<{ index: number; mark: DozCell } | null>(null)
  const prevTurnUserId = useRef<string | null>(null)
  // "New game" was pressed on this finished game: the board is cleared for a first move. Nothing is sent until
  // that move, and the thread keeps reporting the finished game meanwhile, so this is what keeps the board clear.
  const [clearedGameId, setClearedGameId] = useState<string | null>(null)
  const finished = game?.status === 'finished'
  const cleared = finished && clearedGameId === game.id

  const showGame = useCallback(
    (g: DozGameState | null) => {
      if (g && g.status === 'finished' && g.id === clearedGameId) {
        setBoard(emptyBoard())
        setStatusText(NEW_GAME_HINT)
        return
      }
      setBoard(cloneBoard(g?.board))
      setStatusText(statusFor(g, user))
    },
    [user, clearedGameId],
  )

  useEffect(() => {
    if (placingRef.current) return
    const pending = pendingMoveRef.current
    if (pending) {
      // Only a thread that already has the tapped mark may replace the board; an older one would erase it.
      if (!game || cloneBoard(game.board)[pending.index] !== pending.mark) return
      pendingMoveRef.current = null
    }
    showGame(game)
  }, [game, showGame])

  const turnUserId = game?.status === 'active' ? game.turnUserId : null
  useEffect(() => {
    const prev = prevTurnUserId.current
    prevTurnUserId.current = turnUserId
    if (turnUserId !== user.id || prev == null || prev === user.id) return
    if (typeof Notification === 'undefined') return
    if (Notification.permission === 'granted') {
      new Notification('نوبت توست', {
        body: `تو بازی دوز با ${peerName || 'طرف مقابل'} نوبت تو شده.`,
      })
    } else if (Notification.permission === 'default') {
      Notification.requestPermission()
    }
  }, [turnUserId, user.id, peerName])

  // The other player's marks landing (mine sound as I tap them), and the game's end.
  const myMark = game?.challengerId === user.id ? 'X' : 'O'
  const theirMarks = cloneBoard(game?.board).filter((c) => c && c !== myMark).length
  useOnChange(`${game?.id ?? ''}:${theirMarks}`, (before) => {
    if (before.startsWith(`${game?.id}:`) && theirMarks > 0) playSound('place', 0.8)
  })
  const party = useOutcome(
    game?.id,
    game?.status !== 'finished' || !game.winner ? null : game.winner === 'draw' ? 'draw' : game.winner === myMark ? 'win' : 'lose',
  )

  async function handleCell(index: number) {
    if (placingRef.current || busy || board[index]) return

    const boardEmpty = !board.some(Boolean)
    const startingFresh =
      !game ||
      game.status === 'finished' ||
      game.status === 'declined' ||
      game.status === 'pending' ||
      (game.status === 'active' && boardEmpty)
    const myTurn = game?.status === 'active' && game.turnUserId === user.id
    if (!startingFresh && !myTurn) return

    const mark: DozCell = startingFresh || game?.challengerId === user.id ? 'X' : 'O'
    const next = startingFresh ? emptyBoard() : cloneBoard(board)
    next[index] = mark

    playSound('place', mark === 'X' ? 1 : 0.8)
    placingRef.current = true
    pendingMoveRef.current = { index, mark }
    onLocalChange()
    setBoard(next)
    setStatusText(WAITING_FOR_PEER)
    setBusy(true)
    setError('')

    try {
      const res =
        startingFresh || !game
          ? await inviteDozGame(peerId, index)
          : await moveDozGame(peerId, game.id, index)
      pendingMoveRef.current = null
      onGameMessage(res.message)
      // The Doz routes only ever answer with a Doz game.
      showGame((res.message.game as DozGameState | undefined) ?? null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حرکت ناموفق بود')
      pendingMoveRef.current = null
      placingRef.current = false
      // The tapped mark was never saved: put back what the server has.
      showGame(game)
      await reload()
    } finally {
      setBusy(false)
      placingRef.current = false
    }
  }

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, finished)
  return (
    <>
      {party && <Confetti />}
      <dl className="doz-score" aria-label="جدول رقابت">
        <div className={score.mine > score.theirs ? 'leading' : ''}>
          <dt>تو</dt>
          <dd>{score.mine.toLocaleString('fa-IR')}</dd>
        </div>
        <div>
          <dt>مساوی</dt>
          <dd>{score.draws.toLocaleString('fa-IR')}</dd>
        </div>
        <div className={score.theirs > score.mine ? 'leading' : ''}>
          <dt>{peerName || 'حریف'}</dt>
          <dd>{score.theirs.toLocaleString('fa-IR')}</dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}
      <TicTacToe
        game={game}
        board={board}
        myUserId={user.id}
        // A finished board is not for tapping: the next game starts from the button.
        locked={busy || (finished && !cleared)}
        status={statusText}
        onCell={handleCell}
      />
      {finished && !cleared && newGameReady && (
        <button
          type="button"
          className="btn btn-primary doz-new-game"
          disabled={busy}
          onClick={() => setClearedGameId(game.id)}
        >
          بازی جدید
        </button>
      )}
    </>
  )
}
