// Checkers (product owner, 2026-11-29): the rules (shared/checkers.js), the turn the server judges (server/games.js),
// and the computer's play (server/bot.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as ck from '../shared/checkers.js'
import { CHECKERS_QUIET_TURNS, applyMove, newGame } from '../server/games.js'
import { checkersMove } from '../server/bot.js'

const A = 'alice'
const B = 'bob'
const at = (row, col) => row * 8 + col

/** A board with only the pieces given: `{ 'row,col': piece }`. */
function board(pieces) {
  const b = Array(64).fill(null)
  for (const [where, piece] of Object.entries(pieces)) {
    const [row, col] = where.split(',').map(Number)
    b[at(row, col)] = piece
  }
  return b
}

/** How many games of `depth` turns can be played from the start: the known counts catch any slip in the rules. */
const count = (b, side, depth) => (depth === 0 ? 1 : ck.turns(b, side).reduce((n, t) => n + count(ck.apply(b, t), ck.otherSide(side), depth - 1), 0))

test('the start: twelve each on the dark squares; the rules count the same games as every other checkers program', () => {
  const b = ck.start()
  assert.deepEqual(ck.count(b, 'c'), { pieces: 12, kings: 0 })
  assert.deepEqual(ck.count(b, 'o'), { pieces: 12, kings: 0 })
  assert.ok(b.every((piece, i) => !piece || ck.isDark(i)))
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((d) => count(b, 'c', d)), [7, 49, 302, 1469, 7361, 36768])
})

test('a man moves forward only; a king any way', () => {
  const man = ck.turns(board({ '4,3': 'c' }), 'c').map((t) => t.path[0]).sort((x, y) => x - y)
  assert.deepEqual(man, [at(3, 2), at(3, 4)])
  const theirs = ck.turns(board({ '4,3': 'o' }), 'o').map((t) => t.path[0]).sort((x, y) => x - y)
  assert.deepEqual(theirs, [at(5, 2), at(5, 4)], "the other's forward is down the board")
  assert.equal(ck.turns(board({ '4,3': 'C' }), 'c').length, 4)
})

test('with a jump to be made only jumps may be played; a run of jumps is played to its end', () => {
  // One of mine can jump twice in a row; another could make a plain move, which is not allowed now.
  const b = board({ '5,2': 'c', '4,3': 'o', '2,5': 'o', '5,6': 'c' })
  const allowed = ck.turns(b, 'c')
  assert.equal(allowed.length, 1)
  assert.deepEqual(allowed[0], { from: at(5, 2), path: [at(3, 4), at(1, 6)], taken: [at(4, 3), at(2, 5)] })
  assert.equal(ck.find(allowed, at(5, 2), [at(3, 4)]), null, 'stopping after the first jump is not a turn')
  assert.equal(ck.continuing(allowed, at(5, 2), [at(3, 4)]).length, 1)
  const after = ck.apply(b, allowed[0])
  assert.equal(after[at(1, 6)], 'c')
  assert.deepEqual(ck.count(after, 'o'), { pieces: 0, kings: 0 })
  // A man does not jump backwards; a king does.
  assert.equal(ck.turns(board({ '3,2': 'c', '4,3': 'o' }), 'c').every((t) => !t.taken.length), true)
  assert.equal(ck.turns(board({ '3,2': 'C', '4,3': 'o' }), 'c')[0].taken.length, 1)
})

test('a man reaching the far row is crowned, and its turn ends there', () => {
  // It jumps onto the far row; as a king it could jump on backwards, but not in this turn.
  const b = board({ '2,1': 'c', '1,2': 'o', '1,4': 'o' })
  const allowed = ck.turns(b, 'c')
  assert.deepEqual(allowed.map((t) => t.path), [[at(0, 3)]])
  assert.equal(ck.crowns(b, allowed[0]), true)
  assert.equal(ck.apply(b, allowed[0])[at(0, 3)], 'C')
})

test('a game: the starter moves first, from the bottom; turns out of turn or against the rules are refused', () => {
  const g = newGame('checkers', 'k1', A, B)
  assert.equal(g.turnUserId, A)
  assert.equal(applyMove(g, B, { from: at(2, 1), path: [at(3, 2)] }, {}), 'نوبت تو نیست')
  assert.equal(applyMove(g, A, { from: at(5, 0), path: [at(3, 2)] }, {}), 'این حرکت در قانون چکرز مجاز نیست')
  assert.equal(applyMove(g, A, { from: at(5, 0), path: 'x' }, {}), 'حرکت معتبر نیست')
  assert.equal(applyMove(g, A, { from: at(5, 2), path: [at(4, 3)] }, {}), null)
  assert.equal(g.turnUserId, B)
  assert.equal(applyMove(g, B, { from: at(2, 5), path: [at(3, 4)] }, {}), null)
  // Now A must take; a plain move is refused, saying so.
  assert.equal(applyMove(g, A, { from: at(5, 0), path: [at(4, 1)] }, {}), 'باید مهرهٔ حریف را بزنی (و تا آخر بپری)')
  assert.equal(applyMove(g, A, { from: at(4, 3), path: [at(2, 5)] }, {}), null)
  assert.deepEqual(g.lastMove.taken, [at(3, 4)])
  assert.equal(ck.count(g.board, 'o').pieces, 11)
})

test('taking the last piece wins; so does leaving the other no move; forty turns each of kings alone is a draw', () => {
  const last = newGame('checkers', 'k2', A, B)
  last.board = board({ '5,2': 'c', '4,3': 'o' })
  assert.equal(applyMove(last, A, { from: at(5, 2), path: [at(3, 4)] }, {}), null)
  assert.deepEqual([last.status, last.winner, last.ending], ['finished', A, 'pieces'])

  const blocked = newGame('checkers', 'k3', A, B)
  // The other's man on the edge, mine about to shut it in: its one square taken, and the square beyond held too.
  blocked.board = board({ '4,7': 'o', '6,5': 'c', '6,7': 'c' })
  assert.equal(applyMove(blocked, A, { from: at(6, 7), path: [at(5, 6)] }, {}), null)
  assert.deepEqual([blocked.winner, blocked.ending], [A, 'blocked'])

  const quiet = newGame('checkers', 'k4', A, B)
  quiet.board = board({ '7,0': 'C', '0,7': 'O' })
  quiet.quiet = CHECKERS_QUIET_TURNS - 1
  assert.equal(applyMove(quiet, A, { from: at(7, 0), path: [at(6, 1)] }, {}), null)
  assert.deepEqual([quiet.winner, quiet.ending], ['draw', 'quiet'])
})

test('the computer: always a turn the rules allow; it takes the longer run of jumps when it sees it', () => {
  const g = { challengerId: A, opponentId: B, board: board({ '5,2': 'c', '4,3': 'o', '2,5': 'o', '5,6': 'c', '4,7': 'o', '0,1': 'o' }) }
  const turn = checkersMove(g, A, 'hard')
  assert.deepEqual(turn, { from: at(5, 2), path: [at(3, 4), at(1, 6)] })
  for (const levels of [['easy', 'hard'], ['medium', 'medium']]) {
    const game = newGame('checkers', `bot-${levels[0]}`, A, B)
    for (let n = 0; n < 300 && game.status === 'active'; n += 1) {
      const who = game.turnUserId
      assert.equal(applyMove(game, who, checkersMove(game, who, levels[who === A ? 0 : 1]), {}), null)
    }
    assert.ok(ck.count(game.board, 'c').pieces + ck.count(game.board, 'o').pieces <= 24)
  }
})
