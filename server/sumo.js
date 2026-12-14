/**
 * Sumo (product owner, 2026-11-25): a two-player game played live, each on their own phone. Two players stand on
 * a round platform seen from above; each tilts their phone to move, and taps "dash" for a short burst that rams
 * the other. They bump each other; whoever goes over the edge loses the round. The wind pushes both, dash and
 * all, and the platform slowly shrinks so a round always ends. Best of three rounds.
 *
 * The server runs the game (sumoLive.js) and both phones only draw what it says, so neither can cheat by
 * moving themselves. This file is the physics alone, a pure step over a round, so it can be tested.
 *
 * The platform is measured in its own units: its centre is (0, 0) and it starts with radius 1.
 */

export const ARENA_START = 1
export const ARENA_SMALLEST = 0.5
/** How fast the platform shrinks (units a second): from the start to its smallest in 50 seconds. */
const ARENA_SHRINK = 0.01
/** A player's radius. */
export const BODY = 0.14
/** How strongly a full tilt moves a player, how fast that speed fades, and the fastest a player runs. */
const PULL = 1.6
const FRICTION = 1.2
const MOST_SPEED = 1.2
/** A dash: how much speed it adds at once, the fastest it can make a player, and how long until the next one. */
export const DASH_SPEED = 1.15
const DASH_MOST_SPEED = 1.9
export const DASH_COOLDOWN = 1.5
/** Above 1, a bump throws the two apart a little harder than they met: livelier than real, and more fun. */
const BOUNCE = 1.1
/** A tilt smaller than this does not aim a dash (it goes the way the player is moving, or at the other). */
const AIM_DEADZONE = 0.15
/** The wind: when the first gust comes, how long each lasts, and how hard it pushes at first and at most. */
const WIND_FIRST = 3
const WIND_LENGTH = 1.2
const WIND_START = 0.3
const WIND_MOST = 0.9
export const ROUND_WINS_NEEDED = 2

export const arenaRadius = (time) => Math.max(ARENA_SMALLEST, ARENA_START - time * ARENA_SHRINK)
export const windStrength = (time) => Math.min(WIND_MOST, WIND_START + time * 0.015)

const clamp = (v, low, high) => Math.max(low, Math.min(high, v))

/** A new round between `aId` (on the left) and `bId` (on the right), standing still, facing each other. */
export function newRound(aId, bId) {
  return {
    time: 0,
    arena: ARENA_START,
    players: {
      [aId]: { x: -0.45, y: 0, vx: 0, vy: 0, cooldown: 0 },
      [bId]: { x: 0.45, y: 0, vx: 0, vy: 0, cooldown: 0 },
    },
    wind: { x: 0, y: 0 },
    windUntil: 0,
    nextWind: WIND_FIRST,
    over: false,
    /** The round's winner's id, 'draw' when both went over together, null while it runs. */
    winner: null,
  }
}

/** A tilt as sent by a phone, made safe: each axis a number from -1 to 1 (anything else counts as level). */
export function cleanTilt(tilt) {
  const axis = (v) => (Number.isFinite(v) ? clamp(v, -1, 1) : 0)
  return { x: axis(tilt?.x), y: axis(tilt?.y) }
}

/** Where a dash goes: the way the phone is tilted, else the way the player is moving, else at the other player. */
function dashDirection(me, tilt, other) {
  for (const [x, y, least] of [
    [tilt.x, tilt.y, AIM_DEADZONE],
    [me.vx, me.vy, 0.1],
    [other.x - me.x, other.y - me.y, 1e-6],
  ]) {
    const length = Math.hypot(x, y)
    if (length > least) return { x: x / length, y: y / length }
  }
  return { x: 1, y: 0 }
}

/**
 * Moves the round on `dt` seconds, in place. `inputs` has, for each player's id, their tilt `{ x, y }` (each -1
 * to 1, y towards the bottom of the screen) and `dash: true` when they tapped dash since the last step. `rand`
 * gives numbers in [0, 1) for the wind.
 */
