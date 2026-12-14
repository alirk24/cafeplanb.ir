import type { DozCell, DozGame } from '../types'

/** The board's eight lines of three. */
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
]

/** The cells of a full line of one mark (a finished game's winning three), or none. */
const winningCells = (board: DozCell[]) =>
  new Set(LINES.find(([a, b, c]) => board[a] && board[a] === board[b] && board[a] === board[c]) ?? [])

type Props = {
  game?: DozGame | null
  board: DozCell[]
  myUserId: string
  locked?: boolean
  status?: string
  onCell: (index: number) => void
}

export default function TicTacToe({
  game,
  board,
  myUserId,
  locked = false,
  status = '',
  onCell,
}: Props) {
  const iAmChallenger = game ? game.challengerId === myUserId : true
  const myMark = !game || iAmChallenger ? 'X' : 'O'
  const myTurn = Boolean(game && game.status === 'active' && game.turnUserId === myUserId)
  const boardEmpty = !board.some(Boolean)
  const winners = game?.status === 'finished' ? winningCells(board) : new Set<number>()
  const canPlace =
    !locked &&
    ((!game || game.status === 'finished' || game.status === 'declined') ||
      (game.status === 'active' && myTurn) ||
      ((game.status === 'pending' || game.status === 'active') && boardEmpty))

  let label = status
  if (!label) {
    if (game?.status === 'active' && !myTurn) label = 'در انتظار حرکت حریف'
    else if (game?.status === 'active' && myTurn) label = `نوبت تو (${myMark})`
    else if (game?.status === 'finished') {
      if (game.winner === 'draw') label = 'مساوی شد'
      else if (game.winner === myMark) label = 'بردی!'
      else label = 'باختی'
    } else if (game?.status === 'declined') label = 'درخواست رد شد'
    else label = 'اولین خونه رو بزن تا درخواست بره'
  }

  return (
    <div className="ttt-panel">
      <div className="ttt-board" role="grid" aria-label="صفحه دوز">
        {board.map((cell, i) => {
          const filled = Boolean(cell)
          const clickable = canPlace && !filled
          return (
            <button
              key={i}
              type="button"
              className={`ttt-cell${filled ? ` mark-${cell!.toLowerCase()} filled` : ''}${
                clickable ? ' playable' : ''
              }${winners.has(i) ? ' win' : ''}`}
              disabled={!clickable}
              onClick={() => {
                if (!clickable) return
                onCell(i)
              }}
              aria-label={`خانه ${i + 1}${cell ? ` ${cell}` : ''}`}
            >
              {cell && <span className="ttt-mark">{cell}</span>}
            </button>
          )
        })}
      </div>
      <p className="ttt-status">{label}</p>
    </div>
  )
}
