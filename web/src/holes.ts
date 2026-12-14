/**
 * Ball and holes (product owner, 2026-11-25): a board seen from above; tilting the phone rolls a ball, which must
 * reach the target hole past walls (it bounces off them) and trap holes (it falls in: a life lost, the level begun
 * again). Each level is harder; three lives for the whole run; the score is how many levels were cleared.
 *
 * The board is measured in board units: its centre is (0, 0) and it reaches ±1 each way (y towards the bottom of
 * the screen). Only the physics and the levels, so they can be tested (each level is checked to have a way through).
 */

import type { Vec } from './balance'

/** A wall: an axis-aligned box from (x1, y1) to (x2, y2). */
export type Wall = { x1: number; y1: number; x2: number; y2: number }
export type Level = { start: Vec; goal: Vec; walls: Wall[]; traps: Vec[] }

export const BALL_RADIUS = 0.055
export const HOLE_RADIUS = 0.085
const PULL = 2.3
const FRICTION = 0.75
const BOUNCE = 0.35
const MOST_SPEED = 2.2
export const LIVES = 3

/** A wall along a line, `t` thick: horizontal from x1 to x2 at y, or vertical from y1 to y2 at x. */
const across = (y: number, x1: number, x2: number, t = 0.08): Wall => ({ x1, y1: y - t / 2, x2, y2: y + t / 2 })
const down = (x: number, y1: number, y2: number, t = 0.08): Wall => ({ x1: x - t / 2, y1, x2: x + t / 2, y2 })

/** A square block, `half` from its middle to each side. */
const block = (x: number, y: number, half = 0.09): Wall => ({ x1: x - half, y1: y - half, x2: x + half, y2: y + half })

/**
 * The levels, harder as they go and each of a different kind (product owner, 2026-11-25: more varied): walls to
 * go round, pillars to weave through, a comb of pockets, a box with one door, a narrow bridge between traps, a
 * zigzag, a spiral into the middle, islands, and a maze.
 */
