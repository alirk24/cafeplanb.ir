// The sniper (product owner, 2026-11-25): what a shot strikes (a head, a body, glass, a wall, a barrel, the sky),
// the bullet's flight and drop over distance, the bolt and the magazine, and the round's clock (web/src/sniper.ts).
// Run with `npm test`. TypeScript, which Node reads by itself from 22.18 on; an older Node skips these tests.
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Only a Node that cannot read TypeScript skips these; any other failure to load (a broken import) fails them.
const canReadTypeScript = Boolean(process.features?.typescript)
const sniper = canReadTypeScript ? await import('../web/src/sniper.ts') : null
const skip = sniper ? false : `this Node (${process.version}) cannot read TypeScript files`

/** The same "random" numbers each run. */
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

/** Runs the round on for `seconds`, collecting what happened. */
function run(s, seconds) {
  const events = []
  for (let t = 0; t < seconds; t += 1 / 60) events.push(...sniper.step(s, 1 / 60, seeded(9)))
  return events
}

/**
 * A round with nobody about but one figure standing on walkway `way` at x, and the crosshair put on `target(figure)`
 * (allowing for the breath, and for the drop at that distance when `allowDrop`).
 */
function roundWith(way, x, target, allowDrop = true) {
  const { startState, sway, dropAt, WALKWAYS } = sniper
  const s = startState(seeded(1))
  s.figures = [{ id: 1, x, way, dir: 1, mode: 'stand', left: 99, speed: 0, stride: 0, dead: null }]
  s.barrels = []
  const p = target(s.figures[0])
  const drift = sway(s.time)
  const drop = allowDrop ? dropAt(WALKWAYS[way].dist) : 0
  s.aim = { x: p.x - drift.x, y: p.y - drift.y - drop }
  return s
}

const STREET = () => sniper.WALKWAYS.length - 1
const farRoof = () => sniper.WALKWAYS.findIndex((w) => w.layer === 'far' && !w.balcony)

test('sniper: a head is a headshot, a trunk a hit, both counted when the bullet gets there', { skip }, () => {
  const { shoot, bodyOf } = sniper
  let s = roundWith(STREET(), 0.25, (f) => bodyOf(f).head)
  assert.equal(shoot(s), 'head')
  assert.equal(s.score, 0, 'not before it lands')
  const events = run(s, 0.3)
  assert.ok(events.some((e) => e.type === 'impact' && e.impact.kind === 'head'))
  assert.equal(s.score, 3)
  assert.equal(s.figures[0].dead.kind, 'head')
  assert.ok(s.particles.some((p) => p.kind === 'blood'))
  assert.ok(s.words.some((w) => w.big))
  s = roundWith(STREET(), 0.25, (f) => ({ x: f.x, y: (bodyOf(f).neck.y + bodyOf(f).hip.y) / 2 }))
  assert.equal(shoot(s), 'body')
  run(s, 0.3)
  assert.equal(s.score, 1)
})

test('sniper: far off, the bullet drops: aimed straight at a head it falls short; aimed a little high it is a headshot worth more', { skip }, () => {
  const { shoot, bodyOf, flightOf, LAYERS } = sniper
  let s = roundWith(farRoof(), sniper.WALKWAYS[farRoof()].x1 + 0.02, (f) => bodyOf(f).head, false)
  assert.notEqual(shoot(s), 'head')
  s = roundWith(farRoof(), sniper.WALKWAYS[farRoof()].x1 + 0.02, (f) => bodyOf(f).head, true)
  assert.equal(shoot(s), 'head')
  // A longer flight, and the far row's two extra points.
  assert.ok(s.bullets[0].landAt - s.bullets[0].firedAt >= flightOf(LAYERS.far.dist) - 1e-9)
  run(s, 0.6)
  assert.equal(s.score, 3 + 2)
})

test('sniper: the bolt is worked after each shot (the scope only dips); a new magazine after seven', { skip }, () => {
  const { shoot, MAG } = sniper
  const s = roundWith(STREET(), 0.25, () => ({ x: 0.5, y: 0.2 }))
  assert.equal(s.ammo, MAG)
  assert.equal(shoot(s), 'air')
  assert.equal(shoot(s), 'empty', 'not again until the bolt is worked')
  const events = run(s, 2)
  assert.ok(events.some((e) => e.type === 'bolt'))
  assert.equal(s.weapon.phase, 'ready')
  for (let n = 1; n < MAG; n += 1) {
    assert.notEqual(shoot(s), 'empty')
    run(s, 2)
  }
  assert.equal(s.ammo, 0)
  assert.equal(s.weapon.phase, 'mag')
  const change = run(s, 3)
  assert.ok(change.some((e) => e.type === 'mag-in'))
  assert.equal(s.ammo, MAG)
  assert.equal(s.weapon.phase, 'ready')
})