export function stepRound(round, inputs, dt, rand = Math.random) {
  if (round.over) return round
  const ids = Object.keys(round.players)
  const [a, b] = ids.map((id) => round.players[id])
  round.time += dt
  round.arena = arenaRadius(round.time)

  // A gust: a random direction, harder as the round goes on.
  if (round.time >= round.nextWind) {
    const angle = rand() * Math.PI * 2
    const strength = windStrength(round.time) * (0.7 + rand() * 0.3)
    round.wind = { x: Math.cos(angle) * strength, y: Math.sin(angle) * strength }
    round.windUntil = round.time + WIND_LENGTH
    round.nextWind = round.time + 2.5 + rand() * 2
  }
  if (round.time >= round.windUntil) round.wind = { x: 0, y: 0 }

  for (const id of ids) {
    const me = round.players[id]
    const other = me === a ? b : a
    const input = inputs[id] || {}
    const tilt = cleanTilt(input)
    me.cooldown = Math.max(0, me.cooldown - dt)
    me.vx = (me.vx + (tilt.x * PULL + round.wind.x) * dt) * Math.exp(-FRICTION * dt)
    me.vy = (me.vy + (tilt.y * PULL + round.wind.y) * dt) * Math.exp(-FRICTION * dt)
    let most = MOST_SPEED
    if (input.dash && me.cooldown === 0) {
      const dir = dashDirection(me, tilt, other)
      me.vx += dir.x * DASH_SPEED
      me.vy += dir.y * DASH_SPEED
      me.cooldown = DASH_COOLDOWN
      most = DASH_MOST_SPEED
    }
    const speed = Math.hypot(me.vx, me.vy)
    // A player going faster than a run (just after a dash, or a bump) keeps that speed; only more is cut.
    const limit = Math.max(most, Math.min(speed, DASH_MOST_SPEED))
    if (speed > limit) {
      me.vx *= limit / speed
      me.vy *= limit / speed
    }
    me.x += me.vx * dt
    me.y += me.vy * dt
  }

  // A bump: the two are pushed apart, and their speeds along the line between them swap, a little harder.
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dist = Math.hypot(dx, dy)
  if (dist < BODY * 2) {
    const nx = dist > 1e-9 ? dx / dist : 1
    const ny = dist > 1e-9 ? dy / dist : 0
    const overlap = BODY * 2 - dist
    a.x -= (nx * overlap) / 2
    a.y -= (ny * overlap) / 2
    b.x += (nx * overlap) / 2
    b.y += (ny * overlap) / 2
    const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
    if (closing < 0) {
      const push = (-(1 + BOUNCE) * closing) / 2
      a.vx -= push * nx
      a.vy -= push * ny
      b.vx += push * nx
      b.vy += push * ny
    }
  }

  // Over the edge: a player whose middle is past it falls. Both at once is a draw.
  const fell = ids.filter((id) => Math.hypot(round.players[id].x, round.players[id].y) > round.arena)
  if (fell.length) {
    round.over = true
    round.winner = fell.length === 2 ? 'draw' : ids.find((id) => id !== fell[0])
  }
  return round
}

/** How the computer plays, at each level: how hard it tilts, whether it allows for the wind, how often it dashes. */
const BOT_STYLE = {
  easy: { strength: 0.45, windSense: 0, dashReach: 0.42, dashChance: 0.02 },
  medium: { strength: 0.7, windSense: 0.5, dashReach: 0.5, dashChance: 0.06 },
  hard: { strength: 0.95, windSense: 1, dashReach: 0.6, dashChance: 0.25 },
}

/**
 * The computer's input for this step: it goes for the other player, but heads back to the middle when it is near
 * the edge, allows for the wind (from medium up), and dashes when the other is close in front of it.
 */
export function botInput(round, botId, level = 'medium', rand = Math.random) {
  const style = BOT_STYLE[level] || BOT_STYLE.medium
  const me = round.players[botId]
  const otherId = Object.keys(round.players).find((id) => id !== botId)
  const other = round.players[otherId]
  const fromMiddle = Math.hypot(me.x, me.y)
  // Near the edge: back towards the middle first; otherwise at the other player, aiming past them to push.
  const nearEdge = fromMiddle > round.arena * 0.62
  let aimX = nearEdge ? -me.x : other.x - me.x
  let aimY = nearEdge ? -me.y : other.y - me.y
  const length = Math.hypot(aimX, aimY) || 1
  aimX /= length
  aimY /= length
  // Its own speed slows it down a little, so it does not overshoot; the wind is leaned against.
  let x = aimX * style.strength - me.vx * 0.25 - (round.wind.x / PULL) * style.windSense
  let y = aimY * style.strength - me.vy * 0.25 - (round.wind.y / PULL) * style.windSense
  const size = Math.hypot(x, y)
  if (size > 1) {
    x /= size
    y /= size
  }
  const gap = Math.hypot(other.x - me.x, other.y - me.y)
  const facing = ((other.x - me.x) * aimX + (other.y - me.y) * aimY) / (gap || 1)
  const dash = !nearEdge && me.cooldown === 0 && gap < style.dashReach && facing > 0.8 && rand() < style.dashChance * 4
  return { x, y, dash }
}

/**
 * A round's result, kept on the game: the score, the round in the list, and the game over once someone has won
 * enough rounds. A draw (both over the edge together) is noted but counts for nobody. Changes `game` in place.
 */
export function recordRound(game, winner) {
  if (game.status !== 'active') return
  game.rounds.push({ winner })
  if (winner === 'draw') return
  game.score[winner] = (game.score[winner] || 0) + 1
  if (game.score[winner] >= ROUND_WINS_NEEDED) {
    game.status = 'finished'
    game.winner = winner
    game.turnUserId = null
  }
}
