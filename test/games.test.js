import { test } from 'node:test'
import assert from 'node:assert/strict'
import { C4_COLUMNS, DOTS_LINES, applyMove, awaitsMove, newGame } from '../server/games.js'

const A = 'alice'
const B = 'bob'

test('four in a row: discs drop, turns alternate, four across wins', () => {
  const g = newGame('connect4', 'g1', A, B)
  const hidden = {}
  assert.equal(applyMove(g, B, { column: 0 }, hidden), 'نوبت تو نیست')
  // A plays columns 0..3 on the bottom row; B stacks on column 6.
  for (const col of [0, 1, 2]) {
    assert.equal(applyMove(g, A, { column: col }, hidden), null)
    assert.equal(applyMove(g, B, { column: 6 }, hidden), null)
  }
  assert.equal(g.board[5 * C4_COLUMNS + 6], B, 'the first disc lands on the bottom row')
  assert.equal(g.board[3 * C4_COLUMNS + 6], B, 'the third one on top of the others')
  assert.equal(applyMove(g, A, { column: 3 }, hidden), null)
  assert.equal(g.status, 'finished')
  assert.equal(g.winner, A)
  assert.equal(applyMove(g, B, { column: 6 }, hidden), 'بازی تمام شده است')
})

test('four in a row: a full column and a bad column are refused; four down and diagonally win', () => {
  const g = newGame('connect4', 'g2', A, B)
  const h = {}
  // Column 0 filled alternately: six discs, no winner.
  for (let i = 0; i < 6; i += 1) assert.equal(applyMove(g, i % 2 ? B : A, { column: 0 }, h), null)
  assert.equal(applyMove(g, A, { column: 0 }, h), 'این ستون پر است')
  assert.equal(applyMove(g, A, { column: 9 }, h), 'ستون معتبر نیست')

  const v = newGame('connect4', 'g3', A, B)
  for (let i = 0; i < 3; i += 1) {
    applyMove(v, A, { column: 2 }, h)
    applyMove(v, B, { column: 3 }, h)
  }
  applyMove(v, A, { column: 2 }, h)
  assert.equal(v.winner, A, 'four down')

  // A diagonal rising to the right for A: (5,0) (4,1) (3,2) (2,3).
  const d = newGame('connect4', 'g4', A, B)
  const moves = [[A, 0], [B, 1], [A, 1], [B, 2], [A, 2], [B, 3], [A, 2], [B, 3], [A, 3], [B, 6], [A, 3]]
  for (const [who, col] of moves) assert.equal(applyMove(d, who, { column: col }, h), null)
  assert.equal(d.winner, A, 'diagonal')
})

test('rock paper scissors: a choice stays hidden until both chose; first to two wins', () => {
  const g = newGame('rps', 'r1', A, B)
  const hidden = {}
  assert.equal(awaitsMove(g, A), true)
  assert.equal(awaitsMove(g, B), true)
  assert.equal(applyMove(g, A, { choice: 'rock' }, hidden), null)
  assert.deepEqual(g.rounds, [], 'nothing shows after one choice')
  assert.equal(JSON.stringify(g).includes('rock'), false, 'the choice is not in the game both receive')
  assert.equal(hidden.r1[A], 'rock')
  assert.equal(awaitsMove(g, A), false)
  assert.equal(applyMove(g, A, { choice: 'paper' }, hidden), 'انتخابت را کرده‌ای؛ منتظر حریف باش')
  assert.equal(applyMove(g, B, { choice: 'scissors' }, hidden), null)
  assert.deepEqual(g.rounds[0], { picks: { [A]: 'rock', [B]: 'scissors' }, winner: A })
  assert.equal(hidden.r1, undefined, 'shown choices leave the hidden store')
  // A draw counts for no one.
  applyMove(g, A, { choice: 'paper' }, hidden)
  applyMove(g, B, { choice: 'paper' }, hidden)
  assert.equal(g.rounds[1].winner, 'draw')
  assert.equal(g.status, 'active')
  applyMove(g, B, { choice: 'rock' }, hidden)
  applyMove(g, A, { choice: 'paper' }, hidden)
  assert.equal(g.status, 'finished')
  assert.equal(g.winner, A)
  assert.deepEqual(g.score, { [A]: 2, [B]: 0 })
  assert.equal(applyMove(newGame('rps', 'r2', A, B), A, { choice: 'lizard' }, hidden), 'سنگ، کاغذ یا قیچی را انتخاب کن')
})

test('dots and boxes: closing a box scores it and moves again; the most boxes win', () => {
  const g = newGame('dots', 'd1', A, B)
  const h = {}
  // The top-left box: horizontal lines 0 and 4, vertical lines 20 and 21.
  assert.equal(applyMove(g, A, { line: 0 }, h), null)
  assert.equal(g.turnUserId, B)
  assert.equal(applyMove(g, B, { line: 4 }, h), null)
  assert.equal(applyMove(g, A, { line: 20 }, h), null)
  assert.equal(applyMove(g, B, { line: 21 }, h), null)
  assert.equal(g.boxes[0], B, 'B closed it')
  assert.equal(g.turnUserId, B, 'and goes again')
  assert.equal(applyMove(g, B, { line: 21 }, h), 'این خط کشیده شده')
  assert.equal(applyMove(g, A, { line: 1 }, h), 'نوبت تو نیست')

  // Every remaining line, whoever's turn it is: the game ends with each box owned and a winner by count.
  for (let line = 0; line < DOTS_LINES; line += 1) {
    if (g.lines[line]) continue
    assert.equal(applyMove(g, g.turnUserId, { line }, h), null)
  }
  assert.equal(g.status, 'finished')
  assert.ok(g.boxes.every(Boolean))
  const a = g.boxes.filter((o) => o === A).length
  const b = g.boxes.filter((o) => o === B).length
  assert.equal(g.winner, a === b ? 'draw' : a > b ? A : B)
})
