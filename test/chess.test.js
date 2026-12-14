// Chess (product owner, 2026-11-29): the rules (shared/chess.js), the move the server judges (server/games.js), and
// the computer's play (server/bot.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as chess from '../shared/chess.js'
import { applyMove, awaitsMove, newGame } from '../server/games.js'
import { chessMove } from '../server/bot.js'

const A = 'alice'
const B = 'bob'

/** A position from the usual one-line notation (FEN): the board, whose move, the castlings, the en passant square. */
function fromFen(fen) {
  const [rows, turn, castle, ep, half] = fen.split(' ')
  const board = []
  for (const ch of rows.replace(/\//g, '')) {
    if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i += 1) board.push(null)
    else board.push(ch)
  }
  return {
    board,
    turn,
    castle: { K: castle.includes('K'), Q: castle.includes('Q'), k: castle.includes('k'), q: castle.includes('q') },
    ep: ep === '-' ? null : sq(ep),
    half: Number(half || 0),
  }
}

/** A square by its name: "e4". */
const sq = (name) => (8 - Number(name[1])) * 8 + (name.charCodeAt(0) - 97)

/** How many games of `depth` moves can be played from `pos`: the known counts catch any slip in the rules. */
const count = (pos, depth) => (depth === 0 ? 1 : chess.moves(pos).reduce((n, m) => n + count(chess.apply(pos, m), depth - 1), 0))

/** Plays moves written "e2e4" (with the piece for a pawn's last step: "e7e8q") in a game, each by whoever is to move. */
function play(game, ...list) {
  for (const text of list) {
    const error = applyMove(game, game.turnUserId, { from: sq(text.slice(0, 2)), to: sq(text.slice(2, 4)), promo: text[4] }, {})
    assert.equal(error, null, `${text}: ${error}`)
  }
}

test('the rules count the same games as every other chess program does', () => {
  assert.deepEqual([1, 2, 3].map((d) => count(chess.start(), d)), [20, 400, 8902])
  // Castling both ways, pins, a pawn taken in passing, pawns one step from the last rank.
  assert.deepEqual([1, 2].map((d) => count(fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), d)), [48, 2039])
  assert.deepEqual([1, 2, 3].map((d) => count(fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), d)), [14, 191, 2812])
  assert.deepEqual([1, 2].map((d) => count(fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'), d)), [6, 264])
  assert.deepEqual([1, 2].map((d) => count(fromFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), d)), [44, 1486])
})

test('a game: the starter is white and moves first; a move out of turn or against the rules is refused', () => {
  const g = newGame('chess', 'c1', A, B)
  assert.equal(g.turnUserId, A)
  assert.equal(awaitsMove(g, A), true)
  assert.equal(applyMove(g, B, { from: sq('e7'), to: sq('e5') }, {}), 'نوبت تو نیست')
  assert.equal(applyMove(g, A, { from: sq('e2'), to: sq('e5') }, {}), 'این حرکت در قانون شطرنج مجاز نیست')
  assert.equal(applyMove(g, A, { from: sq('e7'), to: sq('e5') }, {}), 'این حرکت در قانون شطرنج مجاز نیست', "the other's piece")
  assert.equal(applyMove(g, A, { from: 'x', to: 3 }, {}), 'حرکت معتبر نیست')
  play(g, 'e2e4')
  assert.equal(g.turnUserId, B)
  assert.equal(g.pos.board[sq('e4')], 'P')
  assert.deepEqual({ ...g.lastMove }, { by: A, from: sq('e2'), to: sq('e4'), piece: 'P', taken: null, promo: null, castle: null, enPassant: false, n: 1 })
})

test("the fool's mate: checkmate ends the game for the one who gave it", () => {
  const g = newGame('chess', 'c2', A, B)
  play(g, 'f2f3', 'e7e5', 'g2g4', 'd8h4')
  assert.equal(g.status, 'finished')
  assert.equal(g.winner, B)
  assert.equal(g.ending, 'checkmate')
  assert.equal(g.check, true)
  assert.equal(g.turnUserId, null)
  assert.equal(applyMove(g, A, { from: sq('a2'), to: sq('a3') }, {}), 'بازی تمام شده است')
})

test('in check, only a move that ends the check is allowed', () => {
  const g = newGame('chess', 'c3', A, B)
  play(g, 'e2e4', 'f7f6', 'd1h5')
  assert.equal(g.check, true)
  assert.equal(applyMove(g, B, { from: sq('a7'), to: sq('a6') }, {}), 'شاهت کیش است؛ این حرکت مجاز نیست')
  play(g, 'g7g6')
  assert.equal(g.check, false)
})

