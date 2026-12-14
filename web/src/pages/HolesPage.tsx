import { useState } from 'react'
import SoloGame, { type SoloEngine } from '../components/SoloGame'
import { BALL_RADIUS, HOLE_RADIUS, LEVELS, startState, step } from '../holes'
import type { Vec } from '../balance'
import { drawBrickWalls } from '../bricks'

/** How long the "fell in" or "next level" word stays on the board (seconds). */
const FLASH_SECONDS = 1
/** How long the ball takes to sink into a hole, as drawn (seconds). */
const SINK_SECONDS = 0.45
/** A speed (board units a second) that, turned round in one frame, is a bounce off a wall worth a knock. */
const KNOCK_SPEED = 0.35
/** The ball's track on the grass: a new point each time it has rolled this far (board units), and at most this many. */
const TRACK_STEP = 0.015
const TRACK_MOST = 1500
/** The breeze's gusts: one every this many seconds, lasting this long. */
const GUST_EVERY = 5.5
const GUST_LENGTH = 1.6
const levels = (n: number) => `${n.toLocaleString('fa-IR')} مرحله`

/**
 * The breeze over the grass after `t` seconds (product owner, 2026-11-25): a direction drifting slowly and a gust
 * now and then. It is only seen and heard (the grass and the flag move with it); the ball does not feel it.
 */
function breezeAt(t: number) {
  const into = (t % GUST_EVERY) - (GUST_EVERY - GUST_LENGTH)
  const gust = into > 0 ? Math.sin((into / GUST_LENGTH) * Math.PI) : 0
  const angle = -0.5 + Math.sin(t * 0.11) * 1.3
  const strength = 0.3 + gust * 0.7
  return { x: Math.cos(angle) * strength, y: Math.sin(angle) * strength, strength, gust }
}

/** The blades of grass, the same on every board: where each grows (board units), how tall, which green, its own sway. */
const BLADES = (() => {
  let seed = 7
  const next = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  return Array.from({ length: 900 }, () => ({
    x: next() * 2 - 1,
    y: next() * 2 - 1,
    tall: 0.018 + next() * 0.02,
    light: next() < 0.45,
    phase: next() * Math.PI * 2,
  }))
})()

