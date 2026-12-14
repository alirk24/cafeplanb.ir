/**
 * Football with discs (product owner, 2026-11-25): each side has five round pieces and there is one ball. In turn,
 * each player flicks one of their pieces; it slides, knocks into the others and the ball, and bounces off the
 * sides. Getting the ball into the other side's goal scores; two goals win.
 *
 * This file is the physics, and the same file runs in both places: the server works out each shot from where
 * everything stands (that result is the game), and both phones play the same shot out again from the same start,
 * step by step, as the animation. So it uses only arithmetic and square roots (exact in every JavaScript engine),
 * never sines or exponentials, which engines may round differently: the replay then follows the server's shot
 * exactly.
 *
 * The pitch is measured in pitch units: x from -1 (left) to 1 (right), y from -1.5 to 1.5. The challenger defends
 * the end at y = 1.5 and attacks the goal at y = -1.5; their opponent the other way round. Each goal is a box
 * behind its end line, GOAL_HALF either side of the middle and GOAL_DEPTH deep.
 */

export const HALF_WIDTH = 1
export const HALF_LENGTH = 1.5
export const GOAL_HALF = 0.32
export const GOAL_DEPTH = 0.2
export const PIECE_RADIUS = 0.105
export const BALL_RADIUS = 0.055
export const PIECES = 5
export const GOALS_TO_WIN = 2
/**
 * Passes (product owner, 2026-11-29): a shot after which the ball, struck by one of the side's pieces, touches
 * another of that side's pieces before any of the other side's is a pass, and the same player shoots again; up to
 * this many in a row, after which the turn goes over whatever the shot did.
 */
export const MOST_PASSES = 3
/** The speed of the hardest shot (pitch units a second), and of the softest one counted as a shot. */
export const MOST_SHOT = 3
export const LEAST_SHOT = 0.15
/** One step of the physics (seconds), and the most a shot may run before it is called finished. */
export const STEP = 1 / 120
export const MOST_STEPS = 120 * 10

const PIECE_MASS = 1
const BALL_MASS = 0.45
/** How fast each slows down by itself: a steady slowing (units a second²) and a drag in proportion to speed. */
const PIECE_SLOWING = 0.8
const BALL_SLOWING = 0.5
const PIECE_DRAG = 0.45
const BALL_DRAG = 0.5
const BOUNCE_BODIES = 0.9
const BOUNCE_WALLS = 0.72
/** Below this speed a piece or the ball is taken to have stopped. */
const STILL = 0.01

/** Where each side's pieces stand at a kick-off, for the challenger (the opponent's are the same, turned round). */
const FORMATION = [
  { x: 0, y: 1.27 },
  { x: -0.44, y: 0.88 },
  { x: 0.44, y: 0.88 },
  { x: -0.24, y: 0.4 },
  { x: 0.24, y: 0.4 },
]

/** The pitch's edges as straight pieces of wall: the sides, the end lines either side of each goal, each goal's box. */
const L = HALF_LENGTH
const G = GOAL_HALF
const D = GOAL_DEPTH
export const WALLS = [
  [-1, -L, -1, L],
  [1, -L, 1, L],
  [-1, -L, -G, -L],
  [G, -L, 1, -L],
  [-1, L, -G, L],
  [G, L, 1, L],
  [-G, -L, -G, -L - D],
  [G, -L, G, -L - D],
  [-G, -L - D, G, -L - D],
  [-G, L, -G, L + D],
  [G, L, G, L + D],
  [-G, L + D, G, L + D],
]

/**
 * Positions are kept to four decimals, so a game saved and read back starts its next shot from exactly the same
 * place; and never as -0, which a save turns into 0.
 */
const keep = (v) => Math.round(v * 10000) / 10000 || 0

/** Where everything stands at a kick-off: each side's five pieces, and the ball on the centre spot. */
export function kickOff(challengerId, opponentId) {
  return {
    pieces: {
      [challengerId]: FORMATION.map((p) => ({ x: p.x, y: p.y })),
      [opponentId]: FORMATION.map((p) => ({ x: -p.x || 0, y: -p.y })),
    },
    ball: { x: 0, y: 0 },
  }
}

/**
 * The moving world for one shot: the challenger's five pieces (0 to 4), the opponent's (5 to 9), then the ball (10),
 * all still, from `start` (`{ pieces, ball }`, as kept on the game).
 */
export function worldOf(start, challengerId, opponentId) {
  const body = (p, r, m, ball) => ({ x: p.x, y: p.y, vx: 0, vy: 0, r, m, ball })
  return [
    ...start.pieces[challengerId].map((p) => body(p, PIECE_RADIUS, PIECE_MASS, false)),
    ...start.pieces[opponentId].map((p) => body(p, PIECE_RADIUS, PIECE_MASS, false)),
    body(start.ball, BALL_RADIUS, BALL_MASS, true),
  ]
}

/** A shot's speed, no harder than the hardest shot. */
export function clampShot(x, y) {
  const speed = Math.sqrt(x * x + y * y)
  if (speed <= MOST_SHOT) return { x, y }
  return { x: (x / speed) * MOST_SHOT, y: (y / speed) * MOST_SHOT }
}

