import type { CSSProperties } from 'react'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { Connect4Game as Connect4State } from '../types'
import Confetti from './Confetti'
import { outcomeFor, useGameRequest, useOnChange, useOutcome, type ChatGameProps, teamOf, useNewGameReady } from './useGameRequest'

// The board is the server's (games.js): 7 columns, 6 rows, row 0 at the top. A disc drops in a column.
const COLUMNS = 7
const ROWS = 6
/** How long a disc takes to fall one row and to land (milliseconds), as the CSS animation draws it. */
const FALL_MS_PER_ROW = 45
const FALL_MS = 200

/** The four (or more) cells in a line of the winner's discs, as indices into the board; empty if there are none. */
function winningCells(board: (string | null)[], winner: string | null) {
  const cells = new Set<number>()
  if (!winner || winner === 'draw') return cells
  const owner = (row: number, col: number) =>
    row >= 0 && row < ROWS && col >= 0 && col < COLUMNS ? board[row * COLUMNS + col] : null
  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLUMNS; col += 1) {
      for (const [dr, dc] of [
        [0, 1],
        [1, 0],
        [1, 1],
        [1, -1],
      ]) {
        const line = [0, 1, 2, 3].map((k) => [row + dr * k, col + dc * k])
        if (line.every(([r, c]) => owner(r, c) === winner)) for (const [r, c] of line) cells.add(r * COLUMNS + c)
      }
    }
  }
  return cells
}

/**
 * Four in a row inside a chat. A tap on a column drops my disc there; the server places it, checks for four in
 * a line and passes the turn. My discs are orange, the other person's blue-grey. Each new disc falls down its
 * column with a knock as it lands; the winning four glow.
 */
export default function Connect4Game({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<Connect4State>) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId
  const full = (col: number) => Boolean(game?.board[col])
  const last = game?.lastMove ?? null
  const winners = game?.status === 'finished' ? winningCells(game.board, game.winner) : new Set<number>()

  // The knock of each new disc, as it lands at the end of its fall.
  useOnChange(last ? `${game?.id}:${last.row}:${last.col}:${game?.board.filter(Boolean).length}` : '', () => {
    if (!last) return
    window.setTimeout(() => playSound('drop', 1.25 - last.row * 0.07), FALL_MS + last.row * FALL_MS_PER_ROW)
  })
  const party = useOutcome(game?.id, outcomeFor(game, userId))

  let status = 'بازی را شروع کن؛ اولین مهره با توست'
  if (game?.status === 'finished') status = game.winner === 'draw' ? 'مساوی شد' : game.winner === userId ? 'بردی! 🏆' : 'باختی'
  else if (running) status = myTurn ? 'نوبت تو: یک ستون را بزن' : `در انتظار ${them}`

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running)
  return (
    <div className="c4">
      {party && <Confetti />}
      <dl className="doz-score" aria-label="مهره‌ها">
        <div className={myTurn ? 'leading' : ''}>
          <dt>تو</dt>
          <dd>
            <span className={`c4-disc ${teamOf(game, userId, userId)}`} aria-hidden />
          </dd>
        </div>
        <div className={running && !myTurn ? 'leading' : ''}>
          <dt>
            <bdi>{them}</bdi>
          </dt>
          <dd>
            <span className={`c4-disc ${teamOf(game, peerId, userId)}`} aria-hidden />
          </dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className={`c4-board${myTurn && !busy ? ' my-turn' : ''}`} dir="ltr" role="grid" aria-label="صفحهٔ چهار در یک ردیف">
        {Array.from({ length: COLUMNS }, (_, col) => (
          <button
            key={col}
            type="button"
            className="c4-column"
            disabled={!myTurn || busy || full(col)}
            aria-label={`ستون ${(col + 1).toLocaleString('fa-IR')}`}
            onClick={() => {
              if (!game) return
              playSound('tap')
              ask(() => moveGame(peerId, 'connect4', game.id, { column: col }))
            }}
          >
            {Array.from({ length: ROWS }, (_, row) => {
              const index = row * COLUMNS + col
              const owner = game?.board[index] ?? null
              const isLast = last?.row === row && last.col === col
              return (
                <span
                  key={row}
                  className={`c4-cell${owner ? `${owner === userId ? ' me' : ' them'} ${teamOf(game, owner, userId)}` : ''}${isLast ? ' last' : ''}${winners.has(index) ? ' win' : ''}`}
                  style={isLast ? ({ '--row': row } as CSSProperties) : undefined}
                  aria-hidden
                />
              )
            })}
          </button>
        ))}
      </div>

      <p className="ttt-status" role="status">
        {status}
      </p>
      {!running && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'connect4'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}
