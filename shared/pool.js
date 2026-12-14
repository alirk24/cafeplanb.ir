/**
 * Billiards, eight-ball (product owner, 2026-11-25). The table, the balls rolling and knocking, the cushions and the
 * six pockets. Like football (soccer.js), this one file runs on the server, which works out each shot (that is the
 * game), and in the app, which plays the same shot out again as the animation; so it uses only arithmetic and
 * square roots, which every JavaScript engine computes alike.
 *
 * The table is measured in table units, long side up the screen: x from -0.5 to 0.5 across, y from -1 (the top, the
 * foot, where the balls are racked) to 1 (the bottom, the head, where the cue ball starts). Ball 0 is the cue ball,
 * 1 to 7 the solids, 8 the black, 9 to 15 the stripes.
 */

export const HALF_W = 0.5
export const HALF_L = 1
export const R = 0.03
/** The cue's hardest and softest strikes (the cue ball's speed, table units a second). */
export const MOST_SHOT = 4.5
export const LEAST_SHOT = 0.12
export const STEP = 1 / 240
export const MOST_STEPS = 240 * 10

const SLOWING = 0.25
const DRAG = 0.35
const BOUNCE_BALLS = 0.95
const BOUNCE_CUSHIONS = 0.78
const STILL = 0.006
/** Where the cue ball is put (the head spot), and where the rack's front ball stands (the foot spot). */
export const HEAD_SPOT = { x: 0, y: 0.5 }
export const FOOT_SPOT = { x: 0, y: -0.5 }

/** How far a pocket's mouth opens along each cushion from a corner, and either side of the middle of a long side. */
const CORNER_MOUTH = 0.075
const SIDE_MOUTH = 0.058
/** The pockets: where each one's middle is (just outside the cushions), and how near a ball's middle must come to drop. */
export const POCKETS = [
  { x: -0.515, y: -1.015, r: 0.062 },
  { x: 0.515, y: -1.015, r: 0.062 },
  { x: -0.535, y: 0, r: 0.05 },
  { x: 0.535, y: 0, r: 0.05 },
  { x: -0.515, y: 1.015, r: 0.062 },
  { x: 0.515, y: 1.015, r: 0.062 },
]

/** The cushions, as straight lengths between the pockets' mouths; their ends are the pockets' jaws. */
const W = HALF_W
const L = HALF_L
export const CUSHIONS = [
  [-W, -L + CORNER_MOUTH, -W, -SIDE_MOUTH],
  [-W, SIDE_MOUTH, -W, L - CORNER_MOUTH],
  [W, -L + CORNER_MOUTH, W, -SIDE_MOUTH],
  [W, SIDE_MOUTH, W, L - CORNER_MOUTH],
  [-W + CORNER_MOUTH, -L, W - CORNER_MOUTH, -L],
  [-W + CORNER_MOUTH, L, W - CORNER_MOUTH, L],
]

const keep = (v) => Math.round(v * 10000) / 10000 || 0

/** Which group a ball is in: 'solids' (1–7), 'stripes' (9–15), the black (8), or the cue ball (0). */
export const groupOf = (n) => (n === 0 ? 'cue' : n === 8 ? 'black' : n < 8 ? 'solids' : 'stripes')

/**
 * The balls at the start: the cue ball on the head spot, the fifteen in a triangle with the 1 at its point on the
 * foot spot, the 8 in the middle of the third row, a solid and a stripe in the back corners.
 */
export function rack() {
  const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 14, 6, 13, 15, 7]
  const balls = [{ n: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y }]
  const gap = 0.0006
  const across = 2 * R + gap
  const up = across * (Math.sqrt(3) / 2)
  let k = 0
  for (let row = 0; row < 5; row += 1) {
    for (let i = 0; i <= row; i += 1) {
      balls.push({ n: order[k], x: keep((i - row / 2) * across), y: keep(FOOT_SPOT.y - row * up) })
      k += 1
    }
  }
  return balls
}

/** The moving balls for one shot, from `balls` (as kept on the game: `{ n, x, y }` for each still on the table). */
export const worldOf = (balls) => balls.map((b) => ({ n: b.n, x: b.x, y: b.y, vx: 0, vy: 0, down: false }))

/** A strike's speed, no harder than the hardest. */
export function clampShot(x, y) {
  const speed = Math.sqrt(x * x + y * y)
  if (speed <= MOST_SHOT) return { x, y }
  return { x: (x / speed) * MOST_SHOT, y: (y / speed) * MOST_SHOT }
}

