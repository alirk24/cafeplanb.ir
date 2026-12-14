/**
 * The balance game (product owner, 2026-11-25): a cup on a round tray, seen from above. Tilting the phone slides
 * the cup; it must not leave the tray. As time goes on the tray shrinks and gusts push the cup harder and more
 * often. The score is how long it stayed on.
 *
 * The world is measured in tray units: the tray's centre is (0, 0) and the play area reaches ±1 each way. This file
 * is only the physics, a pure step from one moment to the next, so it can be tested and replayed; the page reads
 * the phone's tilt and draws.
 */

export type Vec = { x: number; y: number }

export type BalanceState = {
  /** The cup's centre, and how fast it moves (units a second). */
  pos: Vec
  vel: Vec
  /** Seconds on the tray so far. */
  time: number
  /** The push of the gust now blowing (units a second²), and until when it blows. */
  gust: Vec
  gustUntil: number
  /** When the next gust comes. */
  nextGust: number
  over: boolean
}

/** How hard a full tilt (90°) pushes the cup. */
export const PULL = 2.4
/** How quickly the cup slows down by itself (a little friction on the tray). */
const FRICTION = 0.9
/** The cup's radius; it falls when its centre leaves the tray. */
export const CUP_RADIUS = 0.14
const TRAY_START = 0.88
const TRAY_SMALLEST = 0.42
/** How much the tray shrinks a second, until it is as small as it gets (about 40 seconds in). */
const TRAY_SHRINK = 0.0115
const GUST_FIRST = 4
const GUST_LENGTH = 0.55

/** The tray's radius after `time` seconds. */
export const trayRadius = (time: number) => Math.max(TRAY_SMALLEST, TRAY_START - time * TRAY_SHRINK)

/** How hard a gust pushes after `time` seconds: gentle at first, stronger as the game goes on. */
export const gustStrength = (time: number) => Math.min(2.6, 0.9 + time * 0.045)

/** Seconds until the gust after one at `time`: about five at first, closer to two later. */
const gustGap = (time: number, rand: () => number) => Math.max(1.8, 5 - time * 0.06) + rand() * 1.5

export function startState(): BalanceState {
  return { pos: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, time: 0, gust: { x: 0, y: 0 }, gustUntil: 0, nextGust: GUST_FIRST, over: false }
}

/**
 * One step of `dt` seconds with the phone tilted `tilt` (each axis from -1 to 1, the sine of the tilt that way:
 * x to the right, y towards the bottom of the screen). `rand` gives numbers in [0, 1) for the gusts.
 */
export function step(state: BalanceState, tilt: Vec, dt: number, rand: () => number = Math.random): BalanceState {
  if (state.over) return state
  const time = state.time + dt
  let { gust, gustUntil, nextGust } = state
  if (time >= nextGust) {
    const angle = rand() * Math.PI * 2
    const strength = gustStrength(time)
    gust = { x: Math.cos(angle) * strength, y: Math.sin(angle) * strength }
    gustUntil = time + GUST_LENGTH
    nextGust = time + gustGap(time, rand)
  }
  const blowing = time < gustUntil
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  const ax = clamp(tilt.x) * PULL + (blowing ? gust.x : 0)
  const ay = clamp(tilt.y) * PULL + (blowing ? gust.y : 0)
  const keep = Math.exp(-FRICTION * dt)
  const vel = { x: (state.vel.x + ax * dt) * keep, y: (state.vel.y + ay * dt) * keep }
  const pos = { x: state.pos.x + vel.x * dt, y: state.pos.y + vel.y * dt }
  const over = Math.hypot(pos.x, pos.y) > trayRadius(time)
  return { pos, vel, time, gust: blowing ? gust : { x: 0, y: 0 }, gustUntil, nextGust, over }
}

/**
 * The phone's tilt as the game reads it, from a device-orientation reading: `beta` (front to back) and `gamma`
 * (left to right), in degrees, less the reading the game started with (however the member was holding the phone
 * then counts as level), turned for the way the screen is turned (0, 90, 180 or 270 degrees).
 */
export function tiltFrom(beta: number, gamma: number, start: { beta: number; gamma: number }, screenAngle: number): Vec {
  const rad = Math.PI / 180
  const across = Math.sin((gamma - start.gamma) * rad)
  const along = Math.sin((beta - start.beta) * rad)
  switch (((Math.round(screenAngle / 90) % 4) + 4) % 4) {
    case 1:
      return { x: along, y: -across }
    case 2:
      return { x: -across, y: -along }
    case 3:
      return { x: -along, y: across }
    default:
      return { x: across, y: along }
  }
}

/** A score in seconds, as shown: one decimal, in Persian digits. */
export const formatSeconds = (seconds: number) =>
  `${(Math.floor(seconds * 10) / 10).toLocaleString('fa-IR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ثانیه`
