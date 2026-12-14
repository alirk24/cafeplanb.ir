// Football with discs (product owner, 2026-11-25): the physics shared with the app (shared/soccer.js), the rules
// (server/games.js) and the computer (server/bot.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BALL_RADIUS, GOALS_TO_WIN, HALF_LENGTH, MOST_SHOT, PIECE_RADIUS, kickOff, placeForShot, playShot, startShot, stepWorld, stopped, worldOf } from '../shared/soccer.js'
import { applyMove, awaitsMove, newGame } from '../server/games.js'
import { soccerMove } from '../server/bot.js'

/** The same "random" numbers each run, so a test cannot pass one time and fail the next. */
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

/**
 * A lineup with the ball and one piece of each side where a test wants them; the others out of the way, in a
 * column down each side of the pitch.
 */
function lineup(ball, aPiece, bPiece = { x: 0.8, y: -1.2 }) {
  const column = (x, sign) => [0.3, 0.6, 0.9, 1.2].map((y) => ({ x, y: y * sign }))
  return { pieces: { a: [aPiece, ...column(0.78, 1)], b: [bPiece, ...column(-0.78, -1)] }, ball }
}

test('a game starts from the kick-off, the challenger to shoot', () => {
  const game = newGame('soccer', 'g', 'a', 'b')
  assert.deepEqual(game.ball, { x: 0, y: 0 })
  assert.equal(game.pieces.a.length, 5)
  // The two sides stand as each other's mirror image.
  game.pieces.a.forEach((p, i) => assert.deepEqual(game.pieces.b[i], { x: -p.x || 0, y: -p.y }))
  assert.equal(game.turnUserId, 'a')
  assert.ok(awaitsMove(game, 'a'))
  assert.ok(!awaitsMove(game, 'b'))
})

test('a shot is played out the same way each time, so the phones replay exactly what the server decided', () => {
  const start = kickOff('a', 'b')
  const first = playShot(start, 'a', 'b', 4, { x: -1.2, y: -2.6 })
  const again = playShot(JSON.parse(JSON.stringify(start)), 'a', 'b', 4, { x: -1.2, y: -2.6 })
  assert.deepEqual(again, first)
  // Played step by step, as the app does, it ends in the same places.
  const world = startShot(worldOf(start, 'a', 'b'), 4, { x: -1.2, y: -2.6 })
  for (let n = 0; n < first.steps; n += 1) stepWorld(world)
  assert.ok(stopped(world))
  assert.ok(Math.abs(world[10].x - first.end.ball.x) < 1e-4 && Math.abs(world[10].y - first.end.ball.y) < 1e-4)
})

test('the ball struck straight at the open goal goes in, and stays out of a wall', () => {
  // The challenger's piece just behind the ball, the goal (top) open in front.
  const start = lineup({ x: 0, y: -0.9 }, { x: 0, y: -0.6 })
  assert.equal(playShot(start, 'a', 'b', 0, { x: 0, y: -2.5 }).goal, 'top')
  // Struck at the side wall instead, it bounces back onto the pitch.
  const wide = playShot(start, 'a', 'b', 0, { x: 2.5, y: -0.05 })
  assert.equal(wide.goal, null)
  assert.ok(Math.abs(wide.end.ball.x) < 1 && Math.abs(wide.end.ball.y) < HALF_LENGTH)
})

test('a shot passes the turn; a goal counts, and the side that let it in kicks off', () => {
  const game = newGame('soccer', 'g', 'a', 'b')
  assert.equal(applyMove(game, 'b', { piece: 0, x: 0, y: 1 }, {}), 'نوبت تو نیست')
  assert.equal(applyMove(game, 'a', { piece: 9, x: 0, y: -1 }, {}), 'مهرهٔ معتبر نیست')
  assert.equal(applyMove(game, 'a', { piece: 0, x: 0.01, y: 0 }, {}), 'ضربه خیلی آرام بود')
  assert.equal(applyMove(game, 'a', { piece: 1, x: 0.3, y: 0 }, {}), null)
  assert.equal(game.turnUserId, 'b')
  assert.equal(game.lastShot.by, 'a')
  // A goal for b: their piece behind the ball, near the bottom goal.
  Object.assign(game, lineup({ x: 0, y: 0.9 }, { x: -0.8, y: 0.2 }, { x: 0, y: 0.6 }))
  assert.equal(applyMove(game, 'b', { piece: 0, x: 0, y: 2.5 }, {}), null)
  assert.equal(game.lastShot.goal, 'b')
  assert.equal(game.score.b, 1)
  assert.deepEqual({ pieces: game.pieces, ball: game.ball }, kickOff('a', 'b'))
  assert.equal(game.turnUserId, 'a')
})