function knock(a, b, hits) {
  if (a.vx === 0 && a.vy === 0 && b.vx === 0 && b.vy === 0) return
  const dx = b.x - a.x
  const dy = b.y - a.y
  const apart2 = dx * dx + dy * dy
  const reach = 2 * R
  if (apart2 >= reach * reach || apart2 === 0) return
  const apart = Math.sqrt(apart2)
  const nx = dx / apart
  const ny = dy / apart
  const overlap = (reach - apart) / 2
  a.x -= nx * overlap
  a.y -= ny * overlap
  b.x += nx * overlap
  b.y += ny * overlap
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny
  if (closing <= 0) return
  const push = ((1 + BOUNCE_BALLS) * closing) / 2
  a.vx -= push * nx
  a.vy -= push * ny
  b.vx += push * nx
  b.vy += push * ny
  hits.push({ kind: 'ball', a: a.n, b: b.n, power: closing })
}

function cushion(ball, [x1, y1, x2, y2], hits) {
  const ex = x2 - x1
  const ey = y2 - y1
  let t = ((ball.x - x1) * ex + (ball.y - y1) * ey) / (ex * ex + ey * ey)
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const px = x1 + ex * t
  const py = y1 + ey * t
  const dx = ball.x - px
  const dy = ball.y - py
  const d2 = dx * dx + dy * dy
  if (d2 >= R * R || d2 === 0) return
  const d = Math.sqrt(d2)
  const nx = dx / d
  const ny = dy / d
  ball.x = px + nx * R
  ball.y = py + ny * R
  const into = ball.vx * nx + ball.vy * ny
  if (into >= 0) return
  ball.vx -= (1 + BOUNCE_CUSHIONS) * into * nx
  ball.vy -= (1 + BOUNCE_CUSHIONS) * into * ny
  hits.push({ kind: 'cushion', a: ball.n, power: -into })
}

/**
 * Moves the balls on one step. Returns what happened in it: the knocks (`hits`, for the sounds, and the first ball
 * the cue ball touched) and the balls that dropped (`dropped`, by number).
 */
export function stepWorld(world) {
  const hits = []
  const dropped = []
  for (const b of world) {
    if (b.down || (b.vx === 0 && b.vy === 0)) continue
    b.x += b.vx * STEP
    b.y += b.vy * STEP
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy)
    const slower = speed - SLOWING * STEP - speed * DRAG * STEP
    if (slower <= STILL) {
      b.vx = 0
      b.vy = 0
    } else {
      b.vx *= slower / speed
      b.vy *= slower / speed
    }
  }
  for (let i = 0; i < world.length; i += 1) {
    if (world[i].down) continue
    for (let j = i + 1; j < world.length; j += 1) if (!world[j].down) knock(world[i], world[j], hits)
  }
  for (const b of world) {
    if (b.down || (b.vx === 0 && b.vy === 0)) continue
    for (const c of CUSHIONS) cushion(b, c, hits)
    // Into a pocket: near enough its middle, or (should it ever happen) off the table altogether.
    const pocket = POCKETS.find((p) => {
      const dx = b.x - p.x
      const dy = b.y - p.y
      return dx * dx + dy * dy < p.r * p.r
    })
    if (pocket || Math.abs(b.x) > W + 0.07 || Math.abs(b.y) > L + 0.07) {
      b.down = true
      b.vx = 0
      b.vy = 0
      if (pocket) {
        b.x = pocket.x
        b.y = pocket.y
      }
      dropped.push(b.n)
    }
  }
  return { hits, dropped }
}

export const stopped = (world) => world.every((b) => b.down || (b.vx === 0 && b.vy === 0))

/**
 * One strike played out to its end: the cue ball sent off at speed `shot` from `balls`. Returns the balls left on
 * the table where they stopped (kept to four decimals), the ones that dropped in the order they did, the first ball
 * the cue ball touched (null for none), and how many steps it took.
 */
export function playShot(balls, shot) {
  const world = worldOf(balls)
  const cue = world.find((b) => b.n === 0)
  cue.vx = shot.x
  cue.vy = shot.y
  const dropped = []
  let firstHit = null
  let steps = 0
  while (steps < MOST_STEPS) {
    const step = stepWorld(world)
    steps += 1
    for (const hit of step.hits) {
      if (firstHit === null && hit.kind === 'ball' && (hit.a === 0 || hit.b === 0)) firstHit = hit.a === 0 ? hit.b : hit.a
    }
    dropped.push(...step.dropped)
    if (stopped(world)) break
  }
  return {
    end: world.filter((b) => !b.down).map((b) => ({ n: b.n, x: keep(b.x), y: keep(b.y) })),
    dropped,
    firstHit,
    steps,
  }
}

/** A free place for a ball near `spot`: the spot itself, else a little further down the table each try. */
export function freeSpot(balls, spot) {
  for (let k = 0; k < 60; k += 1) {
    const at = { x: spot.x, y: spot.y + k * 2.1 * R * (spot.y < 0 ? -1 : 1) }
    if (Math.abs(at.y) > L - R) break
    if (balls.every((b) => (b.x - at.x) ** 2 + (b.y - at.y) ** 2 >= (2 * R) ** 2)) return { x: keep(at.x), y: keep(at.y) }
  }
  return { x: spot.x, y: spot.y }
}
