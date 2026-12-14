/**
 * The people in the shooting games (product owner, 2026-11-25: more human walking, minimal faces and bodies, and
 * variety): how each one looks (`Look`, drawn from a seed, so the same person always looks the same), and how to
 * draw them walking, running, standing, fighting or fallen, seen from the side (the sniper's city) or from the front
 * or behind (the tower battle, where they come at the player or march away).
 *
 * A body, its feet at (0, 0) and `size` tall: the head on top, a neck, the trunk to the hips at a little under half
 * the height, legs of a thigh and a shin with a knee, arms of an upper arm and a forearm with an elbow. Walking, the
 * legs swing about the hips, each knee bending as its leg comes forward, the body rising and falling a little with
 * each step and the arms swinging against the legs.
 */

export type Look = {
  /** Height, head and build (shoulders and trunk), each about 1. */
  height: number
  head: number
  build: number
  skin: string
  shirt: string
  pants: string
  shoes: string
  hair: 'none' | 'short' | 'long' | 'cap' | 'beanie' | 'bun' | 'helmet'
  hairColour: string
}

/** The head's radius against the height. */
export const HEAD_RATIO = 0.115
/** Where the hips are, against the height. */
export const HIP_RATIO = 0.47

const SKINS = ['#f1c7a3', '#e0ac85', '#c68b5f', '#9a6440', '#6e4428', '#f5d6bd']
const SHIRTS = ['#c84b4b', '#3c6fb4', '#e0a43a', '#4f9a63', '#8a5bb0', '#d9d4c7', '#2f3440', '#c96f2d', '#2e8c95', '#b04d7d']
const PANTS = ['#2a3142', '#3b3b3f', '#4a5a7a', '#5a4632', '#202226', '#6b6f78']
const HAIRS: Look['hair'][] = ['none', 'short', 'short', 'long', 'cap', 'beanie', 'bun', 'short']
const HAIR_COLOURS = ['#1d1612', '#3b2617', '#7a4b26', '#c9a15a', '#8c8c8c', '#141414']

/** A person's look from a seed: the same seed, the same person. */
export function lookFor(seed: number): Look {
  let s = (Math.abs(Math.floor(seed)) * 9301 + 49297) % 233280 || 1
  const rand = () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]
  return {
    height: 0.86 + rand() * 0.26,
    head: 0.9 + rand() * 0.22,
    build: 0.8 + rand() * 0.45,
    skin: pick(SKINS),
    shirt: pick(SHIRTS),
    pants: pick(PANTS),
    shoes: rand() < 0.5 ? '#151515' : '#5a3a22',
    hair: pick(HAIRS),
    hairColour: pick(HAIR_COLOURS),
  }
}

export type Pose = {
  mode: 'walk' | 'run' | 'stand' | 'fight'
  /** Where the legs are in their cycle (radians): grows with the distance walked, so the feet do not slide. */
  phase: number
  /** Seconds, for standing's small sway and a fight's blows. */
  time: number
  /** Which way the person faces across the screen (seen from the side). */
  facing: 1 | -1
  view: 'side' | 'front' | 'back'
  /** A spear in hand (the battle's soldiers), and a helmet's colour instead of hair. */
  spear?: boolean
  helmet?: string
  /** Fallen: how long ago, which way, and whether the head was shot away. */
  dead?: { age: number; fall: 1 | -1; headless: boolean }
}

type P = { x: number; y: number }
const limb = (from: P, angle: number, length: number, facing: number): P => ({
  x: from.x + Math.sin(angle) * length * facing,
  y: from.y + Math.cos(angle) * length,
})

function line(ctx: CanvasRenderingContext2D, colour: string, width: number, ...points: P[]) {
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
  ctx.stroke()
}

/** A colour a little darker, for the limbs on the far side. */
function shade(hex: string, by = 0.72) {
  const n = parseInt(hex.slice(1), 16)
  const c = (v: number) => Math.round(v * by)
  return `rgb(${c((n >> 16) & 255)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`
}

