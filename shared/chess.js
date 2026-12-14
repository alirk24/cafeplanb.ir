/**
 * Chess, شطرنج (product owner, 2026-11-29): the usual game for two.
 *
 * This file is what the server (which judges each move, server/games.js) and the app (which shows where a piece
 * may go) must agree on. The board is 64 squares, numbered from the top left as white sees it: 0 is a8, 7 is h8,
 * 56 is a1, 63 is h1; so a square's row is `index >> 3` (0 the black back rank) and its column `index & 7`
 * (0 the a file). A square holds a letter, or null: P N B R Q K for white's pieces, p n b r q k for black's.
 *
 * A position is `{ board, turn, castle, ep, half }`: whose move it is ('w' or 'b'); which castlings are still
 * open (`K` and `Q` white's king and queen side, `k` and `q` black's: lost once that king or rook has moved, or
 * the rook was taken); the square a pawn that just went two forward passed over (it may be taken there "en
 * passant" on the next move only), else null; and how many moves (by either side) have gone by with no pawn moved
 * and nothing taken, for the fifty-move draw.
 *
 * A move is `{ from, to }`, with `promo` ('q', 'r', 'b' or 'n') when a pawn reaches the last rank. `moves` lists
 * every move the rules allow, and the server accepts only one of them.
 */

export const SIZE = 8
const rowOf = (i) => i >> 3
const colOf = (i) => i & 7
const at = (row, col) => row * SIZE + col
const onBoard = (row, col) => row >= 0 && row < SIZE && col >= 0 && col < SIZE

/** Whose piece this letter is: 'w' for upper case, 'b' for lower. */
export const colourOf = (piece) => (piece === piece.toUpperCase() ? 'w' : 'b')
export const otherColour = (colour) => (colour === 'w' ? 'b' : 'w')
/** The kind of a piece, whoever's: 'p', 'n', 'b', 'r', 'q' or 'k'. */
export const kindOf = (piece) => piece.toLowerCase()

/** The starting position. */
export function start() {
  const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r']
  const board = Array(64).fill(null)
  for (let col = 0; col < SIZE; col += 1) {
    board[at(0, col)] = back[col]
    board[at(1, col)] = 'p'
    board[at(6, col)] = 'P'
    board[at(7, col)] = back[col].toUpperCase()
  }
  return { board, turn: 'w', castle: { K: true, Q: true, k: true, q: true }, ep: null, half: 0 }
}

const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]]
const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]]
const STRAIGHTS = [[-1, 0], [1, 0], [0, -1], [0, 1]]

/** Whether square `square` is attacked by any piece of `by`. */
export function attacked(board, square, by) {
  const row = rowOf(square)
  const col = colOf(square)
  const is = (r, c, kind) => {
    if (!onBoard(r, c)) return false
    const piece = board[at(r, c)]
    return !!piece && colourOf(piece) === by && kindOf(piece) === kind
  }
  // A pawn attacks one row forward (white's forward is up, towards row 0), so it stands one row behind the square.
  const pawnRow = by === 'w' ? row + 1 : row - 1
  if (is(pawnRow, col - 1, 'p') || is(pawnRow, col + 1, 'p')) return true
  for (const [dr, dc] of KNIGHT) if (is(row + dr, col + dc, 'n')) return true
  for (const [dr, dc] of KING) if (is(row + dr, col + dc, 'k')) return true
  const along = (steps, kinds) => {
    for (const [dr, dc] of steps) {
      let r = row + dr
      let c = col + dc
      while (onBoard(r, c)) {
        const piece = board[at(r, c)]
        if (piece) {
          if (colourOf(piece) === by && kinds.includes(kindOf(piece))) return true
          break
        }
        r += dr
        c += dc
      }
    }
    return false
  }
  return along(DIAGONALS, 'bq') || along(STRAIGHTS, 'rq')
}

/** Where `colour`'s king stands (-1 if there is none, which only a made-up board has). */
export const kingOf = (board, colour) => board.indexOf(colour === 'w' ? 'K' : 'k')