/** The game itself for the shell: holes.ts's physics and levels, and the green drawn from above. */
function holesEngine(): SoloEngine {
  let s = startState()
  let flash = { text: '', until: 0 }
  // The ball sinking into a hole (where, and when it went in); the track it has pressed into this level's grass
  // (null where it broke off: the ball put back at the start).
  let sink: { at: Vec; hole: Vec; since: number; goal: boolean } | null = null
  let track: (Vec | null)[] = []
  let walls: { key: string; picture: HTMLCanvasElement } | null = null
  return {
    reset: () => {
      s = startState()
      flash = { text: '', until: 0 }
      sink = null
      track = []
    },
    frame: (dt, tilt) => {
      const before = s
      s = step(s, tilt, dt)
      // A gust starting: heard, softly.
      const gustSound = breezeAt(before.time).gust === 0 && breezeAt(s.time).gust > 0
      if (s.event === 'none') {
        const last = track[track.length - 1]
        if (!last || Math.hypot(s.pos.x - last.x, s.pos.y - last.y) > TRACK_STEP) {
          track.push({ ...s.pos })
          if (track.length > TRACK_MOST) track.shift()
        }
        // A wall (or the board's edge) turned the ball round: a knock, as hard as it hit.
        const turned = (a: number, b: number) => Math.sign(a) !== Math.sign(b) && Math.abs(a) > KNOCK_SPEED && Math.abs(b) > KNOCK_SPEED * 0.3
        if (turned(before.vel.x, s.vel.x) || turned(before.vel.y, s.vel.y)) {
          return { over: false, sound: 'bump', pitch: Math.min(1.2, Math.hypot(before.vel.x, before.vel.y) * 0.5) }
        }
        return gustSound ? { over: false, sound: 'gust', pitch: 0.7 } : { over: false }
      }
      const level = LEVELS[before.level]
      const goal = s.event === 'scored'
      const hole = goal ? level.goal : level.traps.reduce((a, b) => (Math.hypot(b.x - before.pos.x, b.y - before.pos.y) < Math.hypot(a.x - before.pos.x, a.y - before.pos.y) ? b : a))
      sink = { at: { ...before.pos }, hole, since: s.time, goal }
      // A new level is new grass; after a fall the track stays, and a new one starts from where the ball is put back.
      if (goal) track = []
      else track.push(null)
      if (!goal && !s.over) flash = { text: 'افتاد توی چاله!', until: s.time + FLASH_SECONDS }
      if (goal && !s.over) flash = { text: `مرحلهٔ ${(s.level + 1).toLocaleString('fa-IR')}`, until: s.time + FLASH_SECONDS }
      const sound = s.over ? (s.won ? 'level' : 'lose') : goal ? 'level' : 'fall'
      return { over: s.over, buzz: goal ? 60 : 160, sound }
    },
    score: () => s.cleared,
    // The balls left as hearts; no "·" between, which the app's font draws like a Persian zero.
    live: () => `مرحلهٔ ${(s.level + 1).toLocaleString('fa-IR')} از ${LEVELS.length.toLocaleString('fa-IR')}  ${'❤️'.repeat(s.lives)}`,
    draw: (ctx, size, _height, tilt) => {
      const css = getComputedStyle(ctx.canvas)
      const sun = css.getPropertyValue('--sun').trim() || '#e85a2a'
      const level = LEVELS[s.level]
      const scale = size / 2
      const at = (v: number) => (v + 1) * scale
      const t = s.time
      const breeze = breezeAt(t)
      const r = BALL_RADIUS * scale
      const hole = HOLE_RADIUS * scale

      // The green: grass, mown in stripes, its edge a little darker.
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(0, 0, size, size, 18)
      ctx.clip()
      const lawn = ctx.createLinearGradient(0, 0, size, size)
      lawn.addColorStop(0, '#5fae48')
      lawn.addColorStop(1, '#3f8a36')
      ctx.fillStyle = lawn
      ctx.fillRect(0, 0, size, size)
      const stripes = 8
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
      for (let k = 0; k < stripes; k += 2) ctx.fillRect(0, (k * size) / stripes, size, size / stripes)

      // The blades, bent by the breeze; a ripple runs through them the way it blows.
      for (const light of [false, true]) {
        ctx.strokeStyle = light ? 'rgba(170, 220, 120, 0.75)' : 'rgba(35, 95, 35, 0.7)'
        ctx.lineWidth = light ? 1 : 1.2
        ctx.lineCap = 'round'
        ctx.beginPath()
        for (const blade of BLADES) {
          if (blade.light !== light) continue
          const wave = Math.sin(t * 4 - (blade.x * breeze.x + blade.y * breeze.y) * 6 + blade.phase)
          const sway = breeze.strength * (0.65 + 0.35 * wave)
          const tall = blade.tall * scale
          const bx = at(blade.x)
          const by = at(blade.y)
          const tipX = bx + (breeze.x / (breeze.strength || 1)) * sway * tall
          const tipY = by - tall * (1 - sway * 0.45) + (breeze.y / (breeze.strength || 1)) * sway * tall * 0.5
          ctx.moveTo(bx, by)
          ctx.quadraticCurveTo(bx, by - tall * 0.6, tipX, tipY)
        }
        ctx.stroke()
      }

      // The ball's track: the grass pressed down where it rolled, darker, with a sheen along the middle.
      for (const [width, colour] of [
        [r * 1.3, 'rgba(25, 70, 25, 0.3)'],
        [r * 0.35, 'rgba(210, 240, 190, 0.18)'],
      ] as const) {
        ctx.strokeStyle = colour
        ctx.lineWidth = width
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        let pen = false
        for (const p of track) {
          if (!p) {
            pen = false
            continue
          }
          if (pen) ctx.lineTo(at(p.x), at(p.y))
          else ctx.moveTo(at(p.x), at(p.y))
          pen = true
        }
        ctx.stroke()
      }
      ctx.restore()

      // The traps: holes in the grass, a darker ring of trodden grass round each.
      for (const trap of level.traps) {
        ctx.beginPath()
        ctx.arc(at(trap.x), at(trap.y), hole * 1.25, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(20, 50, 20, 0.35)'
        ctx.fill()
        ctx.beginPath()
        ctx.arc(at(trap.x), at(trap.y), hole, 0, Math.PI * 2)
        ctx.fillStyle = '#0a0d08'
        ctx.fill()
      }

      // The goal: the cup, its white rim, and a ring breathing out from it to draw the eye.
      const gx = at(level.goal.x)
      const gy = at(level.goal.y)
      ctx.beginPath()
      ctx.arc(gx, gy, hole, 0, Math.PI * 2)
      ctx.fillStyle = '#0a0d08'
      ctx.fill()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#fffaf0'
      ctx.stroke()
      const breath = (t * 0.8) % 1
      ctx.beginPath()
      ctx.arc(gx, gy, hole * (1 + breath * 0.9), 0, Math.PI * 2)
      ctx.lineWidth = 2
      ctx.strokeStyle = `rgba(255, 250, 240, ${0.55 * (1 - breath)})`
      ctx.stroke()

      // The walls: brick (bricks.ts), drawn once for each level and size and laid on the board each frame.
      const ratio = ctx.getTransform().a || 1
      const wallsKey = `${s.level}:${size}:${ratio}`
      if (walls?.key !== wallsKey) walls = { key: wallsKey, picture: drawBrickWalls(level.walls, s.level, size, ratio) }
      ctx.drawImage(walls.picture, 0, 0, size, size)

      // A ball sinking: it slides to the hole's middle and shrinks into it; into the goal, a burst of sparks.
      const sinking = sink && t - sink.since < SINK_SECONDS ? sink : null
      if (sinking) {
        const k = (t - sinking.since) / SINK_SECONDS
        const sx = at(sinking.at.x + (sinking.hole.x - sinking.at.x) * Math.min(1, k * 2))
        const sy = at(sinking.at.y + (sinking.hole.y - sinking.at.y) * Math.min(1, k * 2))
        ctx.beginPath()
        ctx.arc(sx, sy, r * (1 - k * 0.85), 0, Math.PI * 2)
        ctx.fillStyle = `rgba(250, 250, 250, ${1 - k * 0.6})`
        ctx.fill()
        if (sinking.goal) {
          for (let n = 0; n < 10; n += 1) {
            const angle = (n / 10) * Math.PI * 2
            const reach = hole * (1 + k * 1.6)
            ctx.beginPath()
            ctx.arc(at(sinking.hole.x) + Math.cos(angle) * reach, at(sinking.hole.y) + Math.sin(angle) * reach, 3 * (1 - k), 0, Math.PI * 2)
            ctx.fillStyle = n % 2 ? sun : '#fffaf0'
            ctx.fill()
          }
        }
      }

      // The flag in the cup: its pole's shadow on the grass, the pole, and the flag flying the way the breeze
      // blows, longer and rippling faster in a gust.
      // Kept inside the board, so a goal near its top still shows its whole flag.
      const poleTop = { x: gx, y: Math.max(6, gy - hole * 3) }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(gx, gy)
      ctx.lineTo(gx + hole * 2.2, gy + hole * 1.5)
      ctx.stroke()
      const across = breeze.x / (breeze.strength || 1)
      const span = hole * 2.4 * (0.6 + 0.4 * breeze.strength) * Math.sign(across || 1) * Math.max(0.3, Math.abs(across))
      const lift = (breeze.y / (breeze.strength || 1)) * hole * 0.35 + (1 - breeze.strength) * hole * 0.5
      const ripple = hole * 0.22 * (0.4 + breeze.strength)
      const speed = 7 + breeze.strength * 8
      const deep = hole * 1.25
      const edge: { x: number; y: number }[] = []
      const parts = 10
      for (let i = 0; i <= parts; i += 1) {
        const u = i / parts
        edge.push({ x: poleTop.x + span * u, y: poleTop.y + lift * u + Math.sin(t * speed - u * 5) * ripple * u })
      }
      ctx.beginPath()
      edge.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      for (let i = parts; i >= 0; i -= 1) ctx.lineTo(edge[i].x, edge[i].y + deep * (1 - (i / parts) * 0.2))
      ctx.closePath()
      ctx.fillStyle = sun
      ctx.fill()
      // A shade along each fold.
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.1)'
      ctx.lineWidth = 1.5
      for (let i = 3; i < parts; i += 4) {
        ctx.beginPath()
        ctx.moveTo(edge[i].x, edge[i].y)
        ctx.lineTo(edge[i].x, edge[i].y + deep * (1 - (i / parts) * 0.2))
        ctx.stroke()
      }
      ctx.strokeStyle = '#fffaf0'
      ctx.lineWidth = 2.5
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(gx, gy)
      ctx.lineTo(poleTop.x, poleTop.y - 2)
      ctx.stroke()

      // The golf ball: a shadow on the low side, then a white ball with dimples that roll with it.
      const bx = at(s.pos.x)
      const by = at(s.pos.y)
      ctx.beginPath()
      ctx.arc(bx + tilt.x * 4 + 2, by + tilt.y * 4 + 3, r, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
      ctx.fill()
      ctx.save()
      ctx.beginPath()
      ctx.arc(bx, by, r, 0, Math.PI * 2)
      ctx.fillStyle = '#fbfbf8'
      ctx.fill()
      ctx.clip()
      const gap = r * 0.42
      const offX = (((s.pos.x * scale * 1.3) % gap) + gap) % gap
      const offY = (((s.pos.y * scale * 1.3) % gap) + gap) % gap
      for (let dx = -r - gap; dx <= r + gap; dx += gap) {
        for (let dy = -r - gap; dy <= r + gap; dy += gap) {
          // Every other row half a step along, as dimples sit.
          const row = Math.round((dy - offY) / gap)
          const px = dx + offX + (row % 2 ? gap / 2 : 0)
          const py = dy + offY
          const out = Math.hypot(px, py) / r
          if (out > 1) continue
          ctx.beginPath()
          ctx.arc(bx + px, by + py, r * 0.075 * (1 - out * 0.5), 0, Math.PI * 2)
          ctx.fillStyle = `rgba(120, 126, 140, ${0.4 * (1 - out * out)})`
          ctx.fill()
        }
      }
      const shade = ctx.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.1, bx, by, r)
      shade.addColorStop(0, 'rgba(255, 255, 255, 0.85)')
      shade.addColorStop(0.5, 'rgba(255, 255, 255, 0)')
      shade.addColorStop(1, 'rgba(60, 70, 90, 0.35)')
      ctx.fillStyle = shade
      ctx.fillRect(bx - r, by - r, r * 2, r * 2)
      ctx.restore()

      // A word for a moment after the ball fell in, or a level began.
      if (flash.text && t < flash.until) {
        ctx.globalAlpha = Math.min(1, (flash.until - t) * 2)
        ctx.font = `800 ${Math.round(size * 0.07)}px Pelak, sans-serif`
        ctx.textAlign = 'center'
        ctx.direction = 'rtl'
        ctx.lineWidth = 5
        ctx.strokeStyle = 'rgba(20, 50, 20, 0.6)'
        ctx.strokeText(flash.text, size / 2, size * 0.53)
        ctx.fillStyle = '#fffaf0'
        ctx.fillText(flash.text, size / 2, size * 0.53)
        ctx.globalAlpha = 1
      }
    },
  }
}

/**
 * Ball and holes (product owner, 2026-11-25): one player, just for fun. Tilt the phone to roll a golf ball over the
 * grass, past the walls and the traps, into the flagged hole (holes.ts is the physics and the levels); three balls
 * for the whole run. The grass and the flag move in a breeze, and the ball leaves its track in the grass. The most
 * levels cleared are kept on the member's account.
 */
export default function HolesPage() {
  const [engine] = useState(holesEngine)
  return (
    <SoloGame
      game="holes"
      title="توپ و چاله"
      engine={engine}
      format={levels}
      intro={{
        heading: 'توپ را به چالهٔ پرچم‌دار برسان',
      }}
      overHeading={(cleared) => (cleared >= LEVELS.length ? 'همهٔ مرحله‌ها را رد کردی! 🏆' : 'توپ‌ها تمام شد')}
      label="زمین چمن از بالا: توپ گلف، دیوارها، چاله‌ها و چالهٔ پرچم‌دار؛ گوشی را کج کن تا توپ بغلتد"
    />
  )
}
