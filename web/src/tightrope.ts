/**
 * The tightrope walker (product owner, 2026-11-25): a man walks along a rope, seen from the side, and keeps
 * tipping over to one side or the other, as a stick balanced on a finger does. Tilting the phone left or right
 * leans him back. He walks faster as he goes, and the wind (and his own wobble) pushes harder. He falls when he
 * leans too far; the score is how far he walked.
 *
 * Only the physics, a pure step, so it can be tested: the page reads the tilt and draws.
 */

export type TightropeState = {
  /** How far he leans, in radians: positive to the right. */
  lean: number
  /** How fast the lean changes (radians a second). */
  spin: number
  /** Metres walked, and seconds on the rope. */
  distance: number
  time: number
  /** The wind's push now (radians a second²), until when it blows, and when the next gust comes. */
  wind: number
  windUntil: number
  nextWind: number
  over: boolean
}

/** Past this lean he cannot recover: he falls (about 55°). */
export const FALL_LEAN = 0.96
/** How strongly gravity tips him further, at first and at most. */
const TIP_START = 1.5
const TIP_MOST = 2.8
/** How strongly a full tilt leans him back. */
const CONTROL = 4.2
/** A little give in his body that slows the swing. */
const DAMPING = 0.7
/** How fast he walks, at first and at most (metres a second). */
const WALK_START = 0.7
const WALK_MOST = 1.8
const WIND_FIRST = 3.5
const WIND_LENGTH = 0.7

/** How strongly gravity tips him after `time` seconds: it grows as he goes faster. */
export const tipStrength = (time: number) => Math.min(TIP_MOST, TIP_START + time * 0.02)
export const walkSpeed = (time: number) => Math.min(WALK_MOST, WALK_START + time * 0.015)
export const windStrength = (time: number) => Math.min(2.2, 0.6 + time * 0.035)

export function startState(): TightropeState {
  return { lean: 0.02, spin: 0, distance: 0, time: 0, wind: 0, windUntil: 0, nextWind: WIND_FIRST, over: false }
}

/**
 * One step of `dt` seconds with the phone tilted `tiltX` (from -1 to 1, the sine of the tilt, right positive).
 * `rand` gives numbers in [0, 1) for the wind.
 */
export function step(state: TightropeState, tiltX: number, dt: number, rand: () => number = Math.random): TightropeState {
  if (state.over) return state
  const time = state.time + dt
  let { wind, windUntil, nextWind } = state
  if (time >= nextWind) {
    wind = (rand() < 0.5 ? -1 : 1) * windStrength(time) * (0.6 + rand() * 0.4)
    windUntil = time + WIND_LENGTH
    nextWind = time + Math.max(1.6, 4.5 - time * 0.05) + rand() * 1.5
  }
  const blowing = time < windUntil
  const control = Math.max(-1, Math.min(1, tiltX)) * CONTROL
  const push = tipStrength(time) * Math.sin(state.lean) + control + (blowing ? wind : 0)
  const spin = (state.spin + push * dt) * Math.exp(-DAMPING * dt)
  const lean = state.lean + spin * dt
  return {
    lean,
    spin,
    distance: state.distance + walkSpeed(time) * dt,
    time,
    wind: blowing ? wind : 0,
    windUntil,
    nextWind,
    over: Math.abs(lean) > FALL_LEAN,
  }
}

/** A distance as shown: whole metres (one decimal under ten), in Persian digits. */
export const formatMetres = (metres: number) =>
  `${(metres < 10 ? Math.floor(metres * 10) / 10 : Math.floor(metres)).toLocaleString('fa-IR')} متر`