test(`${GOALS_TO_WIN} goals win the game`, () => {
  const game = newGame('soccer', 'g', 'a', 'b')
  game.score.a = GOALS_TO_WIN - 1
  Object.assign(game, lineup({ x: 0, y: -0.9 }, { x: 0, y: -0.6 }))
  assert.equal(applyMove(game, 'a', { piece: 0, x: 0, y: -2.5 }, {}), null)
  assert.equal(game.status, 'finished')
  assert.equal(game.winner, 'a')
  assert.equal(applyMove(game, 'b', { piece: 0, x: 0, y: 1 }, {}), 'بازی تمام شده است')
})

test('a shot harder than the hardest is played at the hardest', () => {
  const game = newGame('soccer', 'g', 'a', 'b')
  applyMove(game, 'a', { piece: 1, x: 40, y: 0 }, {})
  assert.ok(Math.abs(Math.hypot(game.lastShot.shot.x, game.lastShot.shot.y) - MOST_SHOT) < 1e-9)
})

test('the computer, at every level, makes a shot the rules take', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const game = newGame('soccer', 'g', 'a', 'bot')
    applyMove(game, 'a', { piece: 0, x: 0.4, y: -0.3 }, {})
    const move = soccerMove(game, 'bot', level, seeded(3))
    assert.equal(applyMove(game, 'bot', move, {}), null, level)
  }
})

test('the computer, hard, scores when the goal is there for the taking', () => {
  const game = newGame('soccer', 'g', 'bot', 'b')
  Object.assign(game, lineup({ x: 0.1, y: -0.8 }, { x: 0.3, y: -0.4 }))
  game.pieces = { bot: game.pieces.a, b: game.pieces.b }
  applyMove(game, 'bot', soccerMove(game, 'bot', 'hard', seeded(5)), {})
  assert.equal(game.lastShot.goal, 'bot')
})

test('passes: the ball on to another of your own pieces lets you shoot again, three times in a row at most', () => {
  // My piece 0 just behind the ball, my piece 1 straight ahead of it; the other side out of the way.
  const passing = () => {
    const pieces = {
      a: [{ x: 0, y: 0.6 }, { x: 0, y: -0.1 }, { x: 0.78, y: 0.6 }, { x: 0.78, y: 0.9 }, { x: 0.78, y: 1.2 }],
      b: [{ x: -0.78, y: -0.3 }, { x: -0.78, y: -0.6 }, { x: -0.78, y: -0.9 }, { x: -0.78, y: -1.2 }, { x: 0.78, y: -1.2 }],
    }
    return { pieces, ball: { x: 0, y: 0.35 } }
  }
  const shot = { piece: 0, x: 0, y: -1.6 }
  assert.equal(playShot(passing(), 'a', 'b', 0, { x: shot.x, y: shot.y }).pass, true, 'the ball reaches piece 1')

  const game = newGame('soccer', 'g', 'a', 'b')
  for (let n = 1; n <= 3; n += 1) {
    Object.assign(game, passing())
    assert.equal(applyMove(game, 'a', shot, {}), null)
    assert.equal(game.turnUserId, 'a', `pass ${n}: the same player shoots again`)
    assert.equal(game.passes, n)
    assert.equal(game.lastShot.pass, true)
  }
  // A fourth pass in a row: the turn goes over all the same.
  Object.assign(game, passing())
  assert.equal(applyMove(game, 'a', shot, {}), null)
  assert.equal(game.turnUserId, 'b')
  assert.equal(game.passes, 0)
  assert.equal(game.lastShot.pass, false)

  // The ball touching one of the other side's pieces first is no pass.
  const blocked = passing()
  blocked.pieces.b[0] = { x: 0, y: 0.1 }
  assert.equal(playShot(blocked, 'a', 'b', 0, { x: shot.x, y: shot.y }).pass, false)
  // Nor is striking the ball alone, with none of mine in its way.
  const alone = passing()
  alone.pieces.a[1] = { x: -0.5, y: 1.3 }
  assert.equal(playShot(alone, 'a', 'b', 0, { x: shot.x, y: shot.y }).pass, false)
})