/** The head: skin, hair (or a cap, a beanie, a helmet), and a face of two dots and a line, as seen. */
function drawHead(ctx: CanvasRenderingContext2D, c: P, r: number, look: Look, pose: Pose) {
  const f = pose.facing
  ctx.fillStyle = look.skin
  ctx.beginPath()
  ctx.arc(c.x, c.y, r, 0, Math.PI * 2)
  ctx.fill()
  const hair = pose.helmet ? 'helmet' : look.hair
  ctx.fillStyle = pose.helmet ?? look.hairColour
  const back = pose.view === 'back'
  if (hair === 'helmet') {
    ctx.beginPath()
    ctx.arc(c.x, c.y - r * 0.1, r * 1.12, Math.PI, 0)
    ctx.fill()
    ctx.fillRect(c.x - r * 1.18, c.y - r * 0.15, r * 2.36, r * 0.22)
  } else if (hair === 'cap') {
    ctx.beginPath()
    ctx.arc(c.x, c.y - r * 0.15, r * 1.02, Math.PI, 0)
    ctx.fill()
    if (pose.view === 'side') ctx.fillRect(c.x + (f > 0 ? r * 0.4 : -r * 1.5), c.y - r * 0.28, r * 1.1, r * 0.22)
  } else if (hair === 'beanie') {
    ctx.beginPath()
    ctx.arc(c.x, c.y - r * 0.05, r * 1.06, Math.PI * 1.05, Math.PI * 1.95)
    ctx.fill()
  } else if (hair !== 'none') {
    // Hair over the top and the back of the head; long hair down to the shoulders, a bun behind.
    ctx.beginPath()
    if (back) ctx.arc(c.x, c.y, r * 1.03, 0, Math.PI * 2)
    else if (pose.view === 'front') ctx.arc(c.x, c.y - r * 0.08, r * 1.03, Math.PI * 1.05, Math.PI * 1.95)
    else ctx.arc(c.x - f * r * 0.12, c.y - r * 0.05, r * 1.02, f > 0 ? Math.PI * 0.75 : Math.PI * 1.25, f > 0 ? Math.PI * 1.95 : Math.PI * 0.05, f < 0)
    ctx.fill()
    if (hair === 'long') {
      const x = pose.view === 'side' ? c.x - f * r * 0.7 : c.x
      ctx.fillRect(x - r * (pose.view === 'side' ? 0.35 : 1), c.y, r * (pose.view === 'side' ? 0.7 : 2), r * 1.5)
    }
    if (hair === 'bun') {
      ctx.beginPath()
      ctx.arc(pose.view === 'side' ? c.x - f * r * 0.95 : c.x, c.y - r * (pose.view === 'side' ? 0.35 : 1.05), r * 0.42, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  if (back || pose.dead?.headless) return
  // The face: two dots and a short line; from the side one eye, set towards the front.
  ctx.fillStyle = '#141414'
  const eye = Math.max(r * 0.13, 0.0003)
  if (pose.view === 'front') {
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.arc(c.x + side * r * 0.36, c.y - r * 0.05, eye, 0, Math.PI * 2)
      ctx.fill()
    }
    line(ctx, '#5a2e22', Math.max(r * 0.1, 0.0002), { x: c.x - r * 0.25, y: c.y + r * 0.42 }, { x: c.x + r * 0.25, y: c.y + r * 0.42 })
  } else {
    ctx.beginPath()
    ctx.arc(c.x + f * r * 0.5, c.y - r * 0.08, eye, 0, Math.PI * 2)
    ctx.fill()
    line(ctx, '#5a2e22', Math.max(r * 0.1, 0.0002), { x: c.x + f * r * 0.55, y: c.y + r * 0.42 }, { x: c.x + f * r * 0.85, y: c.y + r * 0.38 })
  }
}

/**
 * A person standing with their feet at (`x`, `y`), `size` tall, looking as `look` says and moving as `pose` says.
 * Everything is in the caller's units (the world's), so it shrinks with distance as the caller scales it.
 */
export function drawPerson(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, look: Look, pose: Pose) {
  const s = size
  const f = pose.facing
  const run = pose.mode === 'run'
  const moving = pose.mode === 'walk' || run
  const swing = run ? 0.78 : pose.mode === 'walk' ? 0.42 : pose.mode === 'fight' ? 0.18 : 0
  const a = pose.phase
  ctx.save()
  ctx.translate(x, y)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (pose.dead) {
    // Fallen: the knees give, then the body goes over, and after a while fades away.
    const t = Math.min(1, pose.dead.age / 0.45)
    ctx.globalAlpha *= Math.max(0, Math.min(1, 4 - pose.dead.age))
    ctx.rotate(pose.dead.fall * t * t * (Math.PI / 2))
  } else if (run) ctx.rotate(f * 0.22 * (pose.view === 'side' ? 1 : 0))
  else if (pose.mode === 'fight') ctx.rotate(f * 0.12)

  // The body rises and falls a little with each step; standing, it sways from one foot to the other.
  const bob = moving ? (Math.cos(2 * a) - 1) * s * (run ? 0.022 : 0.012) : 0
  const sway = pose.mode === 'stand' && !pose.dead ? Math.sin(pose.time * 1.3 + a) * s * 0.012 : 0
  const head = s * HEAD_RATIO * look.head
  const hip = { x: sway, y: -s * HIP_RATIO + bob }
  const lean = run ? 0.18 : pose.mode === 'walk' ? 0.05 : pose.mode === 'fight' ? 0.14 : 0
  const neck = { x: hip.x + (pose.view === 'side' ? f * lean * s * 0.4 : 0), y: -s + head * 2 + bob }
  const shoulder = { x: neck.x, y: neck.y + s * 0.05 }
  const thigh = s * HIP_RATIO * 0.52
  const shin = s * HIP_RATIO * 0.5
  const upperArm = s * 0.19
  const forearm = s * 0.17
  const trunk = s * 0.15 * look.build
  const legW = s * 0.085
  const armW = s * 0.06

  if (pose.view === 'side') {
    const leg = (phase: number, colour: string) => {
      const thighAngle = swing * Math.sin(phase)
      // The knee bends as the leg comes forward, and straightens to take the weight.
      const bend = moving ? 0.12 + (run ? 1.1 : 0.6) * Math.max(0, Math.cos(phase)) : pose.mode === 'fight' ? 0.3 : 0.06
      const knee = limb(hip, thighAngle, thigh, f)
      const foot = limb(knee, thighAngle - bend, shin, f)
      line(ctx, colour, legW, hip, knee, foot)
      line(ctx, look.shoes, legW * 1.05, foot, { x: foot.x + f * s * 0.06, y: foot.y })
    }
    const arm = (phase: number, colour: string, hand: string) => {
      const upper = -swing * 0.9 * Math.sin(phase) + (run ? 0.25 : 0)
      const bend = run ? 1.5 : moving ? 0.35 : 0.12
      const elbow = limb(shoulder, upper, upperArm, f)
      const wrist = limb(elbow, upper - bend, forearm, f)
      line(ctx, colour, armW, shoulder, elbow, wrist)
      ctx.fillStyle = hand
      ctx.beginPath()
      ctx.arc(wrist.x, wrist.y, armW * 0.62, 0, Math.PI * 2)
      ctx.fill()
      return wrist
    }
    // Far side first, a shade darker; then the trunk; then the near side.
    leg(a + Math.PI, shade(look.pants))
    arm(a, shade(look.shirt), shade(look.skin))
    line(ctx, look.shirt, trunk, hip, shoulder)
    line(ctx, look.pants, trunk * 0.95, { x: hip.x, y: hip.y - s * 0.02 }, { x: hip.x, y: hip.y + s * 0.03 })
    leg(a, look.pants)
    const hand = arm(a + Math.PI, look.shirt, look.skin)
    if (pose.spear) {
      // A spear held level-ish, thrust forward in a fight.
      const thrust = pose.mode === 'fight' ? (Math.sin(pose.time * 14) + 1) * 0.5 * s * 0.25 : 0
      line(ctx, '#6b4a2a', s * 0.03, { x: hand.x - f * s * 0.3, y: hand.y + s * 0.08 }, { x: hand.x + f * (s * 0.5 + thrust), y: hand.y - s * 0.12 })
      ctx.fillStyle = '#d9dde3'
      ctx.beginPath()
      ctx.moveTo(hand.x + f * (s * 0.5 + thrust), hand.y - s * 0.12)
      ctx.lineTo(hand.x + f * (s * 0.42 + thrust), hand.y - s * 0.07)
      ctx.lineTo(hand.x + f * (s * 0.62 + thrust), hand.y - s * 0.17)
      ctx.fill()
    }
  } else {
    // Seen from the front or behind: each step lifts a foot; the arms swing forward and back (shortening as seen).
    const spread = s * 0.06 * look.build
    for (const side of [-1, 1]) {
      const phase = a + (side < 0 ? 0 : Math.PI)
      const lift = moving ? Math.max(0, Math.sin(phase)) * s * (run ? 0.12 : 0.06) : 0
      const hipSide = { x: hip.x + side * spread, y: hip.y }
      const knee = { x: hipSide.x + side * s * 0.01, y: hipSide.y + thigh - lift * 0.9 }
      const foot = { x: hipSide.x + side * s * 0.012, y: -lift * 0.4 }
      line(ctx, side < 0 ? look.pants : shade(look.pants, 0.86), legW, hipSide, knee, foot)
      line(ctx, look.shoes, legW * 1.1, { x: foot.x - s * 0.02, y: foot.y }, { x: foot.x + s * 0.02, y: foot.y })
    }
    line(ctx, look.shirt, trunk * 1.25, hip, shoulder)
    for (const side of [-1, 1]) {
      const phase = a + (side < 0 ? Math.PI : 0)
      const reach = moving ? 1 - 0.3 * Math.max(0, Math.sin(phase)) : 1
      const sh = { x: shoulder.x + side * s * 0.1 * look.build, y: shoulder.y + s * 0.02 }
      const elbow = { x: sh.x + side * s * 0.03, y: sh.y + upperArm * reach }
      const wrist = { x: elbow.x + side * s * 0.01, y: elbow.y + forearm * reach * (run ? 0.6 : 1) }
      line(ctx, look.shirt, armW, sh, elbow, wrist)
      ctx.fillStyle = look.skin
      ctx.beginPath()
      ctx.arc(wrist.x, wrist.y, armW * 0.62, 0, Math.PI * 2)
      ctx.fill()
      if (pose.spear && side > 0) {
        line(ctx, '#6b4a2a', s * 0.03, { x: wrist.x, y: wrist.y + s * 0.15 }, { x: wrist.x, y: wrist.y - s * 0.55 })
        ctx.fillStyle = '#d9dde3'
        ctx.beginPath()
        ctx.moveTo(wrist.x - s * 0.03, wrist.y - s * 0.55)
        ctx.lineTo(wrist.x, wrist.y - s * 0.68)
        ctx.lineTo(wrist.x + s * 0.03, wrist.y - s * 0.55)
        ctx.fill()
      }
    }
  }
  line(ctx, look.skin, s * 0.045, { x: neck.x, y: neck.y - head * 0.2 }, shoulder)
  const centre = { x: neck.x + (pose.view === 'side' ? f * head * 0.15 : 0), y: neck.y - head }
  if (pose.dead?.headless) {
    // Where the head was.
    ctx.fillStyle = '#9e0f16'
    ctx.beginPath()
    ctx.arc(centre.x, neck.y - head * 0.25, head * 0.6, 0, Math.PI * 2)
    ctx.fill()
  } else drawHead(ctx, centre, head, look, pose)
  ctx.restore()
}
