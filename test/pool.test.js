// Billiards, eight-ball (product owner, 2026-11-25): the physics shared with the app (shared/pool.js), the rules
// (server/games.js) and the computer (server/bot.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEAD_SPOT, R, playShot, rack, stepWorld, stopped, worldOf } from '../shared/pool.js'
import { applyMove, newGame } from '../server/games.js'
import { poolMove } from '../server/bot.js'

/** The same "random" numbers each run, so a test cannot pass one time and fail the next. */
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

/** A game past its break, with only the given balls on the table and the groups (if any) decided. */
function table(balls, groups = { a: null, b: null }) {
  const game = newGame('pool', 'g', 'a', 'b')
  return Object.assign(game, { balls, groups, shots: 1 })
}

/** The top-right corner pocket's middle, and a spot `t` of the way from `from` to it. */
const CORNER = { x: 0.515, y: -1.015 }
const along = (from, t) => ({ x: from.x + (CORNER.x - from.x) * t, y: from.y + (CORNER.y - from.y) * t })

/** The strike that sends the cue ball at `to` at `speed`. */
const at = (from, to, speed) => {
  const d = Math.hypot(to.x - from.x, to.y - from.y)
  return { x: ((to.x - from.x) / d) * speed, y: ((to.y - from.y) / d) * speed }
}

test('the rack: sixteen balls, none touching another, the 8 in the middle of the third row', () => {
  const balls = rack()
  assert.equal(balls.length, 16)
  assert.deepEqual([...balls.map((b) => b.n)].sort((p, q) => p - q), [...Array(16).keys()])
  for (const [i, p] of balls.entries()) for (const q of balls.slice(i + 1)) assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 2 * R - 1e-9)
  const eight = balls.find((b) => b.n === 8)
  assert.equal(eight.x, 0)
})

test('a shot is played out the same way each time, so the phones replay exactly what the server decided', () => {
  const first = playShot(rack(), { x: 0.03, y: -4.5 })
  assert.deepEqual(playShot(JSON.parse(JSON.stringify(rack())), { x: 0.03, y: -4.5 }), first)
  const world = worldOf(rack())
  world[0].vx = 0.03
  world[0].vy = -4.5
  for (let n = 0; n < first.steps; n += 1) stepWorld(world)
  assert.ok(stopped(world))
  for (const b of first.end) {
    const w = world.find((x) => x.n === b.n)
    assert.ok(Math.abs(w.x - b.x) < 1e-4 && Math.abs(w.y - b.y) < 1e-4)
  }
})

test('a ball struck straight at a pocket drops; the cue ball stays up', () => {
  const cue = { n: 0, x: 0.1, y: -0.3 }
  const ball = { n: 3, ...along(cue, 0.55) }
  // Through the ball's middle towards the top-right corner pocket.
  const { dropped, firstHit } = playShot([cue, ball], at(cue, CORNER, 1.6))
  assert.equal(firstHit, 3)
  assert.deepEqual(dropped, [3])
})

test('a foul passes the turn: the cue ball down comes back to the head spot', () => {
  const game = table([
    { n: 0, x: 0.2, y: -0.6 },
    { n: 5, x: -0.3, y: 0.5 },
  ])
  // The cue ball straight into the top-right corner, touching nothing.
  assert.equal(applyMove(game, 'a', at(game.balls[0], CORNER, 2), {}), null)
  assert.equal(game.lastShot.foul, 'scratch')
  assert.equal(game.turnUserId, 'b')
  assert.deepEqual(game.balls.find((b) => b.n === 0), { n: 0, ...HEAD_SPOT })
})

test('the first ball down on an open table decides the groups, and keeps the turn', () => {
  const cue = { n: 0, x: 0.1, y: -0.3 }
  const game = table([cue, { n: 11, ...along(cue, 0.55) }, { n: 2, x: -0.3, y: 0.6 }])
  applyMove(game, 'a', at(cue, CORNER, 1.6), {})
  assert.deepEqual(game.groups, { a: 'stripes', b: 'solids' })
  assert.equal(game.turnUserId, 'a')
})

test('first touching the other side’s ball is a foul', () => {
  const cue = { n: 0, x: 0, y: 0.3 }
  const game = table([cue, { n: 12, x: 0, y: -0.2 }, { n: 3, x: 0.3, y: 0.6 }], { a: 'solids', b: 'stripes' })
  applyMove(game, 'a', { x: 0, y: -1 }, {})
  assert.equal(game.lastShot.foul, 'wrong')
  assert.equal(game.turnUserId, 'b')
})

test('the 8 down with your balls cleared wins; down before that, it loses', () => {
  const cue = { n: 0, x: 0.1, y: -0.3 }
  const eight = { n: 8, ...along(cue, 0.55) }
  const shot = at(cue, CORNER, 1.6)
  let game = table([cue, eight, { n: 12, x: -0.3, y: 0.6 }], { a: 'solids', b: 'stripes' })
  applyMove(game, 'a', shot, {})
  assert.deepEqual([game.status, game.winner], ['finished', 'a'])
  game = table([cue, eight, { n: 4, x: -0.3, y: 0.6 }], { a: 'solids', b: 'stripes' })
  applyMove(game, 'a', shot, {})
  assert.deepEqual([game.status, game.winner], ['finished', 'b'])
})

test('the computer, at every level, makes a strike the rules take, the break included', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const game = newGame('pool', 'g', 'bot', 'b')
    assert.equal(applyMove(game, 'bot', poolMove(game, 'bot', level, seeded(2)), {}), null, level)
  }
})

test('the computer, hard, pots a ball sitting over a pocket', () => {
  const game = table([
    { n: 0, x: 0, y: 0.2 },
    { n: 6, x: 0.42, y: -0.92 },
    { n: 13, x: -0.3, y: 0.6 },
  ], { a: 'solids', b: 'stripes' })
  applyMove(game, 'a', poolMove(game, 'a', 'hard', seeded(4)), {})
  assert.deepEqual(game.lastShot.dropped, [6])
})
