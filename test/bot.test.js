import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connect4Move, dotsMove, dozMove } from '../server/bot.js'
import { C4_COLUMNS, C4_ROWS, DOTS_LINES, applyMove, newGame } from '../server/games.js'

test('doz: the computer takes a win, and otherwise blocks one', () => {
  // O to win on the top row; X threatens the middle column too.
  const winning = ['O', 'O', null, null, 'X', null, null, 'X', null]
  for (let i = 0; i < 20; i += 1) assert.equal(dozMove(winning, 'O'), 2)
  const blocking = ['X', 'X', null, null, 'O', null, null, null, null]
  for (let i = 0; i < 20; i += 1) assert.equal(dozMove(blocking, 'O'), 2)
})

test('four in a row: the computer wins when it can, blocks when it must, and never picks a full column', () => {
  const at = (row, col) => row * C4_COLUMNS + col
  const bottom = C4_ROWS - 1
  const board = Array(C4_COLUMNS * C4_ROWS).fill(null)
  for (const col of [0, 1, 2]) board[at(bottom, col)] = 'bot'
  for (let i = 0; i < 20; i += 1) assert.equal(connect4Move(board, 'bot', 'me'), 3)
  const threat = Array(C4_COLUMNS * C4_ROWS).fill(null)
  for (const col of [2, 3, 4]) threat[at(bottom, col)] = 'me'
  for (let i = 0; i < 20; i += 1) assert.ok([1, 5].includes(connect4Move(threat, 'bot', 'me')))
  const full = Array(C4_COLUMNS * C4_ROWS).fill(null)
  for (let row = 0; row < C4_ROWS; row += 1) full[at(row, 3)] = row % 2 ? 'me' : 'bot'
  for (let i = 0; i < 50; i += 1) assert.notEqual(connect4Move(full, 'bot', 'me'), 3)
})

test('dots and boxes: the computer closes a box when it can, and a whole game against it finishes', () => {
  const lines = Array(DOTS_LINES).fill(null)
  // Three sides of the top-left box (lines 0, 4, 20): the fourth (21) closes it.
  for (const l of [0, 4, 20]) lines[l] = 'me'
  for (let i = 0; i < 20; i += 1) assert.equal(dotsMove(lines), 21)

  // The computer against itself, every move through the real rules: it always picks a free line.
  const g = newGame('dots', 'd', 'a', 'b')
  for (let i = 0; i < DOTS_LINES && g.status === 'active'; i += 1) {
    assert.equal(applyMove(g, g.turnUserId, { line: dotsMove(g.lines) }, {}), null)
  }
  assert.equal(g.status, 'finished')
})
