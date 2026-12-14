// Backgammon (product owner, 2026-11-25): the rules (shared/backgammon.js), the turn the server judges and its
// dice (server/games.js), and the computer's play (server/bot.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as bg from '../shared/backgammon.js'
import { applyMove, newGame } from '../server/games.js'
import { backgammonMove } from '../server/bot.js'

/** A board with only the checkers given: `{ point: count }`, positive the challenger's, negative the other's. */
function board(points, extra = {}) {
  const pos = { points: Array(24).fill(0), bar: { c: 0, o: 0 }, off: { c: 0, o: 0 }, ...extra }
  for (const [at, n] of Object.entries(points)) pos.points[Number(at)] = n
  return pos
}

const key = (moves) => moves.map((m) => `${m.from}>${m.to}`).join(' ')

test('the start: fifteen each, 167 pips to go each, mirrored', () => {
  const pos = bg.start()
  const count = (side) => pos.points.reduce((sum, _, i) => sum + bg.mine(pos, side, i), 0)
  assert.equal(count('c'), 15)
  assert.equal(count('o'), 15)
  assert.equal(bg.pips(pos, 'c'), 167)
  assert.equal(bg.pips(pos, 'o'), 167)
})

test('a point held by two or more of the other is closed; a lone one is hit and goes to the bar', () => {
  const pos = board({ 10: 1, 7: -2, 6: -1 })
  const moves = bg.singleMoves(pos, 'c', 3)
  assert.deepEqual(moves, [], 'point 7 is closed')
  const hit = bg.singleMoves(pos, 'c', 4)
  assert.equal(hit.length, 1)
  assert.equal(hit[0].hit, true)
  const after = bg.apply(pos, 'c', hit[0])
  assert.equal(after.points[6], 1)
  assert.equal(after.bar.o, 1)
})

test('a checker on the bar must come in first, on the far side', () => {
  const pos = board({ 12: 3, 20: -2 }, { bar: { c: 1, o: 0 } })
  // c comes in at 24 - die: a 4 lands on 20, closed; a 3 on 21.
  assert.deepEqual(bg.singleMoves(pos, 'c', 4), [])
  assert.deepEqual(bg.singleMoves(pos, 'c', 3).map((m) => `${m.from}>${m.to}`), ['bar>21'])
  // o comes in at die - 1.
  const theirs = board({ 3: -2 }, { bar: { c: 0, o: 1 } })
  assert.deepEqual(bg.singleMoves(board({ 3: 2 }, { bar: { c: 0, o: 1 } }), 'o', 4), [], 'closed by two of the other')
  assert.deepEqual(bg.singleMoves(theirs, 'o', 4).map((m) => `${m.from}>${m.to}`), ['bar>3'])
})

test('bearing off: only with all at home; exact, or a higher die from the farthest point', () => {
  const home = board({ 4: 2, 1: 1 })
  assert.deepEqual(bg.singleMoves(home, 'c', 5).map((m) => `${m.from}>${m.to}`), ['4>off'])
  assert.deepEqual(bg.singleMoves(home, 'c', 6).map((m) => `${m.from}>${m.to}`), ['4>off'], 'a 6 takes the farthest')
  assert.ok(bg.singleMoves(home, 'c', 2).some((m) => m.from === 1 && m.to === 'off'))
  assert.ok(!bg.singleMoves(home, 'c', 2).some((m) => m.from === 4 && m.to === 'off'), 'a 2 does not bear off from 5 away')
  const notYet = board({ 4: 2, 8: 1 })
  assert.ok(!bg.singleMoves(notYet, 'c', 5).some((m) => m.to === 'off'), 'one is still outside home')
  const theirs = board({ 21: -1 })
  assert.deepEqual(bg.singleMoves(theirs, 'o', 3).map((m) => `${m.from}>${m.to}`), ['21>off'])
})

test('a turn uses both dice when it can, four moves with a double', () => {
  const allowed = bg.turns(bg.start(), 'c', [3, 1])
  assert.ok(allowed.length > 0)
  for (const t of allowed) assert.equal(t.length, 2)
  assert.ok(bg.isAllowed(allowed, [{ from: 7, to: 4, die: 3 }, { from: 5, to: 4, die: 1 }]), 'making the 5-point')
  const doubles = bg.turns(bg.start(), 'c', [6, 6])
  for (const t of doubles) assert.equal(t.length, 4)
})

test('when only one die can be played, it must be the higher one', () => {
  // One checker at 13 (point 14): a 6 to 7 then a 5 is blocked, a 5 to 8 then a 6 is blocked; each alone is open.
  const pos = board({ 13: 1, 2: -2, 1: -2 })
  const allowed = bg.turns(pos, 'c', [6, 5])
  assert.deepEqual(allowed.map(key), ['13>7'])
})

test('no move at all: the turn is empty', () => {
  const pos = board({ 3: 1 }, { bar: { c: 1, o: 0 } })
  for (const at of [18, 19, 20, 21, 22, 23]) pos.points[at] = -2
  assert.deepEqual(bg.turns(pos, 'c', [2, 5]), [[]])
})

