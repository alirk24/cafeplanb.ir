// Tanks (product owner, 2026-11-25): the ground, driving, the shell's flight, craters and hits (shared/tanks.js), the
// turn the server plays out (server/games.js), and the computer's aim (server/bot.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as tanks from '../shared/tanks.js'
import { applyMove, awaitsMove, newGame } from '../server/games.js'
import { tanksMove } from '../server/bot.js'

/** A fresh game between `a` (left) and `b` (right) on the same ground with no wind, so a shot lands the same every run. */
function calm() {
  const game = newGame('tanks', 'g1', 'a', 'b')
  game.wind = 0
  game.seed = 777
  game.terrain = tanks.makeTerrain(777)
  return game
}

test('the ground is the same from the same seed, inside the field, and level where each tank starts', () => {
  const one = tanks.makeTerrain(12345)
  assert.deepEqual(one, tanks.makeTerrain(12345))
  assert.notDeepEqual(one, tanks.makeTerrain(54321))
  assert.equal(one.length, tanks.COLUMNS)
  for (const y of one) assert.ok(y >= 0.35 && y <= tanks.H - 0.04, `height ${y}`)
  for (const at of [0.3, tanks.W - 0.3]) {
    const slope = Math.abs(tanks.groundAt(one, at + 0.02) - tanks.groundAt(one, at - 0.02))
    assert.ok(slope < 0.01, `slope ${slope} at ${at}`)
  }
})

test('a tank drives no further than a tank of fuel, and never up to the other', () => {
  assert.equal(tanks.driveTo(0.3, 5, 2.1), 0.46)
  assert.equal(tanks.driveTo(0.3, -5, 2.1), 0.14)
  // Close to the other: it stops short of it.
  const x = tanks.driveTo(1.0, 0.16, 1.1)
  assert.ok(x < 1.1 - tanks.TANK_W, `${x}`)
  assert.ok(x >= 1.0)
  // At the field's edge.
  assert.equal(tanks.driveTo(0.08, -0.16, 2), 0.05)
})

test('a shell flies from the gun, falls, and digs a crater where it lands', () => {
  const terrain = tanks.makeTerrain(99)
  const from = tanks.muzzle(terrain, 0.3, 50)
  const flight = tanks.flyShell(terrain, [], 'a', from, tanks.launch(50, 0.6), 0)
  assert.deepEqual(flight.path[0], [from.x, from.y])
  assert.ok(flight.impact, 'it lands')
  assert.ok(flight.impact.x > 0.3, 'forward, to the right')
  assert.ok(Math.abs(flight.impact.y - tanks.groundAt(terrain, flight.impact.x)) < 0.02, 'on the ground')
  // It rose before it fell.
  assert.ok(Math.min(...flight.path.map(([, y]) => y)) < from.y)

  const dug = tanks.dig(terrain, flight.impact.x, flight.impact.y)
  let deeper = 0
  dug.forEach((y, i) => {
    const x = (i * tanks.W) / tanks.COLUMNS
    assert.ok(y >= terrain[i], 'a crater only takes ground away')
    if (Math.abs(x - flight.impact.x) >= tanks.BLAST) assert.equal(y, terrain[i], 'outside the burst the ground is untouched')
    if (y > terrain[i]) deeper += 1
  })
  assert.ok(deeper > 10, `the crater spans columns (${deeper})`)
})

test('wind pushes the shell the way it blows', () => {
  const terrain = tanks.makeTerrain(5)
  const from = tanks.muzzle(terrain, 0.3, 60)
  const still = tanks.flyShell(terrain, [], 'a', from, tanks.launch(60, 0.55), 0)
  const behind = tanks.flyShell(terrain, [], 'a', from, tanks.launch(60, 0.55), tanks.MOST_WIND)
  const against = tanks.flyShell(terrain, [], 'a', from, tanks.launch(60, 0.55), -tanks.MOST_WIND)
  assert.ok(behind.impact.x > still.impact.x && still.impact.x > against.impact.x)
})

test("a turn: drives, fires, keeps what both phones play back, and passes to the other", () => {
  const game = calm()
  const before = game.terrain
  assert.ok(awaitsMove(game, 'a'))
  assert.equal(applyMove(game, 'b', { drive: 0, angle: 135, power: 0.6 }), 'نوبت تو نیست')
  assert.equal(applyMove(game, 'a', { drive: 0, angle: 'up', power: 0.6 }), 'شلیک معتبر نیست')
  assert.equal(applyMove(game, 'a', { drive: 0.5, angle: 400, power: 7 }), null)
  const shot = game.lastShot
  assert.equal(shot.by, 'a')
  assert.equal(shot.from, 0.3)
  assert.equal(shot.x, 0.46, 'no further than the fuel')
  assert.equal(shot.angle, 180)
  assert.equal(shot.power, 1)
  assert.equal(shot.wind, 0)
  assert.equal(shot.before, before, 'the ground before, to draw until the shell strikes')
  assert.equal(shot.n, 1)
  assert.equal(game.shots, 1)
  assert.equal(game.tanks.a.x, shot.x)
  assert.equal(game.turnUserId, 'b')
  assert.ok(Math.abs(game.wind) <= tanks.MOST_WIND, 'a new wind for the next turn')
})

test('three hits and a tank is gone: the other has won', () => {
  const game = calm()
  // The best shot the computer would find, without its slip, fired by each in turn; b only fires off the field.
  let hitsOnB = 0
  for (let turn = 0; turn < 12 && game.status === 'active'; turn += 1) {
    game.wind = 0
    if (game.turnUserId === 'a') {
      const move = tanksMove(game, 'a', 'hard', () => 0.5)
      const hpBefore = game.tanks.b.hp
      assert.equal(applyMove(game, 'a', move), null)
      if (game.tanks.b.hp < hpBefore) hitsOnB += 1
      if (game.lastShot.hits.includes('b')) assert.equal(game.tanks.b.hp, hpBefore - 1)
    } else {
      assert.equal(applyMove(game, 'b', { drive: 0, angle: 30, power: 1 }), null)
      assert.ok(!game.lastShot.hits.includes('b'), 'b does not hit itself')
    }
  }
  assert.equal(hitsOnB, tanks.HP)
  assert.equal(game.tanks.b.hp, 0)
  assert.equal(game.status, 'finished')
  assert.equal(game.winner, 'a')
  assert.equal(game.turnUserId, null)
  assert.equal(applyMove(game, 'b', { drive: 0, angle: 135, power: 0.5 }), 'بازی تمام شده است')
})

test('a shell straight up comes down on the tank that fired it', () => {
  const game = calm()
  assert.equal(applyMove(game, 'a', { drive: 0, angle: 90, power: 0.15 }), null)
  assert.deepEqual(game.lastShot.hits, ['a'])
  assert.equal(game.tanks.a.hp, tanks.HP - 1)
})

test("the computer aims at the other tank, never at itself, from either side", () => {
  for (const seed of [11, 222, 3333, 44444]) {
    const game = calm()
    game.seed = seed
    game.terrain = tanks.makeTerrain(seed)
    game.turnUserId = 'b'
    const move = tanksMove(game, 'b', 'hard', () => 0.5)
    assert.ok(move.angle > 90, `b on the right fires left (${move.angle})`)
    assert.equal(applyMove(game, 'b', move), null)
    assert.ok(!game.lastShot.hits.includes('b'), 'not itself')
    assert.ok(game.lastShot.impact, 'it lands')
    assert.ok(Math.abs(game.lastShot.impact.x - game.tanks.a.x) < 0.15, `near a (${game.lastShot.impact.x})`)
  }
})