test('castling moves the rook too; taking in passing takes the pawn beside; a pawn on the last rank becomes what was asked', () => {
  const g = newGame('chess', 'c4', A, B)
  play(g, 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1')
  assert.equal(g.pos.board[sq('g1')], 'K')
  assert.equal(g.pos.board[sq('f1')], 'R')
  assert.equal(g.pos.board[sq('h1')], null)
  assert.equal(g.lastMove.castle, 'k')
  assert.equal(g.pos.castle.K || g.pos.castle.Q, false)

  const p = newGame('chess', 'c5', A, B)
  play(p, 'e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6')
  assert.equal(p.lastMove.enPassant, true)
  assert.equal(p.lastMove.taken, 'p')
  assert.equal(p.pos.board[sq('d5')], null, 'the pawn passed is gone')
  assert.equal(p.pos.board[sq('d6')], 'P')

  const q = newGame('chess', 'c6', A, B)
  q.pos = fromFen('8/P6k/8/8/8/8/8/K7 w - - 0 1')
  play(q, 'a7a8n')
  assert.equal(q.pos.board[sq('a8')], 'N')
  assert.equal(q.lastMove.promo, 'n')
  const d = newGame('chess', 'c7', A, B)
  d.pos = fromFen('8/P6k/8/8/8/8/8/K7 w - - 0 1')
  assert.equal(applyMove(d, A, { from: sq('a7'), to: sq('a8') }, {}), null)
  assert.equal(d.pos.board[sq('a8')], 'Q', 'a queen when nothing was asked')
})

test('the draws: stalemate, nothing left to mate with, the same position three times, fifty moves', () => {
  const stale = newGame('chess', 'd1', A, B)
  stale.pos = fromFen('7k/5Q2/8/6K1/8/8/8/8 w - - 0 1')
  play(stale, 'g5g6')
  assert.deepEqual([stale.status, stale.winner, stale.ending], ['finished', 'draw', 'stalemate'])

  const bare = newGame('chess', 'd2', A, B)
  bare.pos = fromFen('8/8/4k3/8/8/3K4/5p2/6B1 w - - 0 1')
  play(bare, 'g1f2')
  assert.deepEqual([bare.winner, bare.ending], ['draw', 'material'])
  assert.equal(chess.bare(fromFen('8/8/4k3/8/8/3K1N2/8/8 w - - 0 1').board), true, 'a king and a knight cannot mate')
  assert.equal(chess.bare(fromFen('8/8/4k3/8/8/3K1R2/8/8 w - - 0 1').board), false)

  const again = newGame('chess', 'd3', A, B)
  play(again, 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1')
  assert.equal(again.status, 'active', 'the starting position has come twice')
  play(again, 'f6g8')
  assert.deepEqual([again.winner, again.ending], ['draw', 'repetition'])

  const fifty = newGame('chess', 'd4', A, B)
  fifty.pos = fromFen('7k/8/8/8/8/8/R7/K7 w - - 99 80')
  play(fifty, 'a2b2')
  assert.deepEqual([fifty.winner, fifty.ending], ['draw', 'fifty'])
})

test('giving up: the other wins; before both have moved the game is only called off', () => {
  const g = newGame('chess', 'r1', A, B)
  play(g, 'e2e4', 'e7e5')
  // Not their move: giving up is allowed at any time.
  assert.equal(applyMove(g, B, { resign: true }, {}), null)
  assert.deepEqual([g.status, g.winner, g.ending], ['finished', A, 'resign'])
  const early = newGame('chess', 'r2', A, B)
  play(early, 'e2e4')
  assert.equal(applyMove(early, A, { resign: true }, {}), null)
  assert.deepEqual([early.winner, early.ending], ['draw', 'called-off'])
})

test('the computer: always a move the rules allow; it takes a mate in one, and a queen left hanging', () => {
  const mate = { challengerId: A, opponentId: B, pos: fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1') }
  for (const level of ['medium', 'hard']) assert.deepEqual(chessMove(mate, A, level, () => 0.5), { from: sq('a1'), to: sq('a8') })
  const hanging = { challengerId: A, opponentId: B, pos: fromFen('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1') }
  assert.deepEqual(chessMove(hanging, A, 'hard'), { from: sq('d1'), to: sq('d5') })
  // Whole games between two computers, every move judged by the server.
  for (const levels of [['easy', 'medium'], ['hard', 'easy']]) {
    const g = newGame('chess', `bot-${levels[0]}`, A, B)
    for (let n = 0; n < 60 && g.status === 'active'; n += 1) {
      const who = g.turnUserId
      assert.equal(applyMove(g, who, chessMove(g, who, levels[who === A ? 0 : 1]), {}), null)
    }
    assert.equal(g.pos.board.filter((p) => p === 'K' || p === 'k').length, 2, 'both kings are still there')
  }
})