/** Two bodies touching: pushed apart, and their speeds exchanged along the line between them. */
function bump(a, b, hits, between) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const reach = a.r + b.r
  const apart2 = dx * dx + dy * dy
  if (apart2 >= reach * reach || apart2 === 0) return
  const apart = Math.sqrt(apart2)
  const nx = dx / apart
  const ny = dy / apart
  const overlap = reach - apart
  const total = a.m + b.m
  a.x -= nx * overlap * (b.m / total)
  a.y -= ny * overlap * (b.m / total)
  b.x += nx * overlap * (a.m / total)
  b.y += ny * overlap * (a.m / total)
  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny
  if (closing <= 0) return
  const push = ((1 + BOUNCE_BODIES) * closing) / (1 / a.m + 1 / b.m)
  a.vx -= (push / a.m) * nx
  a.vy -= (push / a.m) * ny
  b.vx += (push / b.m) * nx
  b.vy += (push / b.m) * ny
  hits.push({ kind: a.ball || b.ball ? 'ball' : 'piece', power: closing, x: a.x + nx * a.r, y: a.y + ny * a.r, between })
}

/**
 * A body against one piece of wall: pushed out, and bounced off it. A goal's post is the end of a wall. Returns
 * whether the body was touching it.
 */
function bounce(body, [x1, y1, x2, y2], hits) {
  const ex = x2 - x1
  const ey = y2 - y1
  let t = ((body.x - x1) * ex + (body.y - y1) * ey) / (ex * ex + ey * ey)
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const px = x1 + ex * t
  const py = y1 + ey * t
  const dx = body.x - px
  const dy = body.y - py
  const d2 = dx * dx + dy * dy
  if (d2 >= body.r * body.r || d2 === 0) return false
  const d = Math.sqrt(d2)
  const nx = dx / d
  const ny = dy / d
  body.x = px + nx * body.r
  body.y = py + ny * body.r
  const into = body.vx * nx + body.vy * ny
  if (into >= 0) return true
  body.vx -= (1 + BOUNCE_WALLS) * into * nx
  body.vy -= (1 + BOUNCE_WALLS) * into * ny
  const post = Math.abs(Math.abs(px) - G) < 1e-9 && Math.abs(Math.abs(py) - L) < 1e-9
  hits.push({ kind: post ? 'post' : 'wall', power: -into, x: px, y: py })
  return true
}

/**
 * Starts a shot in `world`: piece `piece` (0 to 9) sent off at speed `shot`, and the shot's own record of who has
 * touched the ball kept on the world (`world.shot`), so the steps after it can tell a pass. The server (playShot)
 * and the app's replay both start a shot this way, so both see the same pass at the same step.
 */
export function startShot(world, piece, shot) {
  world[piece].vx = shot.x
  world[piece].vy = shot.y
  // The shooter's side; its pieces that have touched the ball, in order; whether one of the other side's has;
  // the piece that took the pass, once one has; and, while it keeps the ball, which way from it the ball sits.
  world.shot = { side: piece < PIECES ? 0 : 1, touched: [], theirs: false, trapped: null, hold: null }
  return world
}

/**
 * A pass taken (product owner, 2026-11-29): the ball, after one of the shooter's pieces, reaches another of them
 * before any of the other side's. That piece keeps it: it goes on moving as the ball's knock sends it, and the ball
 * stays at its feet, on the side it came in, for the rest of the shot (holdBall), as if it were dribbling.
 */
function trapPass(world, hits) {
  const shot = world.shot
  if (!shot || shot.theirs || shot.trapped !== null) return
  const ballAt = world.length - 1
  for (const hit of hits) {
    if (hit.kind !== 'ball' || !hit.between) continue
    const other = hit.between[0] === ballAt ? hit.between[1] : hit.between[0]
    if ((other < PIECES ? 0 : 1) !== shot.side) {
      shot.theirs = true
      return
    }
    if (!shot.touched.includes(other)) shot.touched.push(other)
    if (shot.touched.length >= 2) {
      shot.trapped = other
      const ball = world[ballAt]
      const receiver = world[other]
      const dx = ball.x - receiver.x
      const dy = ball.y - receiver.y
      const apart = Math.sqrt(dx * dx + dy * dy) || 1
      shot.hold = { dx: dx / apart, dy: dy / apart }
      return
    }
  }
}

/**
 * The ball kept by the piece that took a pass: placed at its feet, moving with it. Should it run into a wall that
 * way, the piece loses it, and it bounces off the wall as any ball would.
 */
function holdBall(world, hits) {
  const shot = world.shot
  if (!shot?.hold) return
  const ball = world[world.length - 1]
  const receiver = world[shot.trapped]
  const reach = receiver.r + ball.r
  ball.x = receiver.x + shot.hold.dx * reach
  ball.y = receiver.y + shot.hold.dy * reach
  ball.vx = receiver.vx
  ball.vy = receiver.vy
  for (const wall of WALLS) {
    if (bounce(ball, wall, hits)) shot.hold = null
  }
}

