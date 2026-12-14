/**
 * Checkers, چکرز (product owner, 2026-11-29): the usual game on a chess board, twelve pieces each.
 *
 * This file is what the server (which judges each turn, server/games.js) and the app (which shows where a piece
 * may go) must agree on. The board is 64 squares, numbered from the top left as the challenger sees it (a
 * square's row is `index >> 3`, its column `index & 7`); only the dark squares are used, those whose row and
 * column add up to an odd number. A square holds 'c' (a man of the challenger's), 'C' (a king of theirs), 'o' or
 * 'O' (the other's), or null. The challenger starts on the three bottom rows and moves up the board (towards row
 * 0); the other player starts at the top and moves down.
 *
 * The rules, as most play them (English draughts):
 *  - a man moves one square diagonally forward; a king one square diagonally any way;
 *  - a piece takes by jumping over one of the other's next to it onto the empty square beyond, a man forward only,
 *    a king any way; having jumped, it goes on jumping while it can, and must;
 *  - taking is not a choice: with a jump to be made, only jumps may be played (any of them, not only the longest);
 *  - a man that reaches the far row becomes a king, and its turn ends there;
 *  - whoever has no piece left, or no move, has lost.
 *
 * A turn is `{ from, path, taken }`: the square the piece leaves, each square it lands on in order (one for a plain
 * move, more for jumps in a row), and the squares of the pieces it takes. `turns` lists every turn allowed.
 */

export const SIZE = 8
export const PIECES = 12
const rowOf = (i) => i >> 3
const colOf = (i) => i & 7
const at = (row, col) => row * SIZE + col
const onBoard = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE

/** Whose piece this is: 'c' the challenger's, 'o' the other's. */
export const sideOf = (piece) => piece.toLowerCase()
export const otherSide = (side) => (side === 'c' ? 'o' : 'c')
export const isKing = (piece) => piece === 'C' || piece === 'O'
/** Whether a square is one the game is played on. */
export const isDark = (i) => (rowOf(i) + colOf(i)) % 2 === 1

/** The starting board: the other's twelve on the top three rows, the challenger's on the bottom three. */
export function start() {
  const board = Array(64).fill(null)
  for (let i = 0; i < 64; i += 1) {
    if (!isDark(i)) continue
    if (rowOf(i) < 3) board[i] = 'o'
    else if (rowOf(i) > 4) board[i] = 'c'
  }
  return board
}

/** The ways a piece may go: a man forward only (the challenger's forward is up), a king all four. */
function ways(piece) {
  const forward = sideOf(piece) === 'c' ? -1 : 1
  const rows = isKing(piece) ? [forward, -forward] : [forward]
  return rows.flatMap((dr) => [[dr, -1], [dr, 1]])
}

/** The row where `side`'s men become kings. */
const crownRow = (side) => (side === 'c' ? 0 : SIZE - 1)

/** Every run of jumps the piece on `from` can make, each played to its end. */
function jumpsFrom(board, from) {
  const piece = board[from]
  const side = sideOf(piece)
  const found = []
  const walk = (boardNow, square, path, taken) => {
    let jumped = false
    // A man crowned by this jump stops there: it does not go on as a king in the same turn.
    const crowned = !isKing(piece) && path.length > 0 && rowOf(square) === crownRow(side)
    if (!crowned) {
      for (const [dr, dc] of ways(piece)) {
        const overRow = rowOf(square) + dr
        const overCol = colOf(square) + dc
        const toRow = overRow + dr
        const toCol = overCol + dc
        if (!onBoard(toRow, toCol)) continue
        const over = at(overRow, overCol)
        const to = at(toRow, toCol)
        const between = boardNow[over]
        if (!between || sideOf(between) === side || boardNow[to]) continue
        jumped = true
        const next = boardNow.slice()
        next[square] = null
        next[over] = null
        next[to] = piece
        walk(next, to, path.concat(to), taken.concat(over))
      }
    }
    if (!jumped && path.length) found.push({ from, path, taken })
  }
  walk(board, from, [], [])
  return found
}

/** Every turn `side` may play: the jumps when there are any, else the plain moves. An empty list: they have lost. */
export function turns(board, side) {
  const jumps = []
  const plain = []
  for (let from = 0; from < 64; from += 1) {
    const piece = board[from]
    if (!piece || sideOf(piece) !== side) continue
    jumps.push(...jumpsFrom(board, from))
    if (jumps.length) continue
    for (const [dr, dc] of ways(piece)) {
      const row = rowOf(from) + dr
      const col = colOf(from) + dc
      if (onBoard(row, col) && !board[at(row, col)]) plain.push({ from, path: [at(row, col)], taken: [] })
    }
  }
  return jumps.length ? jumps : plain
}

/** Whether playing `turn` crowns the piece: a man ending on the far row. */
export function crowns(board, turn) {
  const piece = board[turn.from]
  return !isKing(piece) && rowOf(turn.path[turn.path.length - 1]) === crownRow(sideOf(piece))
}

/** The board after `turn` (a new one; `board` is left as it was). */
export function apply(board, turn) {
  const next = board.slice()
  const piece = next[turn.from]
  next[turn.from] = null
  for (const square of turn.taken) next[square] = null
  next[turn.path[turn.path.length - 1]] = crowns(board, turn) ? piece.toUpperCase() : piece
  return next
}

/** The turn among `allowed` that leaves `from` and lands, in order, on `path`. */
export const find = (allowed, from, path) =>
  allowed.find((t) => t.from === from && t.path.length === path.length && t.path.every((square, i) => square === path[i])) || null

/** The turns allowed that begin by leaving `from` and landing on `path` (what is left to choose, part way through jumps). */
export const continuing = (allowed, from, path) => allowed.filter((t) => t.from === from && path.every((square, i) => t.path[i] === square))

/** How many pieces `side` has on the board, and how many of them are kings. */
export function count(board, side) {
  let pieces = 0
  let kings = 0
  for (const piece of board) {
    if (!piece || sideOf(piece) !== side) continue
    pieces += 1
    if (isKing(piece)) kings += 1
  }
  return { pieces, kings }
}
