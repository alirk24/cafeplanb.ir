// The computer's three levels (product owner, 2026-11-25): run with `npm test`. Whole games are played between
// levels, so "harder" is measured, not assumed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { botLevel, connect4Move, dotsMove, dozMove, rpsMove } from '../server/bot.js'
import { applyMove, newGame } from '../server/games.js'

const DOZ_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
const dozWinner = (b) => {
  for (const [a, c, d] of DOZ_LINES) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a]
  return b.every(Boolean) ? 'draw' : null
}

/** One Doz game, X moving first: 'X', 'O' or 'draw'. `x` and `o` choose a cell for their mark. */
function playDoz(x, o) {
  const board = Array(9).fill(null)
  for (let turn = 'X'; ; turn = turn === 'X' ? 'O' : 'X') {
    board[(turn === 'X' ? x : o)(board, turn)] = turn
    const end = dozWinner(board)
    if (end) return end
  }
}
const randomCell = (board) => {
  const free = board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0)
  return free[Math.floor(Math.random() * free.length)]
}
const doz = (level) => (board, mark) => dozMove(board, mark, level)

test('a level from anywhere: one of the three, else medium', () => {
  assert.deepEqual(['easy', 'medium', 'hard', 'x', undefined].map(botLevel), ['easy', 'medium', 'hard', 'medium', 'medium'])
})

test('doz, hard: never loses, first or second, against any play; two hard players always draw', () => {
  for (let i = 0; i < 40; i += 1) {
    assert.notEqual(playDoz(doz('hard'), randomCell), 'O')
    assert.notEqual(playDoz(randomCell, doz('hard')), 'X')
    // Against the medium computer, which plays well, too.
    assert.notEqual(playDoz(doz('hard'), doz('medium')), 'O')
    assert.notEqual(playDoz(doz('medium'), doz('hard')), 'X')
  }
  for (let i = 0; i < 10; i += 1) assert.equal(playDoz(doz('hard'), doz('hard')), 'draw')
})

test('doz, easy: beaten by medium far more often than it wins', () => {
  let mediumWins = 0
  let easyWins = 0
  for (let i = 0; i < 200; i += 1) {
    const result = i % 2 ? playDoz(doz('medium'), doz('easy')) : playDoz(doz('easy'), doz('medium'))
    const mediumMark = i % 2 ? 'X' : 'O'
    if (result === mediumMark) mediumWins += 1
    else if (result !== 'draw') easyWins += 1
  }
  assert.ok(mediumWins > easyWins * 3, `medium ${mediumWins}, easy ${easyWins}`)
})

/** One four-in-a-row game between two choosers, `a` starting: the winner's name, or 'draw'. */
function playConnect4(a, b, names = ['a', 'b']) {
  const game = newGame('connect4', 'g', names[0], names[1])
  const players = { [names[0]]: a, [names[1]]: b }
  while (game.status === 'active') {
    const me = game.turnUserId
    const them = me === names[0] ? names[1] : names[0]
    const error = applyMove(game, me, { column: players[me](game.board, me, them) }, {})
    assert.equal(error, null)
  }
  return game.winner
}
const c4 = (level) => (board, me, them) => connect4Move(board, me, them, level)

// Measured over 100 games (2026-11-25): hard won 84, medium 4, 12 drawn. Forty games and a two-thirds bar leave
// chance a fraction of a percent to fail this; twelve games with nine to win failed about one run in three.
test('four in a row, hard: beats medium most of the time, and thinks fast enough', () => {
  let hardWins = 0
  let mediumWins = 0
  const started = Date.now()
  const GAMES = 40
  for (let i = 0; i < GAMES; i += 1) {
    const winner = i % 2 ? playConnect4(c4('hard'), c4('medium')) : playConnect4(c4('medium'), c4('hard'))
    const hard = i % 2 ? 'a' : 'b'
    if (winner === hard) hardWins += 1
    else if (winner !== 'draw') mediumWins += 1
  }
  assert.ok(hardWins >= (GAMES * 2) / 3 && hardWins > mediumWins * 4, `hard ${hardWins}, medium ${mediumWins}`)
  // Forty whole games, about half of whose moves are the hard computer's: well under a second a move.
  assert.ok(Date.now() - started < 60_000, `took ${Date.now() - started} ms`)
})

test('four in a row, easy: beaten by medium far more often than it wins', () => {
  let mediumWins = 0
  let easyWins = 0
  for (let i = 0; i < 40; i += 1) {
    const winner = i % 2 ? playConnect4(c4('medium'), c4('easy')) : playConnect4(c4('easy'), c4('medium'))
    const medium = i % 2 ? 'a' : 'b'
    if (winner === medium) mediumWins += 1
    else if (winner !== 'draw') easyWins += 1
  }
  assert.ok(mediumWins > easyWins * 2, `medium ${mediumWins}, easy ${easyWins}`)
})

/** One dots-and-boxes game between two levels, `a` starting: the winner's name, or 'draw'. */
function playDots(levelA, levelB) {
  const game = newGame('dots', 'g', 'a', 'b')
  const level = { a: levelA, b: levelB }
  while (game.status === 'active') {
    const error = applyMove(game, game.turnUserId, { line: dotsMove(game.lines, level[game.turnUserId]) }, {})
    assert.equal(error, null)
  }
  return game.winner
}

test('dots and boxes: hard beats medium more often than not, and medium beats easy', () => {
  const score = (a, b, games) => {
    let first = 0
    let second = 0
    for (let i = 0; i < games; i += 1) {
      const winner = i % 2 ? playDots(a, b) : playDots(b, a)
      const aName = i % 2 ? 'a' : 'b'
      if (winner === aName) first += 1
      else if (winner !== 'draw') second += 1
    }
    return [first, second]
  }
  const [hard, medium] = score('hard', 'medium', 120)
  assert.ok(hard > medium, `hard ${hard}, medium ${medium}`)
  const [medium2, easy] = score('medium', 'easy', 120)
  assert.ok(medium2 > easy * 2, `medium ${medium2}, easy ${easy}`)
})

test('rock, paper, scissors, hard: plays against the habit the member showed in earlier rounds', () => {
  for (let i = 0; i < 20; i += 1) {
    assert.equal(rpsMove('hard', ['rock', 'rock', 'paper']), 'paper')
    assert.equal(rpsMove('hard', ['scissors']), 'rock')
  }
  // No rounds yet, or no single habit: a fair random choice, at every level.
  const seen = new Set(Array.from({ length: 60 }, () => rpsMove('hard', ['rock', 'paper'])))
  assert.equal(seen.size, 3)
})