/** Whether `colour`'s king is attacked. */
export function inCheck(pos, colour = pos.turn) {
  const king = kingOf(pos.board, colour)
  return king >= 0 && attacked(pos.board, king, otherColour(colour))
}

/** Every move of the side to play before asking whether it leaves their own king attacked. */
function candidates(pos) {
  const { board, turn } = pos
  const found = []
  const add = (from, to, extra) => found.push({ from, to, ...extra })
  const mine = (piece) => !!piece && colourOf(piece) === turn
  for (let from = 0; from < 64; from += 1) {
    const piece = board[from]
    if (!mine(piece)) continue
    const row = rowOf(from)
    const col = colOf(from)
    const kind = kindOf(piece)
    if (kind === 'p') {
      const forward = turn === 'w' ? -1 : 1
      const homeRow = turn === 'w' ? 6 : 1
      const lastRow = turn === 'w' ? 0 : 7
      const push = (to, extra = {}) => {
        if (rowOf(to) === lastRow) for (const promo of ['q', 'r', 'b', 'n']) add(from, to, { ...extra, promo })
        else add(from, to, extra)
      }
      if (onBoard(row + forward, col) && !board[at(row + forward, col)]) {
        push(at(row + forward, col))
        if (row === homeRow && !board[at(row + 2 * forward, col)]) add(from, at(row + 2 * forward, col), { double: true })
      }
      for (const dc of [-1, 1]) {
        if (!onBoard(row + forward, col + dc)) continue
        const to = at(row + forward, col + dc)
        if (board[to] && !mine(board[to])) push(to)
        else if (to === pos.ep && !board[to]) add(from, to, { enPassant: true })
      }
      continue
    }
    if (kind === 'n' || kind === 'k') {
      for (const [dr, dc] of kind === 'n' ? KNIGHT : KING) {
        if (!onBoard(row + dr, col + dc)) continue
        const to = at(row + dr, col + dc)
        if (!mine(board[to])) add(from, to)
      }
      if (kind === 'k') {
        // Castling: neither has moved, nothing stands between them, and the king is not in check, nor passes
        // over or lands on an attacked square.
        const homeRow = turn === 'w' ? 7 : 0
        const them = otherColour(turn)
        const rook = turn === 'w' ? 'R' : 'r'
        if (from === at(homeRow, 4) && !attacked(board, from, them)) {
          if (pos.castle[turn === 'w' ? 'K' : 'k'] && board[at(homeRow, 7)] === rook && !board[at(homeRow, 5)] && !board[at(homeRow, 6)]) {
            if (!attacked(board, at(homeRow, 5), them) && !attacked(board, at(homeRow, 6), them)) add(from, at(homeRow, 6), { castle: 'k' })
          }
          if (pos.castle[turn === 'w' ? 'Q' : 'q'] && board[at(homeRow, 0)] === rook && !board[at(homeRow, 1)] && !board[at(homeRow, 2)] && !board[at(homeRow, 3)]) {
            if (!attacked(board, at(homeRow, 3), them) && !attacked(board, at(homeRow, 2), them)) add(from, at(homeRow, 2), { castle: 'q' })
          }
        }
      }
      continue
    }
    const steps = kind === 'b' ? DIAGONALS : kind === 'r' ? STRAIGHTS : KING
    for (const [dr, dc] of steps) {
      let r = row + dr
      let c = col + dc
      while (onBoard(r, c)) {
        const to = at(r, c)
        if (mine(board[to])) break
        add(from, to)
        if (board[to]) break
        r += dr
        c += dc
      }
    }
  }
  return found
}

/**
 * The position after `move` (one of `moves`; a new position, `pos` is left as it was). The piece taken, if any, is
 * told by `taken(pos, move)` before the move is made.
 */
