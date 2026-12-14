/**
 * Tanks (product owner, 2026-11-25): two tanks on hilly ground at night, taking turns. In a turn a tank may drive a
 * little way forward or back (FUEL), sets its gun's angle and the shot's strength, and fires. The shell flies (the
 * wind pushing it), and bursts where it strikes: it digs a crater out of the ground, and a tank within the burst
 * takes a hit. Three hits and a tank is destroyed; the other has won.
 *
 * This file runs on the server, which works out each turn (that is the game), and in the app, which draws the
 * ground and plays the turn back from what the server kept (the shell's path, the ground before and after). The
 * field is W wide and H tall, y measured down from the top; the ground is a height for each of COLUMNS columns.
 */

export const W = 2.4
export const H = 1.2
export const COLUMNS = 480
const DX = W / COLUMNS
export const TANK_W = 0.075
export const TANK_H = 0.032
export const BARREL = 0.055
export const HP = 3
/** How far a tank may drive in one turn, and how far apart the two must stay. */
export const FUEL = 0.16
const GAP = TANK_W * 1.2
/** The shell: its speed at full strength, gravity, and how big its burst is. */
export const MOST_SPEED = 1.45
export const GRAVITY = 0.9
export const BLAST = 0.075
export const STEP = 1 / 240
const MOST_STEPS = 240 * 12
/** The path is kept every this many steps (a thirtieth of a second), for the app to play back. */
const PATH_EVERY = 8
/** The strongest wind, as a push across (units a second²). */
export const MOST_WIND = 0.35

const keep = (v) => Math.round(v * 10000) / 10000 || 0

/**
 * Fresh ground from a seed: rolling hills, a bigger one in the middle to shoot over, flat where each tank starts.
 * Made once, on the server, and kept with the game.
 */
export function makeTerrain(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1
  const rand = () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  const waves = Array.from({ length: 4 }, (_, i) => ({ f: (1.5 + rand() * 2.5) * (i + 1), p: rand() * Math.PI * 2, a: 0.05 / (i + 1) }))
  const middle = 0.16 + rand() * 0.12
  const heights = []
  for (let i = 0; i < COLUMNS; i += 1) {
    const x = i * DX
    let y = 0.86
    for (const w of waves) y -= Math.sin(x * w.f + w.p) * w.a
    // The hill in the middle, between the two.
    y -= middle * Math.exp(-(((x - W / 2) / 0.42) ** 2))
    heights.push(y)
  }
  // Level ground where each tank starts.
  for (const at of [0.3, W - 0.3]) {
    const i0 = Math.round(at / DX)
    const level = heights[i0]
    for (let i = i0 - 12; i <= i0 + 12; i += 1) {
      const t = Math.min(1, Math.abs(i - i0) / 12)
      heights[i] = level * (1 - t) + heights[i] * t
    }
  }
  return heights.map((y) => keep(Math.max(0.35, Math.min(H - 0.04, y))))
}

/** The ground's height (y) at `x`, between the columns. */
export function groundAt(terrain, x) {
  const f = Math.max(0, Math.min(COLUMNS - 1.001, x / DX))
  const i = Math.floor(f)
  const t = f - i
  return terrain[i] * (1 - t) + terrain[i + 1] * t
}

/** Where a tank at `x` rests: on the highest ground under its tracks. */
export function tankY(terrain, x) {
  let top = Infinity
  for (let k = -2; k <= 2; k += 1) top = Math.min(top, groundAt(terrain, x + (k * TANK_W) / 4.4))
  return top
}

/** Where a tank driving `drive` from `from` ends up: within the field, no nearer the other tank than GAP. */
export function driveTo(from, drive, other) {
  const d = Math.max(-FUEL, Math.min(FUEL, drive))
  let x = Math.max(0.05, Math.min(W - 0.05, from + d))
  if (from < other && x > other - GAP) x = Math.max(from, other - GAP)
  if (from > other && x < other + GAP) x = Math.min(from, other + GAP)
  return keep(x)
}

/** Where a tank at `x` (on `terrain`) holds its gun's pivot. */
export const gunAt = (terrain, x) => ({ x, y: tankY(terrain, x) - TANK_H * 0.8 })

/**
 * One shell, from `from` at speed `v` (units a second, y down), the wind pushing across, until it strikes the ground,
 * strikes a tank (the one that fired it only once clear of it), or leaves the field. Returns the path (a point every
 * thirtieth of a second), where it struck (null when it left), the tank it struck directly (or null), and the steps.
 */
export function flyShell(terrain, tanks, shooter, from, v, wind) {
  let x = from.x
  let y = from.y
  let vx = v.x
  let vy = v.y
  const path = [[keep(x), keep(y)]]
  for (let n = 1; n <= MOST_STEPS; n += 1) {
    vx += wind * STEP
    vy += GRAVITY * STEP
    x += vx * STEP
    y += vy * STEP
    if (n % PATH_EVERY === 0) path.push([keep(x), keep(y)])
    if (x < -0.1 || x > W + 0.1 || y > H + 0.2) return { path, impact: null, tank: null, steps: n }
    for (const t of tanks) {
      if (t.hp <= 0 || (t.id === shooter && n < 30)) continue
      const ty = tankY(terrain, t.x)
      if (Math.abs(x - t.x) < TANK_W / 2 && y > ty - TANK_H * 1.1 && y < ty + 0.004) {
        path.push([keep(x), keep(y)])
        return { path, impact: { x: keep(x), y: keep(y) }, tank: t.id, steps: n }
      }
    }
    if (x >= 0 && x <= W && y >= groundAt(terrain, x)) {
      path.push([keep(x), keep(y)])
      return { path, impact: { x: keep(x), y: keep(y) }, tank: null, steps: n }
    }
  }
  return { path, impact: null, tank: null, steps: MOST_STEPS }
}

/** The ground with a crater dug out of it, round, `r` across, about (cx, cy). */
export function dig(terrain, cx, cy, r = BLAST) {
  return terrain.map((y, i) => {
    const dx = i * DX - cx
    if (Math.abs(dx) >= r) return y
    const bottom = cy + Math.sqrt(r * r - dx * dx)
    return y < bottom ? keep(Math.min(H - 0.01, bottom)) : y
  })
}

/** The tanks a burst at `impact` reaches (the one struck directly, and any whose hull is within the burst). */
export function reached(terrain, tanks, impact, direct, r = BLAST) {
  return tanks
    .filter((t) => t.hp > 0 && (t.id === direct || Math.hypot(t.x - impact.x, tankY(terrain, t.x) - TANK_H / 2 - impact.y) < r + TANK_W * 0.35))
    .map((t) => t.id)
}

/** The shell's speed for a gun at `angle` (degrees, 0 to the right, 90 straight up) at `power` (0 to 1). */
export function launch(angle, power) {
  const a = (angle * Math.PI) / 180
  return { x: keep(Math.cos(a) * power * MOST_SPEED), y: keep(-Math.sin(a) * power * MOST_SPEED) }
}

/** Where the shell leaves the gun: the barrel's end. */
export function muzzle(terrain, x, angle) {
  const a = (angle * Math.PI) / 180
  const pivot = gunAt(terrain, x)
  return { x: keep(pivot.x + Math.cos(a) * BARREL), y: keep(pivot.y - Math.sin(a) * BARREL) }
}