test('sniper: a pane shatters and stays broken; a wall keeps the bullet hole; the street and the sky', { skip }, () => {
  const { shoot, WINDOWS, BUILDINGS, GROUND } = sniper
  const near = BUILDINGS.find((b) => b.layer === 'near')
  const pane = WINDOWS.find((w) => w.building === near.id && w.y > near.top + 0.1)
  let s = roundWith(STREET(), 0.9, () => ({ x: pane.x + pane.w / 2, y: pane.y + pane.h / 2 - sniper.dropAt(near.dist) }), false)
  assert.equal(shoot(s), 'glass')
  run(s, 0.3)
  assert.ok(s.broken[pane.id])
  assert.ok(s.particles.some((p) => p.kind === 'glass'))
  s = roundWith(STREET(), 0.9, () => ({ x: near.x + 0.003, y: near.top + 0.2 }), false)
  assert.equal(shoot(s), 'wall')
  run(s, 0.3)
  assert.equal(s.holes.length, 1)
  assert.ok(s.particles.some((p) => p.kind === 'spark'), 'the round bursts on the wall')
  s = roundWith(STREET(), 0.9, () => ({ x: 0.3, y: GROUND + 0.05 }), false)
  assert.equal(shoot(s), 'ground')
  s = roundWith(STREET(), 0.9, () => ({ x: 0.5, y: 0.1 }), false)
  assert.equal(shoot(s), 'air')
})

test('sniper: a barrel blows up, and takes those standing by it with it', { skip }, () => {
  const { startState, shoot, sway, dropAt, BARREL_H } = sniper
  const s = startState(seeded(2))
  const barrel = s.barrels.find((b) => b.layer === 'street')
  s.figures = [{ id: 1, x: barrel.x + 0.03, way: STREET(), dir: 1, mode: 'stand', left: 99, speed: 0, stride: 0, dead: null }]
  const drift = sway(s.time)
  s.aim = { x: barrel.x - drift.x, y: barrel.y - BARREL_H * 0.5 - drift.y - dropAt(barrel.dist) }
  assert.equal(shoot(s), 'barrel')
  const events = run(s, 0.3)
  assert.ok(barrel.blown)
  assert.equal(s.figures[0].dead?.kind, 'blast')
  assert.equal(events.find((e) => e.type === 'impact').points, 1)
  assert.ok(s.particles.some((p) => p.kind === 'fire') && s.particles.some((p) => p.kind === 'smoke'))
})

test('sniper: the city has depth: further rows smaller, a near building hides what is behind it', { skip }, () => {
  const { LAYERS, BUILDINGS, strike, startState } = sniper
  assert.ok(LAYERS.far.k < LAYERS.mid.k && LAYERS.mid.k < LAYERS.near.k)
  assert.ok(LAYERS.far.dist > LAYERS.mid.dist && LAYERS.mid.dist > LAYERS.near.dist)
  // Where a near building stands in front of a far one, a shot goes into the near one.
  const s = startState(seeded(3))
  s.figures = []
  const near = BUILDINGS.find((b) => b.layer === 'near')
  const point = { x: near.x + 0.005, y: near.top + 0.15 }
  assert.ok(BUILDINGS.some((b) => b.layer === 'far' && point.x >= b.x && point.x <= b.x + b.w))
  assert.equal(strike(s, point).dist, near.dist)
})

test('sniper: there are people out on the balconies; more come while few are about; the round ends at its minute', { skip }, () => {
  const { startState, step, ROUND_SECONDS, WALKWAYS, CROWD } = sniper
  const rand = seeded(4)
  const s = startState(rand)
  assert.ok(s.figures.filter((f) => WALKWAYS[f.way].balcony).length >= 3)
  s.figures[0].dead = { kind: 'body', at: s.time, fall: 1 }
  for (let i = 0; i < 60 * 6; i += 1) step(s, 1 / 60, rand)
  assert.equal(s.figures.filter((f) => !f.dead).length, CROWD)
  while (!s.over) step(s, 0.5, rand)
  assert.equal(s.time, ROUND_SECONDS)
})
