import { useMemo, useRef, useState } from 'react'
import { WORTH, colourOf, find, kindOf, kingOf, moves, start, type Colour, type Move, type Promo } from '../../../shared/chess.js'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { ChessGame as ChessState, ChessPiece } from '../types'
import ChessPieceArt from './ChessPieceArt'
import Confetti from './Confetti'
import { fa, outcomeFor, useGameRequest, useOnChange, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** How long a piece takes to slide to its square (milliseconds). */
const SLIDE_MS = 240
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const PROMOS: Promo[] = ['q', 'r', 'b', 'n']
const PIECE_NAMES: Record<string, string> = { p: 'سرباز', n: 'اسب', b: 'فیل', r: 'رخ', q: 'وزیر', k: 'شاه' }
/** The order taken pieces are shown in: the most worth first. */
const TAKEN_ORDER = ['q', 'r', 'b', 'n', 'p']
const START_COUNT: Record<string, number> = { q: 1, r: 2, b: 2, n: 2, p: 8 }

/** A square's name as chess writes it: "e4". */
const squareName = (i: number) => `${FILES[i & 7]}${8 - (i >> 3)}`

/**
 * What `colour` has lost, the most worth first, told from what is left of the sixteen it began with (a pawn that
 * became a queen counts as a pawn gone), and what all its pieces on the board are worth.
 */
function lostBy(board: (ChessPiece | null)[], colour: Colour) {
  const left: Record<string, number> = { q: 0, r: 0, b: 0, n: 0, p: 0 }
  let worth = 0
  for (const piece of board) {
    if (!piece || colourOf(piece) !== colour) continue
    const kind = kindOf(piece)
    worth += WORTH[kind]
    if (kind !== 'k') left[kind] += 1
  }
  // Pieces beyond what a side begins with were pawns once.
  let promoted = 0
  for (const kind of ['q', 'r', 'b', 'n']) promoted += Math.max(0, left[kind] - START_COUNT[kind])
  const lost: ChessPiece[] = []
  for (const kind of TAKEN_ORDER) {
    const gone = kind === 'p' ? START_COUNT.p - left.p - promoted : Math.max(0, START_COUNT[kind] - left[kind])
    for (let k = 0; k < gone; k += 1) lost.push((colour === 'w' ? kind.toUpperCase() : kind) as ChessPiece)
  }
  return { lost, worth }
}

/**
 * Chess inside a chat (product owner, 2026-11-29). The server judges every move (shared/chess.js); this board
 * shows mine at the bottom, lights the squares the piece I touch may go to, asks what a pawn reaching the last
 * rank becomes, and slides each move made (the rook too, in castling). The one who started plays white.
 */
export default function ChessGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<ChessState>) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const [picked, setPicked] = useState<number | null>(null)
  const [promoting, setPromoting] = useState<{ from: number; to: number } | null>(null)
  const [resigning, setResigning] = useState(false)
  const them = peerName || 'حریف'
  const me: Colour = game && userId === game.opponentId ? 'b' : 'w'
  const theirs: Colour = me === 'w' ? 'b' : 'w'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId
  const pos = useMemo(() => game?.pos ?? start(), [game])
  const last = game?.lastMove ?? null

  const allowed = useMemo(() => (myTurn ? moves(pos) : []), [myTurn, pos])
  const chosen = picked !== null && allowed.some((m) => m.from === picked) ? picked : null
  const targets = useMemo(() => new Map(allowed.filter((m) => m.from === chosen).map((m) => [m.to, m])), [allowed, chosen])
  const checked = running && game.check ? kingOf(pos.board, pos.turn) : -1

  const squares = useRef<(HTMLButtonElement | null)[]>([])
  // Where a square is drawn: white sees a8 at the top left, black the board turned round.
  const viewOf = (i: number) => (me === 'w' ? i : 63 - i)

  /** Slides the piece now on `to` there from `from`. */
  function slide(from: number, to: number) {
    const el = squares.current[to]?.querySelector('.chess-piece')
    if (!el?.animate) return
    const dx = (viewOf(from) & 7) - (viewOf(to) & 7)
    const dy = (viewOf(from) >> 3) - (viewOf(to) >> 3)
    el.animate([{ transform: `translate(${dx * 100}%, ${dy * 100}%)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'ease-out' })
  }

  // Each new move: the piece slides to its square (and the rook to its own, in castling), with its knock.
  useOnChange(last ? `${game?.id}:${last.n}` : `${game?.id ?? ''}:0`, () => {
    if (!last) return
    slide(last.from, last.to)
    if (last.castle) {
      const row = last.from >> 3
      slide(row * 8 + (last.castle === 'k' ? 7 : 0), row * 8 + (last.castle === 'k' ? 5 : 3))
    }
    window.setTimeout(() => {
      playSound(last.taken ? 'clack' : 'checker', last.taken ? 1.1 : 1)
      if (game?.check && game.status === 'active') playSound('six')
    }, SLIDE_MS - 60)
  })
  const party = useOutcome(game?.id, outcomeFor(game, userId))

  function send(move: Move) {
    if (!game) return
    setPicked(null)
    setPromoting(null)
    ask(() => moveGame(peerId, 'chess', game.id, { from: move.from, to: move.to, ...(move.promo ? { promo: move.promo } : {}) }))
  }

  function tap(square: number) {
    if (!myTurn || busy) return
    const move = targets.get(square)
    if (move && chosen !== null) {
      // A pawn reaching the last rank: asked what it becomes.
      if (move.promo) return setPromoting({ from: chosen, to: square })
      return send(move)
    }
    const piece = pos.board[square]
    if (piece && colourOf(piece) === me && allowed.some((m) => m.from === square)) {
      playSound('tap')
      setPicked(square === chosen ? null : square)
    } else setPicked(null)
  }

  const mine = lostBy(pos.board, me)
  const other = lostBy(pos.board, theirs)
  const lead = mine.worth - other.worth

  let status = 'بازی را شروع کن؛ سفید با توست'
  if (game?.status === 'finished') {
    const won = game.winner === userId
    status =
      game.ending === 'checkmate'
        ? won
          ? 'کیش و مات! بردی 🏆'
          : 'کیش و مات؛ باختی'
        : game.ending === 'resign'
          ? won
            ? `${them} تسلیم شد؛ بردی 🏆`
            : 'تسلیم شدی'
          : game.ending === 'stalemate'
            ? 'پات شد؛ مساوی'
            : game.ending === 'repetition'
              ? 'سه بار همان وضعیت؛ مساوی'
              : game.ending === 'fifty'
                ? 'پنجاه حرکت بدون پیشرفت؛ مساوی'
                : game.ending === 'material'
                  ? 'مهرهٔ کافی برای مات نمانده؛ مساوی'
                  : 'بازی لغو شد'
  } else if (running) {
    status = myTurn ? (game.check ? 'کیش! شاهت را نجات بده' : 'نوبت تو') : game.check ? `کیش! نوبت ${them}` : `نوبت ${them}`
  }

  const order = Array.from({ length: 64 }, (_, v) => (me === 'w' ? v : 63 - v))

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running)
  return (
    <div className="chess">
      {party && <Confetti />}
      <dl className="doz-score chess-score" aria-label="بازیکن‌ها">
        <div className={myTurn ? 'leading' : ''}>
          <dt>
            <span className={`chess-dot ${me}`} aria-hidden /> تو
          </dt>
          <dd>
            <Taken pieces={other.lost} lead={lead} />
          </dd>
        </div>
        <div className={running && !myTurn ? 'leading' : ''}>
          <dt>
            <span className={`chess-dot ${theirs}`} aria-hidden /> <bdi>{them}</bdi>
          </dt>
          <dd>
            <Taken pieces={mine.lost} lead={-lead} />
          </dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className={`chess-board${myTurn && !busy ? ' my-turn' : ''}`} dir="ltr" role="grid" aria-label="صفحهٔ شطرنج؛ مهره‌های تو پایین هستند">
        {order.map((square, view) => {
          const piece = pos.board[square]
          const row = square >> 3
          const col = square & 7
          const target = targets.get(square)
          const classes = [
            'chess-square',
            (row + col) % 2 ? 'dark' : 'light',
            square === chosen ? 'picked' : '',
            last && (square === last.from || square === last.to) ? 'last' : '',
            target ? (piece || target.enPassant ? 'target capture' : 'target') : '',
            square === checked ? 'check' : '',
          ]
          return (
            <button
              key={square}
              ref={(el) => {
                squares.current[square] = el
              }}
              type="button"
              className={classes.filter(Boolean).join(' ')}
              aria-label={`${squareName(square)}${piece ? `، ${PIECE_NAMES[kindOf(piece)]} ${colourOf(piece) === 'w' ? 'سفید' : 'سیاه'}` : ''}`}
              onClick={() => tap(square)}
            >
              {/* The board's letters and numbers, on its left and bottom edges as I see it. */}
              {view % 8 === 0 && <span className="chess-rank">{8 - row}</span>}
              {view >= 56 && <span className="chess-file">{FILES[col]}</span>}
              {piece && <ChessPieceArt piece={piece} />}
            </button>
          )
        })}
        {promoting && (
          <div className="chess-promo" role="dialog" aria-label="سرباز به چه مهره‌ای تبدیل شود؟">
            <p>سرباز چه بشود؟</p>
            <div>
              {PROMOS.map((promo) => (
                <button
                  key={promo}
                  type="button"
                  aria-label={PIECE_NAMES[promo]}
                  onClick={() => {
                    const move = find(allowed, promoting.from, promoting.to, promo)
                    if (move) send(move)
                  }}
                >
                  <ChessPieceArt piece={(me === 'w' ? promo.toUpperCase() : promo) as ChessPiece} />
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPromoting(null)}>
              انصراف
            </button>
          </div>
        )}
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
            ask(() => moveGame(peerId, 'chess', game.id, { resign: true }))
          }}
        >
          {resigning ? 'مطمئنی؟ تسلیم' : game.moves < 2 ? 'لغو بازی' : 'تسلیم'}
        </button>
      )}
      {!running && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'chess'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}

/** The pieces a player has taken, small, and by how much they are ahead (in pawns), if they are. */
function Taken({ pieces, lead }: { pieces: ChessPiece[]; lead: number }) {
  return (
    <span className="chess-taken" dir="ltr">
      {pieces.map((piece, k) => (
        <ChessPieceArt key={k} piece={piece} />
      ))}
      {lead > 0 && <small>+{fa(lead)}</small>}
      {pieces.length === 0 && lead <= 0 && <small className="none">—</small>}
    </span>
  )
}
