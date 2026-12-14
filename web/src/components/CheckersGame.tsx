import { useMemo, useRef, useState } from 'react'
import { PIECES, apply, continuing, count, isDark, isKing, sideOf, start, turns, type Side } from '../../../shared/checkers.js'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { CheckersGame as CheckersState, CheckersPiece } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, teamOf, useGameRequest, useOnChange, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** How long a piece takes over each square of its way (milliseconds). */
const HOP_MS = 230

/**
 * Checkers inside a chat (product owner, 2026-11-29). The server judges every turn (shared/checkers.js); this board
 * shows my pieces at the bottom, rings those that may move (only the ones that can jump, when a jump is there to
 * be made), lights where the piece I touch may land, and, in a run of jumps, takes them one landing at a time and
 * sends the turn when the run is done. The other's turn is played back along its way. The starter is blue.
 */
export default function CheckersGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<CheckersState>) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  // The piece touched, and the squares it has landed on so far in a run of jumps not yet sent.
  const [hand, setHand] = useState<{ key: string; from: number; path: number[] } | null>(null)
  const [resigning, setResigning] = useState(false)
  const them = peerName || 'حریف'
  const me: Side = game && userId === game.opponentId ? 'o' : 'c'
  const theirs: Side = me === 'c' ? 'o' : 'c'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId
  const board = useMemo(() => game?.board ?? start(), [game])
  const last = game?.lastMove ?? null
  // What is in hand belongs to one turn of one game: a new move from the server lets go of it.
  const turnKey = `${game?.id ?? ''}:${game?.moves ?? 0}`
  const held = hand && hand.key === turnKey && myTurn ? hand : null

  const allowed = useMemo(() => (myTurn ? turns(board, me) : []), [myTurn, board, me])
  const mustJump = allowed.length > 0 && allowed[0].taken.length > 0
  const sources = useMemo(() => new Set(allowed.map((t) => t.from)), [allowed])
  const options = useMemo(() => (held ? continuing(allowed, held.from, held.path) : []), [allowed, held])
  const targets = useMemo(() => new Set(options.map((t) => t.path[held?.path.length ?? 0])), [options, held])

  // The board as it stands part way through my run of jumps: my piece where it has landed, what it took gone.
  const shown = useMemo(() => {
    if (!held || !held.path.length || !options.length) return board
    const hops = held.path.length
    return apply(board, { from: held.from, path: held.path, taken: options[0].taken.slice(0, hops) })
  }, [board, held, options])
  const at = held ? (held.path.length ? held.path[held.path.length - 1] : held.from) : -1

  const squares = useRef<(HTMLButtonElement | null)[]>([])
  const viewOf = (i: number) => (me === 'c' ? i : 63 - i)

  /** Plays the piece now on the last square of `path` along it, from `from`. */
  function travel(from: number, path: number[]) {
    const end = path[path.length - 1]
    const el = squares.current[end]?.querySelector('.ck-piece')
    if (!el?.animate) return
    const offset = (square: number) => `translate(${((viewOf(square) & 7) - (viewOf(end) & 7)) * 100}%, ${((viewOf(square) >> 3) - (viewOf(end) >> 3)) * 100}%)`
    el.animate([from, ...path].map((square) => ({ transform: offset(square) })), { duration: HOP_MS * path.length, easing: 'ease-in-out' })
  }

  // Each new turn from the server: the other's is played along its way; of mine only the last hop is new (the
  // ones before it were shown as I made them).
  useOnChange(last ? `${game?.id}:${last.n}` : `${game?.id ?? ''}:0`, () => {
    if (!last) return
    const mineJustNow = last.by === userId
    if (mineJustNow) travel(last.path.length > 1 ? last.path[last.path.length - 2] : last.from, [last.path[last.path.length - 1]])
    else travel(last.from, last.path)
    const hops = mineJustNow ? 1 : last.path.length
    for (let k = 0; k < hops; k += 1) {
      window.setTimeout(() => playSound(last.taken.length ? 'clack' : 'checker', last.taken.length ? 1.15 : 1), HOP_MS * (k + 1) - 50)
    }
    if (last.crowned) window.setTimeout(() => playSound('six'), HOP_MS * hops)
  })
  const party = useOutcome(game?.id, outcomeFor(game, userId))

  function tap(square: number) {
    if (!myTurn || busy || !game) return
    if (held && targets.has(square)) {
      const path = [...held.path, square]
      const rest = continuing(allowed, held.from, path)
      // The run is done when no turn goes further than this landing.
      if (rest.every((t) => t.path.length === path.length)) {
        setHand(null)
        ask(() => moveGame(peerId, 'checkers', game.id, { from: held.from, path }))
      } else {
        playSound('clack', 1.15)
        setHand({ key: turnKey, from: held.from, path })
      }
      return
    }
    // Another piece of mine that may move (not in the middle of a run: the piece that began it must end it).
    if (sources.has(square) && !(held && held.path.length)) {
      playSound('tap')
      setHand(held?.from === square ? null : { key: turnKey, from: square, path: [] })
    } else if (!(held && held.path.length)) setHand(null)
  }

  const left = { [me]: count(board, me), [theirs]: count(board, theirs) } as Record<Side, { pieces: number; kings: number }>
  let status = 'بازی را شروع کن؛ اولین حرکت با توست'
  if (game?.status === 'finished') {
    const won = game.winner === userId
    status =
      game.winner === 'draw'
        ? game.ending === 'called-off'
          ? 'بازی لغو شد'
          : 'چهل حرکت بدون زدن؛ مساوی'
        : game.ending === 'resign'
          ? won
            ? `${them} تسلیم شد؛ بردی 🏆`
            : 'تسلیم شدی'
          : game.ending === 'blocked'
            ? won
              ? `${them} حرکتی ندارد؛ بردی 🏆`
              : 'حرکتی نداری؛ باختی'
            : won
              ? 'بردی! 🏆'
              : 'باختی'
  } else if (running) {
    status = !myTurn ? `نوبت ${them}` : held?.path.length ? 'ادامه بده؛ باید تا آخر بپری' : mustJump ? 'نوبت تو: باید بزنی' : 'نوبت تو'
  }

  const order = Array.from({ length: 64 }, (_, v) => (me === 'c' ? v : 63 - v))

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running)
  return (
    <div className="checkers">
      {party && <Confetti />}
      <dl className="doz-score checkers-score" aria-label="مهره‌های مانده">
        <div className={myTurn ? 'leading' : ''}>
          <dt>
            <span className={`c4-disc ${teamOf(game, userId, userId)}`} aria-hidden /> تو
          </dt>
          <dd>
            {fa(left[me].pieces)} <small>از {fa(PIECES)}</small>
          </dd>
        </div>
        <div className={running && !myTurn ? 'leading' : ''}>
          <dt>
            <span className={`c4-disc ${teamOf(game, peerId, userId)}`} aria-hidden /> <bdi>{them}</bdi>
          </dt>
          <dd>
            {fa(left[theirs].pieces)} <small>از {fa(PIECES)}</small>
          </dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className={`chess-board ck-board${myTurn && !busy ? ' my-turn' : ''}`} dir="ltr" role="grid" aria-label="صفحهٔ چکرز؛ مهره‌های تو پایین هستند">
        {order.map((square) => {
          const piece = shown[square] as CheckersPiece | null
          const dark = isDark(square)
          const movable = myTurn && !busy && !(held && held.path.length) && sources.has(square)
          const classes = [
            'chess-square',
            dark ? 'dark' : 'light',
            square === at ? 'picked' : '',
            last && !held?.path.length && (square === last.from || last.path.includes(square)) ? 'last' : '',
            targets.has(square) ? 'target' : '',
          ]
          return (
            <button
              key={square}
              ref={(el) => {
                squares.current[square] = el
              }}
              type="button"
              className={classes.filter(Boolean).join(' ')}
              disabled={!dark}
              tabIndex={dark ? 0 : -1}
              aria-label={
                dark
                  ? `خانهٔ ${fa((square >> 3) + 1)}، ${fa((square & 7) + 1)}${piece ? `، ${isKing(piece) ? 'شاه' : 'مهره'} ${sideOf(piece) === me ? 'تو' : 'حریف'}` : ''}`
                  : undefined
              }
              aria-hidden={!dark}
              onClick={() => tap(square)}
            >
              {piece && (
                <span className={`ck-piece ${teamOf(game, sideOf(piece) === 'c' ? (game?.challengerId ?? userId) : (game?.opponentId ?? peerId), userId)}${isKing(piece) ? ' king' : ''}${movable ? ' movable' : ''}`}>
                  {isKing(piece) && (
                    <svg viewBox="0 0 24 24" aria-hidden>
                      <path d="M4 17.5 3 8l4.8 3.8L12 5.5l4.2 6.3L21 8l-1 9.5z" />
                    </svg>
                  )}
                </span>
              )}
            </button>
          )
        })}
      </div>

      <p className="ttt-status" role="status">
        {status}
      </p>
      {running && (
        <button
          type="button"
          className={`btn btn-sm ${resigning ? 'btn-danger' : 'btn-ghost'} game-resign`}
          disabled={busy}
          onBlur={() => setResigning(false)}
          onClick={() => {
            if (!resigning) return setResigning(true)
            setResigning(false)
            setHand(null)
            ask(() => moveGame(peerId, 'checkers', game.id, { resign: true }))
          }}
        >
          {resigning ? 'مطمئنی؟ تسلیم' : game.moves < 2 ? 'لغو بازی' : 'تسلیم'}
        </button>
      )}
      {!running && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'checkers'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}