export function apply(pos, move) {
  const board = pos.board.slice()
  const piece = board[move.from]
  const kind = kindOf(piece)
  const turn = pos.turn
  const captured = board[move.to]
  board[move.from] = null
  board[move.to] = move.promo ? (turn === 'w' ? move.promo.toUpperCase() : move.promo) : piece
  // En passant: the pawn taken stands beside where the taking pawn came from, on the column it went to.
  if (move.enPassant) board[at(rowOf(move.from), colOf(move.to))] = null
  if (move.castle) {
    const row = rowOf(move.from)
    const [rookFrom, rookTo] = move.castle === 'k' ? [at(row, 7), at(row, 5)] : [at(row, 0), at(row, 3)]
    board[rookTo] = board[rookFrom]
    board[rookFrom] = null
  }
  const castle = { ...pos.castle }
  if (kind === 'k') {
    if (turn === 'w') castle.K = castle.Q = false
    else castle.k = castle.q = false
  }
  // A rook that moves, or is taken, on its corner closes that side's castling.
  for (const square of [move.from, move.to]) {
    if (square === 63) castle.K = false
    if (square === 56) castle.Q = false
    if (square === 7) castle.k = false
    if (square === 0) castle.q = false
  }
  return {
    board,
    turn: otherColour(turn),
    castle,
    ep: move.double ? (move.from + move.to) / 2 : null,
    half: kind === 'p' || captured || move.enPassant ? 0 : pos.half + 1,
  }
}

/** The piece `move` takes in `pos` (null when it takes nothing): the one it lands on, or the pawn passed. */
export const taken = (pos, move) => (move.enPassant ? (pos.turn === 'w' ? 'p' : 'P') : pos.board[move.to])

/** Every move the side to play may make: those that do not leave their own king attacked. */
export function moves(pos) {
  return candidates(pos).filter((move) => !inCheck(apply(pos, move), pos.turn))
}

/** The move among `allowed` from one square to another (with that promotion, for a pawn reaching the last rank). */
export function find(allowed, from, to, promo) {
  const same = allowed.filter((m) => m.from === from && m.to === to)
  if (same.length <= 1) return same[0] || null
  return same.find((m) => m.promo === (promo || 'q')) || null
}

/** Whether neither side has enough left to mate: a king alone, or with one knight or bishops all on one colour of square. */
export function bare(board) {
  const minor = []
  for (let i = 0; i < 64; i += 1) {
    const piece = board[i]
    if (!piece || kindOf(piece) === 'k') continue
    if ('prq'.includes(kindOf(piece))) return false
    minor.push({ kind: kindOf(piece), shade: (rowOf(i) + colOf(i)) % 2 })
  }
  if (minor.length <= 1) return true
  return minor.every((m) => m.kind === 'b' && m.shade === minor[0].shade)
}

/**
 * How the game stands for the side to play: 'checkmate' (they have lost), 'stalemate', 'fifty' (fifty moves each
 * with no pawn moved and nothing taken) or 'material' (nobody can mate), which are draws; 'check'; or null.
 */
export function standing(pos, allowed = moves(pos)) {
  const check = inCheck(pos)
  if (!allowed.length) return check ? 'checkmate' : 'stalemate'
  if (bare(pos.board)) return 'material'
  if (pos.half >= 100) return 'fifty'
  return check ? 'check' : null
}

/**
 * A position as text, the same for the same position (the board, whose move, the castlings open, and the en
 * passant square only when a pawn could really take there): what the threefold-repetition draw counts.
 */
export function key(pos) {
  let ep = ''
  if (pos.ep !== null) {
    const row = rowOf(pos.ep) + (pos.turn === 'w' ? 1 : -1)
    const pawn = pos.turn === 'w' ? 'P' : 'p'
    for (const dc of [-1, 1]) if (onBoard(row, colOf(pos.ep) + dc) && pos.board[at(row, colOf(pos.ep) + dc)] === pawn) ep = String(pos.ep)
  }
  const castle = ['K', 'Q', 'k', 'q'].filter((c) => pos.castle[c]).join('')
  return `${pos.board.map((p) => p || '.').join('')}${pos.turn}${castle}|${ep}`
}

/** What each kind of piece is worth, in pawns (the king none: it is never taken). */
export const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
