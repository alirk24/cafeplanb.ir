// The slingshot battle (product owner, 2026-11-29): the field, the slingshots and a bomb's flight (shared/siege.js),
// and the live match the server runs (server/siegeLive.js): the countdown, soldiers marching and fighting, a throw
// bursting where it lands, and the game won at a tower. Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as siege from '../shared/siege.js'
import { TICK_MS, createSiegeLive } from '../server/siegeLive.js'
import { applyMove, awaitsMove, newGame } from '../server/games.js'

/** The same "random" numbers each run, so a test cannot pass one time and fail the next. */
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

/** A match between `a` (blue) and `b` (red), or the computer as red, on a clock the test moves itself. */
function arena({ bot = false, field = siege.FLAT_FIELD } = {}) {
  let clock = 1_000_000
  const frames = { a: [], b: [] }
  const finished = []
  const live = createSiegeLive({
    send: (id, frame) => frames[id]?.push(frame),
    loadGame: () => (finished.length ? null : { players: ['a', bot ? 'bot' : 'b'], botId: bot ? 'bot' : null, botLevel: 'hard', field }),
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
  const events = (id) => frames[id].flatMap((f) => f.events)
  return { live, frames, finished, run, events, last: (id) => frames[id].at(-1), match: () => live.matches.get('g') }
}

test('a game is live: no moves, the one invited awaited until it has begun, a field of its own', () => {
  const game = newGame('siege', 'g', 'a', 'b')
  assert.equal(game.turnUserId, null)
  assert.equal(applyMove(game, 'a', { angle: 30, power: 0.6 }, {}), 'این بازی زنده است؛ از صفحهٔ بازی بازی کن')
  assert.equal(awaitsMove(game, 'b'), true)
  assert.equal(awaitsMove(game, 'a'), false)
  game.begun = true
  assert.equal(awaitsMove(game, 'b'), false)
  assert.ok(Array.isArray(game.field.hills) && game.field.hills.length >= 1)
})

test('the field: drawn from a seed, the same from either end, flat at both towers and in front of them', () => {
  const field = siege.makeField(12345)
  assert.deepEqual(siege.makeField(12345), field)
  assert.notDeepEqual(siege.makeField(999), field)
  for (let seed = 1; seed <= 60; seed += 1) {
    const f = siege.makeField(seed * 104729)
    for (let x = 0; x <= siege.W / 2; x += 0.05) assert.ok(Math.abs(siege.groundAt(x, f) - siege.groundAt(siege.W - x, f)) < 1e-9, `seed ${seed}`)
    for (const team of ['blue', 'red']) {
      for (let d = -0.1; d <= 0.25; d += 0.05) assert.equal(siege.groundAt(siege.TOWER_X[team] + d, f), siege.GROUND, `flat by the ${team} tower`)
    }
  }
})

test('a bomb flies the same every time, lands on the ground, and a burst catches only the other side, near it', () => {
  const field = siege.makeField(42)
  const one = siege.throwFrom('blue', 35, 0.7, field)
  assert.deepEqual(siege.throwFrom('blue', 35, 0.7, JSON.parse(JSON.stringify(field))), one)
  assert.ok(one.impact && Math.abs(one.impact.y + siege.BOMB - siege.groundAt(one.impact.x, field)) < 0.02, 'it struck the ground')
  // Thrown hard and high, it leaves the field: nothing to burst.
  assert.equal(siege.throwFrom('blue', 45, 1, siege.FLAT_FIELD).impact, null)
  // Thrown straight down in front of its own tower it is not stopped by that tower as it leaves.
  assert.ok(siege.throwFrom('blue', -60, 0.3).impact)
  const at = { x: 1.5, y: siege.GROUND - siege.BOMB }
  const soldiers = [
    { id: 1, team: 'red', x: 1.5 + siege.BLAST * 0.8 },
    { id: 2, team: 'red', x: 1.5 + siege.BLAST * 1.5 },
    { id: 3, team: 'blue', x: 1.5 },
  ]
  assert.deepEqual(siege.caught(at, soldiers, 'red').map((s) => s.id), [1])
  // A burst high on a tower's top reaches no one on the ground below.
  assert.deepEqual(siege.caught({ x: 1.5, y: siege.GROUND - siege.TOWER_H }, soldiers, 'red'), [])
})

test('a match: both ready, a countdown, then soldiers march from both towers', () => {
  const { run, last, match } = arena()
  run(TICK_MS)
  assert.equal(last('a').phase, 'countdown')
  run(3200)
  assert.equal(last('a').phase, 'playing')
  run(2000)
  const teams = new Set(last('a').soldiers.map((s) => s[1]))
  assert.deepEqual([...teams].sort(), [0, 1])
  const blue = match().soldiers.find((s) => s.team === 'blue')
  assert.ok(blue.x > siege.TOWER_X.blue, 'blue marches towards the red tower')
})

test('a throw bursts where it lands, when it lands: the other side falls there, not my own; too soon after the last, refused', () => {
  const { live, run, events, match } = arena()
  run(3400)
  const m = match()
  // Stop the clock's own soldiers from coming, and set out two of theirs and one of mine where a known throw lands.
  m.soldiers = []
  m.spawnIn = { blue: 999, red: 999 }
  const flight = siege.throwFrom('blue', 40, 0.62, m.field)
  const x = flight.impact.x
  m.soldiers.push({ id: 900, team: 'red', x, speed: 0, mode: 'walk', foe: null, left: 0, dead: null })
  m.soldiers.push({ id: 901, team: 'red', x: x + siege.BLAST * 0.5, speed: 0, mode: 'walk', foe: null, left: 0, dead: null })
  m.soldiers.push({ id: 902, team: 'blue', x: x - siege.BLAST * 0.9, speed: 0, mode: 'walk', foe: null, left: 0, dead: null })
  live.handleFrame('a', { gameId: 'g', throw: { angle: 40, power: 0.62 } })
  // A second throw straight after: refused (the slingshot is reloading).
  live.handleFrame('a', { gameId: 'g', throw: { angle: 50, power: 0.5 } })
  run(TICK_MS)
  assert.equal(events('a').filter((e) => e.k === 'throw' && e.by === 'a').length, 1)
  assert.ok(!events('a').some((e) => e.k === 'boom'), 'not yet: the bomb is in the air')
  run(flight.steps * siege.STEP * 1000 + 200)
  const boom = events('a').find((e) => e.k === 'boom')
  assert.ok(boom)
  assert.deepEqual(boom.kills.sort(), [900, 901])
  assert.equal(m.soldiers.find((s) => s.id === 902).dead, null, 'my own soldier stands')
  assert.equal(m.stats.a.kills, 2)
})

test('a soldier reaching the other tower wins; the match ends', () => {
  const { run, finished, match, last } = arena()
  run(3400)
  const m = match()
  m.soldiers = [{ id: 950, team: 'red', x: siege.TOWER_X.blue + siege.TOWER_REACH + 0.005, speed: 0.08, mode: 'walk', foe: null, left: 0, dead: null }]
  m.spawnIn = { blue: 999, red: 999 }
  run(600)
  assert.deepEqual(finished, ['b'])
  assert.equal(last('a').phase, 'finished')
  assert.equal(last('a').winner, 'b')
})

test('the computer throws at the soldiers coming for its tower, and its bombs find them', () => {
  const { run, events } = arena({ bot: true, field: siege.makeField(77) })
  run(3400)
  run(60_000)
  const mine = events('a')
  const throws = mine.filter((e) => e.k === 'throw' && e.by === 'bot')
  const kills = mine.filter((e) => e.k === 'boom' && e.by === 'bot').reduce((n, e) => n + e.kills.length, 0)
  assert.ok(throws.length >= 15, `${throws.length} throws`)
  assert.ok(kills >= 5, `${kills} felled`)
})