test('a game: the opening throw, a roll, a turn judged, and a throw with no move passing the turn', () => {
  const game = newGame('backgammon', 'g', 'a', 'b')
  assert.notEqual(game.opening.a, game.opening.b, 'no tie to begin')
  const starter = game.opening.a > game.opening.b ? 'a' : 'b'
  assert.equal(game.turnUserId, starter)
  assert.deepEqual(game.dice, [Math.max(game.opening.a, game.opening.b), Math.min(game.opening.a, game.opening.b)])
  const other = starter === 'a' ? 'b' : 'a'
  assert.equal(applyMove(game, other, { roll: true }), 'نوبت تو نیست')
  assert.equal(applyMove(game, starter, { roll: true }), 'تاس‌ها را ریخته‌ای')
  assert.equal(applyMove(game, starter, { moves: [{ from: 0, to: 'off', die: 1 }] }), 'این حرکت در قانون تخته مجاز نیست')
  const side = starter === 'a' ? 'c' : 'o'
  const turn = bg.turns(game.board, side, game.dice)[0]
  assert.equal(applyMove(game, starter, { moves: turn.map(({ from, to, die }) => ({ from, to, die })) }), null)
  assert.equal(game.turnUserId, other)
  assert.equal(game.dice, null)
  assert.equal(game.lastTurn.by, starter)
  assert.equal(game.lastTurn.moves.length, turn.length)
  assert.equal(applyMove(game, other, { moves: [] }), 'اول تاس بریز')
  assert.equal(applyMove(game, other, { roll: true }), null)
  assert.equal(game.lastRoll.by, other)
  assert.ok(game.lastRoll.dice.every((d) => d >= 1 && d <= 6))
})

test('a throw that cannot be played passes the turn at once', () => {
  const game = newGame('backgammon', 'g', 'a', 'b')
  game.turnUserId = 'a'
  game.dice = null
  // a on the bar, b's home board closed: no throw can come in.
  game.board = board({ 3: 14 }, { bar: { c: 1, o: 0 } })
  for (const at of [18, 19, 20, 21, 22, 23]) game.board.points[at] = -2
  game.board.points[0] = -3
  assert.equal(applyMove(game, 'a', { roll: true }), null)
  assert.equal(game.lastRoll.passed, true)
  assert.equal(game.turnUserId, 'b')
  assert.deepEqual(game.lastTurn.moves, [])
})

test('bearing off the fifteenth wins; none off for the loser is a gammon (مارس)', () => {
  const game = newGame('backgammon', 'g', 'a', 'b')
  game.turnUserId = 'a'
  game.dice = [1, 2]
  game.board = board({ 0: 1, 1: 1, 12: -15 }, { off: { c: 13, o: 0 } })
  assert.equal(applyMove(game, 'a', { moves: [{ from: 1, to: 'off', die: 2 }, { from: 0, to: 'off', die: 1 }] }), null)
  assert.equal(game.status, 'finished')
  assert.equal(game.winner, 'a')
  assert.equal(game.winKind, 2)
})

test('the computer plays whole games by the rules, and a hard one beats an easy one more often than not', () => {
  let hardWins = 0
  const N = 30
  for (let n = 0; n < N; n += 1) {
    const game = newGame('backgammon', `g${n}`, 'a', 'b')
    let moves = 0
    while (game.status === 'active' && moves < 3000) {
      const who = game.turnUserId
      assert.equal(applyMove(game, who, backgammonMove(game, who, who === 'a' ? 'hard' : 'easy')), null)
      moves += 1
    }
    assert.equal(game.status, 'finished')
    if (game.winner === 'a') hardWins += 1
  }
  assert.ok(hardWins > N / 2, `hard won ${hardWins} of ${N}`)
})

test("the moves in hand are let go once the turn is played: laid over the new board again they would move twice", () => {
  const g = newGame('backgammon', 'bg-hand', 'alice', 'bob')
  const mover = g.turnUserId
  const side = mover === 'alice' ? 'c' : 'o'
  const before = g.board
  const keyBefore = bg.handKey(g)
  const turn = bg.turns(g.board, side, g.dice)[0]
  assert.equal(applyMove(g, mover, { moves: turn }, {}), null)
  // The board the server sends holds the moves; the key the app keeps its own moves under is a new one.
  assert.deepEqual(g.board, turn.reduce((pos, m) => bg.apply(pos, side, m), before))
  assert.notEqual(bg.handKey(g), keyBefore)
  // And again when the other player throws: each throw of each turn has its own.
  const keyPlayed = bg.handKey(g)
  assert.equal(applyMove(g, g.turnUserId, { roll: true }, {}), null)
  assert.notEqual(bg.handKey(g), keyPlayed)
  // Fifteen checkers each, wherever they are, all the way through a game played by the rules.
  const total = (pos, s) => pos.points.reduce((sum, _, i) => sum + bg.mine(pos, s, i), 0) + pos.bar[s] + pos.off[s]
  for (let n = 0; n < 400 && g.status === 'active'; n += 1) {
    const who = g.turnUserId
    const move = g.dice ? { moves: bg.turns(g.board, who === 'alice' ? 'c' : 'o', g.dice)[0] } : { roll: true }
    assert.equal(applyMove(g, who, move, {}), null)
    assert.equal(total(g.board, 'c'), 15)
    assert.equal(total(g.board, 'o'), 15)
  }
})