export const LEVELS: Level[] = [
  // 1. One wall to go round.
  { start: { x: -0.7, y: 0.7 }, goal: { x: -0.7, y: -0.7 }, walls: [across(0, -1, 0.35)], traps: [] },
  // 2. A zigzag.
  {
    start: { x: -0.75, y: 0.78 },
    goal: { x: -0.75, y: -0.78 },
    walls: [across(0.35, -0.45, 1), across(-0.35, -1, 0.45)],
    traps: [],
  },
  // 3. One wall, and the first traps.
  {
    start: { x: -0.75, y: 0.75 },
    goal: { x: -0.75, y: -0.75 },
    walls: [across(0, -1, 0.4)],
    traps: [{ x: 0.05, y: 0.5 }, { x: 0.72, y: 0 }, { x: -0.2, y: -0.5 }],
  },
  // 4. Pillars: square blocks in staggered rows to weave between, two traps behind them.
  {
    start: { x: 0, y: 0.86 },
    goal: { x: 0, y: -0.84 },
    walls: [
      block(-0.6, 0.5),
      block(0, 0.5),
      block(0.6, 0.5),
      block(-0.3, 0),
      block(0.3, 0),
      block(-0.85, 0),
      block(0.85, 0),
      block(-0.6, -0.5),
      block(0, -0.5),
      block(0.6, -0.5),
    ],
    traps: [{ x: 0, y: 0.22 }, { x: 0, y: -0.25 }],
  },
  // 5. Three corridors, a trap in the middle one.
  {
    start: { x: -0.7, y: -0.75 },
    goal: { x: 0.7, y: 0.75 },
    walls: [down(-0.33, -1, 0.45), down(0.33, -0.45, 1)],
    traps: [{ x: 0, y: 0 }, { x: -0.7, y: 0.75 }],
  },
  // 6. A comb: pockets hanging from a long wall; the goal in one, traps in the others.
  {
    start: { x: -0.8, y: 0.85 },
    goal: { x: 0.3, y: -0.62 },
    walls: [across(-0.88, -1, 1), down(-0.45, -0.88, -0.25), down(0.05, -0.88, -0.25), down(0.55, -0.88, -0.25)],
    traps: [{ x: -0.2, y: -0.62 }, { x: 0.8, y: -0.62 }, { x: -0.72, y: -0.62 }, { x: -0.3, y: 0.35 }, { x: 0.45, y: 0.3 }],
  },
  // 7. The goal in a box with one door, traps outside it.
  {
    start: { x: -0.78, y: -0.78 },
    goal: { x: 0, y: 0 },
    walls: [across(-0.35, -0.39, 0.39), across(0.35, -0.39, 0.39), down(-0.35, -0.35, 0.35), down(0.35, -0.35, 0.08)],
    traps: [{ x: 0.72, y: -0.25 }, { x: 0, y: 0.72 }, { x: -0.72, y: 0.4 }],
  },
  // 8. A bridge: two walls with a gap each, and between them a narrow way with traps on both sides.
  {
    start: { x: 0, y: 0.88 },
    goal: { x: 0, y: -0.86 },
    walls: [across(0.68, -1, -0.17), across(0.68, 0.17, 1), across(-0.68, -1, -0.17), across(-0.68, 0.17, 1)],
    traps: [
      ...[-0.45, -0.15, 0.15, 0.45].flatMap((y) => [
        { x: -0.27, y },
        { x: 0.27, y },
      ]),
      { x: -0.65, y: -0.3 },
      { x: 0.65, y: 0.3 },
      { x: -0.65, y: 0.3 },
      { x: 0.65, y: -0.3 },
    ],
  },
  // 9. Three walls to wind through, a trap at every turn.
  {
    start: { x: -0.8, y: -0.82 },
    goal: { x: -0.8, y: 0.8 },
    walls: [across(-0.5, -1, 0.55), across(0, -0.55, 1), across(0.5, -1, 0.55)],
    traps: [{ x: 0.82, y: -0.25 }, { x: -0.82, y: 0.25 }, { x: 0.15, y: 0.78 }, { x: 0.2, y: -0.78 }],
  },
  // 10. A spiral: in at the top left, round the ring, through the inner door on the right to the middle.
  {
    start: { x: -0.89, y: 0.89 },
    goal: { x: -0.15, y: 0 },
    walls: [
      across(-0.75, -0.75, 0.75),
      down(0.75, -0.75, 0.75),
      across(0.75, -0.75, 0.75),
      down(-0.75, -0.45, 0.75),
      across(-0.45, -0.45, 0.45),
      down(0.45, -0.45, 0.12),
      across(0.45, -0.45, 0.45),
      down(-0.45, -0.45, 0.45),
      across(0.05, -0.75, -0.45),
    ],
    traps: [{ x: 0.6, y: -0.6 }, { x: 0.6, y: 0.6 }, { x: 0.2, y: 0.25 }, { x: -0.6, y: 0.6 }],
  },
  // 11. Islands: blocks and traps scattered, the goal in a corner behind an L of wall, its door on the right.
  {
    start: { x: -0.85, y: 0.85 },
    goal: { x: 0.75, y: -0.8 },
    walls: [down(0.5, -1, -0.62), across(-0.5, 0.5, 0.8), block(-0.2, 0.5), block(0.3, 0.2), block(-0.6, -0.1), block(0.1, -0.55)],
    traps: [{ x: 0.66, y: -0.22 }, { x: 0.15, y: -0.15 }, { x: -0.4, y: 0.2 }, { x: -0.72, y: -0.6 }, { x: 0.62, y: 0.55 }, { x: -0.15, y: 0.85 }],
  },
  // 12. A maze: up the left, along the top, through a door into the right-hand column and down it; the middle is a
  // dead end with traps in it.
  {
    start: { x: -0.75, y: 0.75 },
    goal: { x: 0.75, y: 0.2 },
    walls: [
      down(-0.5, -0.5, 1),
      across(-0.5, -0.5, 0.2),
      down(0, -0.5, 0.5),
      down(0.5, -0.75, 0.5),
      across(0.5, 0.5, 1),
      across(0.5, -0.5, -0.15),
    ],
    traps: [{ x: -0.25, y: 0.25 }, { x: 0.25, y: 0.1 }, { x: -0.82, y: -0.82 }, { x: 0.7, y: -0.35 }],
  },
]

export type HolesState = {
  level: number
  pos: Vec
  vel: Vec
  lives: number
  /** Levels cleared this run (the score). */
  cleared: number
  /** What just happened, for the page to show: the ball fell into a trap, or went into the goal. */
  event: 'none' | 'fell' | 'scored'
  time: number
  over: boolean
  /** Over with every level cleared. */
  won: boolean
}

export function startState(): HolesState {
  return { level: 0, pos: { ...LEVELS[0].start }, vel: { x: 0, y: 0 }, lives: LIVES, cleared: 0, event: 'none', time: 0, over: false, won: false }
}

/** Pushes the ball out of `wall` if it overlaps it, and bounces its speed off that side. */
function hitWall(pos: Vec, vel: Vec, wall: Wall) {
  const nearX = Math.max(wall.x1, Math.min(pos.x, wall.x2))
  const nearY = Math.max(wall.y1, Math.min(pos.y, wall.y2))
  const dx = pos.x - nearX
  const dy = pos.y - nearY
  const dist = Math.hypot(dx, dy)
  if (dist >= BALL_RADIUS) return
  // Inside the box itself (only at a great speed): out by the nearest side.
  const [nx, ny] =
    dist > 1e-9
      ? [dx / dist, dy / dist]
      : (() => {
          const out = [
            [pos.x - wall.x1, -1, 0],
            [wall.x2 - pos.x, 1, 0],
            [pos.y - wall.y1, 0, -1],
            [wall.y2 - pos.y, 0, 1],
          ].sort((a, b) => a[0] - b[0])[0]
          return [out[1], out[2]]
        })()
  const depth = BALL_RADIUS - (dist > 1e-9 ? dist : 0)
  pos.x += nx * depth
  pos.y += ny * depth
  const into = vel.x * nx + vel.y * ny
  if (into < 0) {
    vel.x -= (1 + BOUNCE) * into * nx
    vel.y -= (1 + BOUNCE) * into * ny
  }
}