/**
 * Moves the world on one step. Returns what happened in it: the knocks (`hits`, each with how hard it was, for the
 * sounds), a goal, if the ball went over a goal line ('top', the challenger's goal against their opponent, or
 * 'bottom'), and the piece that took a pass in this step, if one did (`trapped`).
 */
export function stepWorld(world) {
  const hits = []
  for (const b of world) {
    if (b.vx === 0 && b.vy === 0) continue
    b.x += b.vx * STEP
    b.y += b.vy * STEP
    const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy)
    const slower = speed - (b.ball ? BALL_SLOWING : PIECE_SLOWING) * STEP - speed * (b.ball ? BALL_DRAG : PIECE_DRAG) * STEP
    if (slower <= STILL) {
      b.vx = 0
      b.vy = 0
    } else {
      b.vx *= slower / speed
      b.vy *= slower / speed
    }
  }
  for (let i = 0; i < world.length; i += 1) for (let j = i + 1; j < world.length; j += 1) bump(world[i], world[j], hits, [i, j])
  for (const b of world) for (const wall of WALLS) bounce(b, wall, hits)
  const before = world.shot?.trapped ?? null
  trapPass(world, hits)
  holdBall(world, hits)
  const trapped = world.shot && world.shot.trapped !== before ? world.shot.trapped : null
  const ball = world[world.length - 1]
  const goal = ball.y < -(L + BALL_RADIUS) ? 'top' : ball.y > L + BALL_RADIUS ? 'bottom' : null
  return { hits, goal, trapped }
}

/** Whether everything has stopped. */
export const stopped = (world) => world.every((b) => b.vx === 0 && b.vy === 0)

/**
 * One shot played out to its end: piece `piece` (0 to 9, as in `worldOf`) sent off at speed `shot`. Returns where
 * everything ended, kept to four decimals, the goal it scored, if any ('top' or 'bottom'), how many steps it took
 * (how long it plays out), and whether it was a pass (`pass`, see MOST_PASSES).
 */
export function playShot(start, challengerId, opponentId, piece, shot) {
  const world = startShot(worldOf(start, challengerId, opponentId), piece, shot)
  let goal = null
  let steps = 0
  while (steps < MOST_STEPS && !goal) {
    goal = stepWorld(world).goal
    steps += 1
    if (stopped(world)) break
  }
  const at = (b) => ({ x: keep(b.x), y: keep(b.y) })
  return {
    end: {
      pieces: { [challengerId]: world.slice(0, PIECES).map(at), [opponentId]: world.slice(PIECES, PIECES * 2).map(at) },
      ball: at(world[PIECES * 2]),
    },
    goal,
    steps,
    pass: !goal && world.shot.trapped !== null,
    receiver: !goal ? world.shot.trapped : null,
  }
}

/** Turns tried, nearest first, when the straight way to the goal is blocked: [cosine, sine] of each angle. */
const TURNS = [
  [1.0, 0.0],
  [0.955336, 0.29552],
  [0.955336, -0.29552],
  [0.825336, 0.564642],
  [0.825336, -0.564642],
  [0.62161, 0.783327],
  [0.62161, -0.783327],
  [0.362358, 0.932039],
  [0.362358, -0.932039],
  [0.070737, 0.997495],
  [0.070737, -0.997495],
  [-0.32329, 0.9463],
  [-0.32329, -0.9463],
  [-0.737394, 0.675463],
  [-0.737394, -0.675463],
  [-1.0, -7e-06],
]

/**
 * Where the ball is set for the next shot of the piece that took a pass (product owner, 2026-11-29): at its feet, on
 * the side facing the other side's goal, so the piece stands behind the ball, as in table football games. Turned a
 * little either way if that spot is taken or off the pitch; null when no spot round it is free (the ball then stays
 * where it is).
 */
export function placeForShot(lineup, challengerId, opponentId, receiver) {
  const world = worldOf(lineup, challengerId, opponentId)
  const piece = world[receiver]
  // The challenger attacks the goal at y = -1.5.
  const goalY = receiver < PIECES ? -L : L
  const tx = 0 - piece.x
  const ty = goalY - piece.y
  const length = Math.sqrt(tx * tx + ty * ty) || 1
  const ux = tx / length
  const uy = ty / length
  const reach = PIECE_RADIUS + BALL_RADIUS + 0.004
  for (const [c, sn] of TURNS) {
    const x = piece.x + (ux * c - uy * sn) * reach
    const y = piece.y + (ux * sn + uy * c) * reach
    if (Math.abs(x) > HALF_WIDTH - BALL_RADIUS || Math.abs(y) > L - BALL_RADIUS) continue
    const taken = world.slice(0, PIECES * 2).some((b, i) => i !== receiver && (b.x - x) ** 2 + (b.y - y) ** 2 < (PIECE_RADIUS + BALL_RADIUS) ** 2)
    if (!taken) return { x: keep(x), y: keep(y) }
  }
  return null
}
