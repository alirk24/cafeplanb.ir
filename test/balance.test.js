// The balance game's physics (web/src/balance.ts, product owner 2026-11-25): run with `npm test`.
//
// The file is TypeScript, which Node reads by itself from 22.18 on. An older Node (the deploy's runner may have
// one) skips these tests, saying so, rather than failing them: they test the app, not the server.
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Only a Node that cannot read TypeScript skips these; any other failure to load (a broken import) fails them.
const physics = process.features?.typescript ? await import('../web/src/balance.ts') : null
const skip = physics ? false : `this Node (${process.version}) cannot read TypeScript files`
const { startState, step, tiltFrom, trayRadius } = physics ?? {}

const DT = 1 / 60
const calm = () => 0.5

test('held level, the cup stays where it is (before any gust)', { skip }, () => {
  let s = startState()
  for (let i = 0; i < 180; i += 1) s = step(s, { x: 0, y: 0 }, DT, calm)
  assert.equal(s.over, false)
  assert.ok(Math.hypot(s.pos.x, s.pos.y) < 1e-9)
})

test('tilted and held, the cup slides off that edge', { skip }, () => {
  let s = startState()
  while (!s.over && s.time < 10) s = step(s, { x: 0.5, y: 0 }, DT, calm)
  assert.equal(s.over, true)
  assert.ok(s.time < 3, `fell after ${s.time}`)
  assert.ok(s.pos.x > 0 && Math.abs(s.pos.y) < 1e-9)
})

test('the tray shrinks, then stays as small as it gets', { skip }, () => {
  assert.ok(trayRadius(0) > trayRadius(20) && trayRadius(20) > trayRadius(40))
  assert.equal(trayRadius(60), trayRadius(120))
})

test('skill counts: a careful player lasts much longer than one who does nothing', { skip }, () => {
  const play = (gain) => {
    let s = startState()
    while (!s.over && s.time < 120) {
      s = step(s, { x: -gain * (s.pos.x + 0.6 * s.vel.x), y: -gain * (s.pos.y + 0.6 * s.vel.y) }, DT)
    }
    return s.time
  }
  const idle = play(0)
  const careful = play(2)
  assert.ok(idle < 30, `idle lasted ${idle}`)
  assert.ok(careful > idle * 3, `careful ${careful}, idle ${idle}`)
})

test('the tilt is read against how the phone was held at the start, and turned with the screen', { skip }, () => {
  const start = { beta: 20, gamma: 0 }
  assert.deepEqual(tiltFrom(20, 0, start, 0), { x: 0, y: 0 })
  const right = tiltFrom(20, 30, start, 0)
  assert.ok(Math.abs(right.x - 0.5) < 1e-9 && Math.abs(right.y) < 1e-9)
  // Turned on its side (landscape), tilting "towards the face" moves the cup sideways.
  const sideways = tiltFrom(50, 0, start, 90)
  assert.ok(Math.abs(sideways.x - 0.5) < 1e-9 && Math.abs(sideways.y) < 1e-9)
})
