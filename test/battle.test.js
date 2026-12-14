// The tower battle (product owner, 2026-11-25): what a shot hits (shared/battle.js), and the live match the server
// runs (server/battleLive.js): the countdown, soldiers marching and fighting, a shot judged by what the shooter's
// phone showed, and the game won at a tower. Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DIR, RELOAD_SECONDS, TOWER_X, bodyInView, hitInView, laneOf, project } from '../shared/battle.js'
import { TICK_MS, createBattleLive } from '../server/battleLive.js'
import { applyMove, awaitsMove, newGame } from '../server/games.js'

/** The same "random" numbers each run, so a test cannot pass one time and fail the next. */
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

/** A match between `a` (blue) and `b` (red), or the computer as red, on a clock the test moves itself. */
function arena({ bot = false } = {}) {
  let clock = 1_000_000
  const frames = { a: [], b: [] }
  const finished = []
  const live = createBattleLive({
    send: (id, frame) => frames[id]?.push(frame),
    // As the server's: a game over is no longer one being played.
    loadGame: () => (finished.length ? null : { players: ['a', bot ? 'bot' : 'b'], botId: bot ? 'bot' : null, botLevel: 'medium' }),
    onFinish: (gameId, winner) => finished.push(winner),
    now: () => clock,
    rand: seeded(7),
    autoTick: false,
  })
  const run = (ms, keepTalking = true) => {
    for (let t = 0; t < ms; t += TICK_MS) {
      clock += TICK_MS
      if (keepTalking) {
        live.handleFrame('a', { gameId: 'g', ready: true })
        if (!bot) live.handleFrame('b', { gameId: 'g', ready: true })
      }
      live.tick()
    }
  }
  return { live, frames, finished, run, last: (id) => frames[id].at(-1) }
}

test('a shot at the head is a headshot, at the trunk a hit, above the head a miss', () => {
  const b = bodyInView('blue', 1, 0.3)
  assert.equal(hitInView('blue', 1, 0.3, b.head), 'head')
  assert.equal(hitInView('blue', 1, 0.3, { x: b.head.x, y: (b.neck.y + b.hip.y) / 2 }), 'body')
  assert.equal(hitInView('blue', 1, 0.3, { x: b.head.x, y: b.head.y - b.size * 0.4 }), null)
})

test('the field in depth: the other tower far off on the horizon, a soldier smaller the further he is', () => {
  const near = project('blue', TOWER_X.blue + 0.1)
  const far = project('blue', TOWER_X.red)
  assert.ok(far.scale < near.scale / 5)
  assert.ok(far.y < near.y, 'further is higher up the picture, towards the horizon')
  // Each player sees from their own tower: the same soldier is near to one, far to the other.
  assert.ok(project('red', TOWER_X.blue + 0.1).scale < project('blue', TOWER_X.blue + 0.1).scale)
  // A soldier's lane is the same on every phone.
  assert.equal(laneOf(7), laneOf(7))
  assert.ok(Math.abs(laneOf(7)) <= 0.8)
})

test('a game is live: no moves, the one invited awaited until it has begun', () => {
  const game = newGame('battle', 'g', 'a', 'b')
  assert.ok(awaitsMove(game, 'b'))
  assert.notEqual(applyMove(game, 'a', {}, {}), null)
  game.begun = true
  assert.ok(!awaitsMove(game, 'b'))
})

test('both ready: a countdown, then soldiers come out of both towers and march at each other', () => {
  const { live, run, last } = arena()
  live.handleFrame('a', { gameId: 'g', ready: true })
  run(TICK_MS, false)
  assert.equal(last('a').phase, 'waiting')
  run(TICK_MS)
  assert.equal(last('a').phase, 'countdown')
  run(3500)
  assert.equal(last('a').phase, 'playing')
  run(3000)
  const soldiers = last('b').soldiers
  for (const team of [0, 1]) {
    const mine = soldiers.filter((s) => s[1] === team)
    assert.ok(mine.length > 0)
    // Each has left his tower, the way of the other tower.
    const tower = team === 0 ? TOWER_X.blue : TOWER_X.red
    assert.ok(mine.every((s) => (s[2] - tower) * (team === 0 ? 1 : -1) > 0))
  }
})

test('left alone, the soldiers fight it out until one reaches a tower: that side wins', () => {
  const { run, finished, last } = arena()
  run(4000)
  run(12 * 60 * 1000)
  assert.equal(finished.length, 1)
  assert.ok(['a', 'b'].includes(finished[0]))
  const end = last('a')
  assert.equal(end.phase, 'finished')
  assert.ok(end.events.some((e) => e.k === 'reach'))
  assert.equal(end.winner, finished[0])
})

test('a shot is judged by the soldiers as the shooter saw them; only the other side can be hit; the bolt must be worked', () => {
  const { live, run, last } = arena()
  run(4000)
  // Wait until a red soldier is out on the field.
  let frame
  for (let i = 0; i < 100; i += 1) {
    run(TICK_MS)
    frame = last('a')
    if (frame.soldiers.some((s) => s[1] === 1 && s[4] === 0)) break
  }
  const red = frame.soldiers.find((s) => s[1] === 1 && s[4] === 0)
  const blue = frame.soldiers.find((s) => s[1] === 0 && s[4] === 0)
  // Blue aims at the red soldier's head where its phone drew him: a twentieth of a second past the frame.
  const ahead = 0.05
  const x = red[2] + DIR.red * red[3] * ahead
  live.handleFrame('a', { gameId: 'g', shot: { ...bodyInView('blue', x, laneOf(red[0])).head, tick: frame.tick, ahead } })
  run(TICK_MS)
  const shot = last('a').events.find((e) => e.k === 'shot')
  assert.deepEqual([shot.by, shot.hit, shot.s], ['a', 2, red[0]])
  assert.deepEqual(last('a').stats.a, { kills: 1, heads: 1 })
  // Straight away again: still working the bolt, nothing happens.
  live.handleFrame('a', { gameId: 'g', shot: { ...bodyInView('blue', blue[2], laneOf(blue[0])).head, tick: frame.tick, ahead: 0 } })
  run(TICK_MS)
  assert.ok(!last('a').events.some((e) => e.k === 'shot'))
  // Once it is ready, a shot at one of blue's own soldiers passes over him.
  run(RELOAD_SECONDS * 1000)
  const now = last('a')
  const own = now.soldiers.find((s) => s[1] === 0 && s[4] !== 2)
  live.handleFrame('a', { gameId: 'g', shot: { ...bodyInView('blue', own[2], laneOf(own[0])).head, tick: now.tick, ahead: 0 } })
  run(TICK_MS)
  assert.equal(last('a').events.find((e) => e.k === 'shot').hit, 0)
})

test('a player gone quiet pauses the battle, and it goes on when both are back', () => {
  const { run, last } = arena()
  run(4000)
  run(2000)
  const time = last('a').time
  run(4000, false)
  assert.equal(last('a').phase, 'waiting')
  assert.ok(last('a').time - time < 3.5, 'the battle stood still')
  run(4500)
  assert.equal(last('a').phase, 'playing')
})

test('against the computer, it snipes the human side’s soldiers', () => {
  const { run, last, frames } = arena({ bot: true })
  run(4000)
  run(60 * 1000)
  const shots = frames.a.flatMap((f) => f.events).filter((e) => e.k === 'shot' && e.by === 'bot')
  assert.ok(shots.length > 5)
  assert.ok(last('a').stats.bot.kills > 0)
})