/**
 * One step of `dt` seconds with the phone tilted `tilt` (each axis -1 to 1). Moves in small sub-steps so a fast
 * ball cannot pass through a wall.
 */
export function step(state: HolesState, tilt: Vec, dt: number): HolesState {
  if (state.over) return state
  const level = LEVELS[state.level]
  const pos = { ...state.pos }
  const vel = { ...state.vel }
  const clamp = (v: number) => Math.max(-1, Math.min(1, v))
  vel.x = (vel.x + clamp(tilt.x) * PULL * dt) * Math.exp(-FRICTION * dt)
  vel.y = (vel.y + clamp(tilt.y) * PULL * dt) * Math.exp(-FRICTION * dt)
  const speed = Math.hypot(vel.x, vel.y)
  if (speed > MOST_SPEED) {
    vel.x *= MOST_SPEED / speed
    vel.y *= MOST_SPEED / speed
  }
  const parts = Math.max(1, Math.ceil((Math.hypot(vel.x, vel.y) * dt) / (BALL_RADIUS * 0.4)))
  for (let i = 0; i < parts; i += 1) {
    pos.x += (vel.x * dt) / parts
    pos.y += (vel.y * dt) / parts
    for (const wall of level.walls) hitWall(pos, vel, wall)
    // The board's own edges.
    const edge = 1 - BALL_RADIUS
    if (Math.abs(pos.x) > edge) {
      pos.x = Math.sign(pos.x) * edge
      vel.x = -vel.x * BOUNCE
    }
    if (Math.abs(pos.y) > edge) {
      pos.y = Math.sign(pos.y) * edge
      vel.y = -vel.y * BOUNCE
    }
  }
  const time = state.time + dt
  // Over a hole's middle (not just its rim) the ball drops in.
  const dropsInto = (hole: Vec) => Math.hypot(pos.x - hole.x, pos.y - hole.y) < HOLE_RADIUS - BALL_RADIUS * 0.35
  if (dropsInto(level.goal)) {
    const cleared = state.cleared + 1
    if (state.level + 1 >= LEVELS.length) return { ...state, pos, vel, time, cleared, event: 'scored', over: true, won: true }
    const next = state.level + 1
    return { ...state, level: next, pos: { ...LEVELS[next].start }, vel: { x: 0, y: 0 }, time, cleared, event: 'scored' }
  }
  if (level.traps.some(dropsInto)) {
    const lives = state.lives - 1
    return { ...state, pos: { ...level.start }, vel: { x: 0, y: 0 }, lives, time, event: 'fell', over: lives <= 0 }
  }
  return { ...state, pos, vel, time, event: 'none' }
}

/**
 * Whether the ball can get from the level's start to its goal at all: a walk over a fine grid of places the ball
 * fits (clear of every wall and edge by its radius, and of every trap's middle). Used by the tests, to keep every
 * level passable.
 */
export function passable(level: Level, cells = 120) {
  const at = (i: number) => -1 + ((i + 0.5) * 2) / cells
  const cell = (v: number) => Math.min(cells - 1, Math.max(0, Math.floor(((v + 1) / 2) * cells)))
  const free = (x: number, y: number) =>
    Math.abs(x) <= 1 - BALL_RADIUS &&
    Math.abs(y) <= 1 - BALL_RADIUS &&
    level.walls.every((w) => Math.hypot(x - Math.max(w.x1, Math.min(x, w.x2)), y - Math.max(w.y1, Math.min(y, w.y2))) >= BALL_RADIUS) &&
    level.traps.every((t) => Math.hypot(x - t.x, y - t.y) >= HOLE_RADIUS)
  const seen = new Set<number>()
  const queue = [[cell(level.start.x), cell(level.start.y)]]
  const goal = [cell(level.goal.x), cell(level.goal.y)]
  while (queue.length) {
    const [i, j] = queue.pop()!
    if (i === goal[0] && j === goal[1]) return true
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di
      const nj = j + dj
      const key = nj * cells + ni
      if (ni < 0 || nj < 0 || ni >= cells || nj >= cells || seen.has(key) || !free(at(ni), at(nj))) continue
      seen.add(key)
      queue.push([ni, nj])
    }
  }
  return false
}