test('a pass is kept: the piece it reached moves on, the ball stays at its feet, here and in the replay alike', () => {
  const pieces = {
    a: [{ x: 0, y: 0.6 }, { x: 0, y: -0.1 }, { x: 0.78, y: 0.6 }, { x: 0.78, y: 0.9 }, { x: 0.78, y: 1.2 }],
    b: [{ x: -0.78, y: -0.3 }, { x: -0.78, y: -0.6 }, { x: -0.78, y: -0.9 }, { x: -0.78, y: -1.2 }, { x: 0.78, y: -1.2 }],
  }
  const start = { pieces, ball: { x: 0, y: 0.35 } }
  const shot = { x: 0, y: -2.6 }
  const result = playShot(start, 'a', 'b', 0, shot)
  assert.equal(result.pass, true)
  // The ball stays against the receiver (piece 1), touching it, not bounced off away from it.
  const receiver = result.end.pieces.a[1]
  const apart = Math.hypot(result.end.ball.x - receiver.x, result.end.ball.y - receiver.y)
  assert.ok(apart < PIECE_RADIUS + BALL_RADIUS + 0.01, `ball ${apart.toFixed(3)} from the receiver`)
  // The phones' replay, step by step, takes the pass at the same step and ends in the same places.
  const world = startShot(worldOf(start, 'a', 'b'), 0, shot)
  let trappedAt = null
  for (let n = 0; n < result.steps; n += 1) {
    const step = stepWorld(world)
    if (step.trapped !== null) trappedAt = step.trapped
  }
  assert.equal(trappedAt, 1)
  // The receiver was not stopped dead: the ball's knock moved it on from where it stood.
  assert.ok(Math.hypot(receiver.x - pieces.a[1].x, receiver.y - pieces.a[1].y) > 0.01, 'the receiver moved on')
  assert.ok(Math.abs(world[10].x - result.end.ball.x) < 1e-4 && Math.abs(world[10].y - result.end.ball.y) < 1e-4)
  // Without the pass (struck as hard, the receiver moved off its line), the ball runs on.
  const away = playShot({ ...start, pieces: { ...pieces, a: pieces.a.map((p, i) => (i === 1 ? { x: -0.5, y: 1.3 } : p)) } }, 'a', 'b', 0, shot)
  assert.equal(away.pass, false)
  assert.ok(away.end.ball.y < -0.4, 'the ball travels on up the pitch')
})

test("after a pass that keeps the turn, the ball is set at the receiver's feet on the side facing the goal", () => {
  const pieces = {
    a: [{ x: 0, y: 0.6 }, { x: 0.2, y: -0.1 }, { x: 0.78, y: 0.6 }, { x: 0.78, y: 0.9 }, { x: 0.78, y: 1.2 }],
    b: [{ x: -0.78, y: -0.3 }, { x: -0.78, y: -0.6 }, { x: -0.78, y: -0.9 }, { x: -0.78, y: -1.2 }, { x: 0.78, y: -1.2 }],
  }
  // The challenger ('a') attacks the goal at y = -1.5: the ball goes between piece 1 and that goal.
  const spot = placeForShot({ pieces, ball: { x: 0.3, y: 0.2 } }, 'a', 'b', 1)
  const r = PIECE_RADIUS + BALL_RADIUS
  assert.ok(Math.abs(Math.hypot(spot.x - 0.2, spot.y + 0.1) - r) < 0.01, 'touching the receiver')
  assert.ok(spot.y < -0.1 - r * 0.8, 'on the goal side of it')
  // That side taken by another piece: turned a little, still free and still towards the goal.
  const blocked = { ...pieces, b: pieces.b.map((p, i) => (i === 0 ? { x: 0.19, y: -0.4 } : p)) }
  const around = placeForShot({ pieces: blocked, ball: { x: 0.3, y: 0.2 } }, 'a', 'b', 1)
  assert.ok(Math.hypot(around.x - 0.19, around.y + 0.4) >= r - 1e-6, 'clear of the piece in the way')
  assert.ok(around.y < -0.1, 'still towards the goal')

  // In a game: a pass that keeps the turn leaves the ball ahead of the receiver.
  const game = newGame('soccer', 'g', 'a', 'b')
  Object.assign(game, { pieces: { a: [{ x: 0, y: 0.6 }, { x: 0, y: -0.1 }, ...pieces.a.slice(2)], b: pieces.b }, ball: { x: 0, y: 0.35 } })
  assert.equal(applyMove(game, 'a', { piece: 0, x: 0, y: -1.6 }, {}), null)
  assert.equal(game.turnUserId, 'a')
  const receiver = game.pieces.a[1]
  assert.deepEqual(game.ball, game.lastShot.placed)
  assert.ok(game.ball.y < receiver.y, 'the ball is between the receiver and the goal it attacks')
})
