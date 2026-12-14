/**
 * Tower battle (product owner, 2026-11-25): two players, each a sniper on a tower on a hill, the blue tower at one
 * end of the field and the red at the other. Stick-figure soldiers march out of each tower towards the other; where
 * two from opposite sides meet they fight hand to hand until one falls. Each player snipes the other side's soldiers
 * (a shot to the head is a headshot). A soldier who reaches the other tower wins the game for his side.
 *
 * This file is what the server (which runs the battle, server/battleLive.js) and the app (which draws it and aims)
 * must agree on: where the towers are, how the field is seen in depth from each tower, where a soldier's head and
 * body are on that picture, and what a shot at a point hits. Along the field, x runs from 0 (the blue tower's end)
 * to FIELD_W (the red's).
 */

export const FIELD_W = 2
/** The picture's height: tall, as a phone held upright (9 by 16), the same as the one-player sniper's. */
export const VIEW_H = 1.78
/** Where each tower stands, and how near its foot an enemy soldier must come to have reached it. */
export const TOWER_X = { blue: 0.12, red: FIELD_W - 0.12 }
export const TOWER_REACH = 0.05
/** A soldier's height, his head's radius. */
export const SOLDIER = 0.05
export const HEAD = 0.0062
/** Seconds between a sniper's shots (the bolt worked). */
export const RELOAD_SECONDS = 0.85

/** Which way each side marches. */
export const DIR = { blue: 1, red: -1 }

/**
 * Each player sees the field in depth from the top of their own tower (product owner, 2026-11-25): the other
 * tower straight ahead on the horizon, the road running to it, the other side's soldiers coming down it at the
 * player and their own marching away. A soldier's place across the road (his lane, -1 to 1) comes from his id, so
 * both phones and the server agree on it.
 *
 * The picture is 1 wide and VIEW_H tall; the horizon is at HORIZON_Y. Something `d` along the field from the
 * player's tower and `lane` across the road is seen at a scale of FOCAL / (d + NEAR): its feet at
 * (0.5 + lane · ROAD · scale, HORIZON_Y + EYE · scale), a soldier SOLDIER_H · scale tall.
 */
export const HORIZON_Y = 0.8
const FOCAL = 0.336
const NEAR = 0.2
const EYE = 0.524
const ROAD = 0.25
export const SOLDIER_H = 0.1
/** The head's radius and the hips' height, against a soldier's height (figureArt.ts draws them the same). */
const HEAD_RATIO = 0.115
const HIP_RATIO = 0.47

/** A soldier's lane across the road, from his id: the same on every phone and on the server. */
export function laneOf(id) {
  const x = Math.sin(id * 12.9898 + 78.233) * 43758.5453
  return (x - Math.floor(x)) * 1.6 - 0.8
}

/** How far along the field `x` is from `team`'s tower. */
export const distanceFrom = (team, x) => (team === 'blue' ? x - TOWER_X.blue : TOWER_X.red - x)

/** Where something `x` along the field and `lane` across the road is seen from `team`'s tower: its feet, and its scale. */
export function project(team, x, lane = 0) {
  const scale = FOCAL / (Math.max(0, distanceFrom(team, x)) + NEAR)
  return { x: 0.5 + lane * ROAD * scale, y: HORIZON_Y + EYE * scale, scale }
}

/** Where a standing soldier's parts are, seen from `team`'s tower: his feet, head (and its radius), neck and hip. */
export function bodyInView(team, x, lane) {
  const feet = project(team, x, lane)
  const size = SOLDIER_H * feet.scale
  const r = size * HEAD_RATIO
  const head = { x: feet.x, y: feet.y - size + r }
  return { size, r, feet: { x: feet.x, y: feet.y }, head, neck: { x: feet.x, y: head.y + r }, hip: { x: feet.x, y: feet.y - size * HIP_RATIO } }
}

function toSegment(p, a, b) {
  const ex = b.x - a.x
  const ey = b.y - a.y
  const len = ex * ex + ey * ey
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / len)) : 0
  return Math.hypot(p.x - (a.x + ex * t), p.y - (a.y + ey * t))
}

/** What a shot at `p` (on `team`'s picture) hits on a soldier at `x` in `lane`: his head, his body, or nothing. */
export function hitInView(team, x, lane, p) {
  const { size, r, feet, head, neck, hip } = bodyInView(team, x, lane)
  if (Math.hypot(p.x - head.x, p.y - head.y) <= r * 1.15) return 'head'
  if (toSegment(p, neck, hip) <= size * 0.09) return 'body'
  for (const side of [-1, 1]) {
    if (toSegment(p, { x: hip.x + side * size * 0.06, y: hip.y }, { x: feet.x + side * size * 0.07, y: feet.y }) <= size * 0.05) return 'body'
    const shoulder = { x: neck.x + side * size * 0.1, y: neck.y + size * 0.07 }
    if (toSegment(p, shoulder, { x: shoulder.x + side * size * 0.04, y: shoulder.y + size * 0.36 }) <= size * 0.04) return 'body'
  }
  return null
}
