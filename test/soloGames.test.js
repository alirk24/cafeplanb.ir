// The one-player tilt games (product owner, 2026-11-25): the members' bests on the server, and the tightrope and
// ball-and-holes physics (web/src/tightrope.ts, web/src/holes.ts). Run with `npm test`.
//
// The physics files are TypeScript, which Node reads by itself from 22.18 on. An older Node skips those tests,
// saying so, rather than failing them: they test the app, not the server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SOLO_GAMES, keepSoloBest, soloBestOf } from '../server/soloGames.js'

// Only a Node that cannot read TypeScript skips these; any other failure to load (a broken import) fails them.
const canReadTypeScript = Boolean(process.features?.typescript)
const tightrope = canReadTypeScript ? await import('../web/src/tightrope.ts') : null
const holes = canReadTypeScript ? await import('../web/src/holes.ts') : null
const skip = tightrope && holes ? false : `this Node (${process.version}) cannot read TypeScript files`

const DT = 1 / 60

test('bests: only a better score is kept; the balance time kept before the others came counts', () => {
  const user = { balanceBest: 12_000 }
  assert.deepEqual(soloBestOf(user), { balance: 12_000, tightrope: 0, holes: 0, sniper: 0 })
  assert.equal(keepSoloBest(user, 'tightrope', 4_250), null)
  assert.equal(keepSoloBest(user, 'tightrope', 1_000), null)
  assert.equal(keepSoloBest(user, 'balance', 9_000), null)
  assert.deepEqual(soloBestOf(user), { balance: 12_000, tightrope: 4_250, holes: 0, sniper: 0 })
  assert.equal(keepSoloBest(user, 'balance', 15_000), null)
  assert.equal(soloBestOf(user).balance, 15_000)
})

test('bests: an unknown game or a score out of range is refused, and nothing is kept', () => {
  const user = {}
  for (const [game, score] of [
    ['chess', 5],
    ['constructor', 5],
    ['__proto__', 5],
    ['holes', -1],
    ['holes', 2.5],
    ['holes', SOLO_GAMES.holes + 1],
    ['balance', Number.NaN],
  ]) {
    assert.ok(keepSoloBest(user, game, score), `${game} ${score} was taken`)
  }
  assert.equal(user.soloBest, undefined)
})

test('tightrope: left alone he soon falls; leaning him back keeps him walking', { skip }, () => {
  const { startState, step } = tightrope ?? {}
  const calm = () => 0.5
  let idle = startState()
  while (!idle.over && idle.time < 60) idle = step(idle, 0, DT, calm)
  assert.ok(idle.over && idle.time < 8, `idle fell after ${idle.time}`)

  // A player who tilts against the lean and its swing, as a person would.
  let s = startState()
  while (!s.over && s.time < 120) s = step(s, -(1.2 * s.lean + 0.5 * s.spin), DT)
  assert.equal(s.over, false, `fell after ${s.time}`)
  assert.ok(s.distance > 120, `walked ${s.distance}`)
})

test('tightrope: he walks faster and the wind blows harder as he goes, up to a limit', { skip }, () => {
  const { walkSpeed, windStrength, tipStrength } = tightrope ?? {}
  for (const grows of [walkSpeed, windStrength, tipStrength]) {
    assert.ok(grows(30) > grows(0))
    assert.equal(grows(1000), grows(2000))
  }
})

test('holes: every level can be got through, from a start clear of the traps', { skip }, () => {
  const { LEVELS, passable, BALL_RADIUS, HOLE_RADIUS } = holes ?? {}
  assert.ok(LEVELS.length >= 5)
  for (const [i, level] of LEVELS.entries()) {
    assert.ok(passable(level), `level ${i + 1} has no way through`)
    for (const trap of level.traps) {
      assert.ok(Math.hypot(trap.x - level.start.x, trap.y - level.start.y) > HOLE_RADIUS + BALL_RADIUS, `level ${i + 1}`)
    }
  }
})

test('holes: a wall stops the ball; a trap costs a ball and starts the level again', { skip }, () => {
  const { LEVELS, BALL_RADIUS, startState, step } = holes ?? {}
  // Level 1: the wall across the middle is above the start; tilted straight at it, the ball stops under it.
  let s = startState()
  for (let i = 0; i < 240; i += 1) s = step(s, { x: 0, y: -1 }, DT)
  const wall = LEVELS[0].walls[0]
  assert.ok(s.pos.y >= wall.y2 + BALL_RADIUS - 1e-6, `went through to ${s.pos.y}`)

  // Level 3: rolled onto its first trap.
  s = { ...startState(), level: 2, pos: { x: 0.05, y: 0.8 } }
  for (let i = 0; i < 120 && s.event !== 'fell'; i += 1) s = step(s, { x: 0, y: -0.6 }, DT)
  assert.equal(s.event, 'fell')
  assert.equal(s.lives, 2)
  assert.deepEqual(s.pos, LEVELS[2].start)
})

test('holes: into the goal moves to the next level; the last one ends the run as won', { skip }, () => {
  const { LEVELS, startState, step } = holes ?? {}
  let s = { ...startState(), pos: { ...LEVELS[0].goal } }
  s = step(s, { x: 0, y: 0 }, DT)
  assert.deepEqual([s.event, s.level, s.cleared, s.over], ['scored', 1, 1, false])
  const last = LEVELS.length - 1
  s = { ...startState(), level: last, cleared: last, pos: { ...LEVELS[last].goal } }
  s = step(s, { x: 0, y: 0 }, DT)
  assert.deepEqual([s.over, s.won, s.cleared], [true, true, LEVELS.length])
  // Three balls lost ends the run, not won.
  s = { ...startState(), lives: 1, level: 2, pos: { ...LEVELS[2].traps[0] } }
  s = step(s, { x: 0, y: 0 }, DT)
  assert.deepEqual([s.over, s.won, s.lives], [true, false, 0])
})
