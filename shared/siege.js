/**
 * The slingshot battle, تیرکمون (product owner, 2026-11-29): the tower battle (shared/battle.js) seen from the side.
 * Each player stands on top of their tower, at one end of a field with hills between, with a slingshot. Soldiers
 * march out of each tower towards the other, and where two from opposite sides meet they fight until one falls.
 * Each player throws bombs at the other side's soldiers coming at their tower; a bomb bursts where it strikes and
 * the other side's soldiers near it fall. A soldier who reaches the other tower wins the battle for his side.
 *
 * This file is what the server (which runs the battle, server/siegeLive.js) and the app (which draws it, aims, and
 * plays each throw's flight) must agree on: the field, the towers, the slingshots, a bomb's flight, and who a burst
 * catches. Along the field, x runs from 0 (the blue tower's end) to W (the red's); y is measured down from the top.
 */

export const W = 3
export const H = 1.2
export const GROUND = 1.02
/** Which way each side marches. */
export const DIR = { blue: 1, red: -1 }
/** Each tower: where its middle stands, how wide and how tall; a soldier this near its foot has reached it. */
export const TOWER_X = { blue: 0.22, red: W - 0.22 }
export const TOWER_W = 0.13
export const TOWER_H = 0.36
export const TOWER_REACH = 0.08
/** A soldier's height. */
export const SOLDIER_H = 0.075
/** The slingshot on the tower's top, at its front edge: how high above the top the bomb rests in its pouch. */
const SLING_UP = 0.1
/** The bomb: its size, its speed at full strength, gravity, how far its burst reaches, and the wait between throws. */
export const BOMB = 0.018
export const MOST_SPEED = 2
export const GRAVITY = 1.25
export const BLAST = 0.085
export const RELOAD_SECONDS = 1.1
export const STEP = 1 / 240
const MOST_STEPS = 240 * 8
/** The path is kept every this many steps (a thirtieth of a second), for the app to play back. */
export const PATH_EVERY = 8

const keep = (v) => Math.round(v * 10000) / 10000 || 0

/** Where the bomb leaves the slingshot on `team`'s tower. */
export const launchPoint = (team) => ({ x: TOWER_X[team] + DIR[team] * (TOWER_W / 2 - 0.02), y: GROUND - TOWER_H - SLING_UP })

/** The bomb's speed for a throw at `angle` (degrees, 0 to the right, 90 straight up) at `power` (0 to 1). */
export function launch(angle, power) {
  const a = (angle * Math.PI) / 180
  return { x: keep(Math.cos(a) * power * MOST_SPEED), y: keep(-Math.sin(a) * power * MOST_SPEED) }
}

/** A field with no hills: a game begun before fields were drawn at random. */
export const FLAT_FIELD = { hills: [] }

/** The same "random" numbers for the same seed. */
function seeded(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** The stretch the hills may take: clear of both towers and the ground just in front of them. */
const HILLS_FROM = TOWER_X.blue + TOWER_W / 2 + 0.3

/**
 * A field from a seed (product owner, 2026-11-29): made once, on the server, and kept with the game. Its hills, each
 * `{ x, h, w }` (where, how high, how far either way), laid out the same from either end, so neither side has the
 * easier ground: one big hill in the middle, or two with a valley between (sometimes a mound in it), or a long rise.
 */
export function makeField(seed) {
  const rand = seeded(seed)
  const between = (a, b) => a + rand() * (b - a)
  const middle = W / 2
  const room = middle - HILLS_FROM
  const hills = []
  const shape = rand()
  if (shape < 0.4) {
    hills.push({ x: middle, h: between(0.08, 0.24), w: between(0.35, room) })
  } else if (shape < 0.8) {
    const off = between(0.25, 0.45)
    const w = Math.min(room - off, between(0.18, 0.3))
    const h = between(0.07, 0.18)
    hills.push({ x: middle - off, h, w }, { x: middle + off, h, w })
    if (rand() < 0.5) hills.push({ x: middle, h: between(0.03, 0.07), w: between(0.08, 0.14) })
  } else {
    hills.push({ x: middle, h: between(0.05, 0.1), w: room }, { x: middle, h: between(0.04, 0.1), w: between(0.12, 0.24) })
  }
  return { hills: hills.map((hill) => ({ x: keep(hill.x), h: keep(hill.h), w: keep(hill.w) })) }
}

/** The ground's height (y) at `x` on `field`: flat, with its hills between the towers. */
export function groundAt(x, field = FLAT_FIELD) {
  let y = GROUND
  for (const hill of field.hills) {
    const d = (x - hill.x) / hill.w
    if (d * d < 1) y -= hill.h * (1 - d * d) * (1 - d * d)
  }
  return y
}

/** Whether (x, y) is inside a tower. */
const inTower = (x, y) => y >= GROUND - TOWER_H && Object.values(TOWER_X).some((tx) => Math.abs(x - tx) <= TOWER_W / 2)

/**
 * One bomb, from `from` at speed `v` (units a second, y down), until it strikes the ground or a tower, or leaves the
 * field. Returns the path (a point every thirtieth of a second), where it struck (null when it left), and the steps
 * it took (its flight lasts `steps * STEP` seconds).
 */
export function flyBomb(from, v, field = FLAT_FIELD) {
  let x = from.x
  let y = from.y
  let vx = v.x
  let vy = v.y
  const path = [[keep(x), keep(y)]]
  for (let n = 1; n <= MOST_STEPS; n += 1) {
    vy += GRAVITY * STEP
    x += vx * STEP
    y += vy * STEP
    if (n % PATH_EVERY === 0) path.push([keep(x), keep(y)])
    if (x < -0.15 || x > W + 0.15 || y > H + 0.2) return { path, impact: null, steps: n }
    // Clear of its own slingshot first: the tower it is thrown from does not stop it as it leaves.
    if (n > 24 && inTower(x, y)) {
      path.push([keep(x), keep(y)])
      return { path, impact: { x: keep(x), y: keep(y) }, steps: n }
    }
    if (x >= 0 && x <= W && y + BOMB >= groundAt(x, field)) {
      path.push([keep(x), keep(y)])
      return { path, impact: { x: keep(x), y: keep(y) }, steps: n }
    }
  }
  return { path, impact: null, steps: MOST_STEPS }
}

/** A throw by `team` at `angle` and `power`: its flight. */
export const throwFrom = (team, angle, power, field = FLAT_FIELD) => flyBomb(launchPoint(team), launch(angle, power), field)

/**
 * Who a burst at `impact` catches: the soldiers of `enemy` (`{ team, x }`, still standing) near enough to it. A
 * burst high up (on a tower's top, say) reaches no one on the ground below.
 */
export function caught(impact, soldiers, enemy, field = FLAT_FIELD) {
  return soldiers.filter((s) => {
    if (s.team !== enemy) return false
    const top = groundAt(s.x, field) - SOLDIER_H
    return Math.abs(s.x - impact.x) <= BLAST && impact.y >= top - BLAST * 0.6
  })
}
