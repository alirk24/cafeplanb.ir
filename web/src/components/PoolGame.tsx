import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  CUSHIONS,
  FOOT_SPOT,
  HALF_L,
  HALF_W,
  HEAD_SPOT,
  LEAST_SHOT,
  MOST_SHOT,
  MOST_STEPS,
  POCKETS,
  R,
  STEP,
  clampShot,
  groupOf,
  stepWorld,
  stopped,
  worldOf,
  type Ball,
  type Moving,
} from '../../../shared/pool.js'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { PoolGame as PoolState, SocialMessage } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, useOnChange, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** The wooden rim's width round the cloth (table units); the picture's half width and half length. */
const FRAME = 0.11
const VIEW_W = HALF_W + FRAME
const VIEW_L = HALF_L + FRAME
const STEP_MS = STEP * 1000
/** How long a strike's result ("foul: the cue ball went down") stays in the status line (milliseconds). */
const SAY_MS = 2600
/** Knock sounds no closer together than this (milliseconds), so a cluster does not crackle. */
const KNOCK_GAP_MS = 25
/** One tap of the fine-aim buttons turns the cue this much (radians, about a quarter of a degree). */
const NUDGE = 0.004

/** Each ball's colour: 1 to 7 and 9 to 15 (the same colour, striped), the 8 black. */
const COLOURS: Record<number, string> = {
  1: '#f2c14e',
  2: '#2a5bd7',
  3: '#d63c3c',
  4: '#6b3fa0',
  5: '#ef7d22',
  6: '#1e9b55',
  7: '#8c2a2a',
  8: '#10131a',
}
const colourOf = (n: number) => COLOURS[n > 8 ? n - 8 : n] ?? '#fffaf0'

/** What each foul is called, as the status line says it. */
const FOULS: Record<string, string> = {
  scratch: 'خطا: توپ سفید افتاد',
  nothing: 'خطا: به هیچ توپی نخورد',
  wrong: 'خطا: اول به توپ حریف خورد',
  'black-first': 'خطا: اول به توپ سیاه خورد',
}
const GROUP_NAMES = { solids: 'ساده (۱ تا ۷)', stripes: 'راه‌راه (۹ تا ۱۵)' }

/** A strike being played out on the table, step by step as the server played it (shared/pool.js). */
type Replay = {
  n: number
  world: Moving[]
  steps: number
  owed: number
  last: number
  ended: boolean
  dropped: number[]
  knockedAt: number
}

/**
 * Where a line from the cue ball at `angle` first meets something: a ball (the "ghost ball" spot where the cue
 * ball would touch it, and the ball), or a cushion. For the aiming line.
 */
function aimLine(balls: Ball[], cue: Ball, angle: number) {
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  let best = Infinity
  let target: Ball | null = null
  for (const b of balls) {
    if (b.n === 0) continue
    // Where the cue ball's middle comes within two radii of this ball's middle.
    const fx = cue.x - b.x
    const fy = cue.y - b.y
    const along = fx * dx + fy * dy
    const c = fx * fx + fy * fy - 4 * R * R
    const disc = along * along - c
    if (disc < 0) continue
    const t = -along - Math.sqrt(disc)
    if (t > 0 && t < best) {
      best = t
      target = b
    }
  }
  // The cushions the cue ball's middle cannot pass.
  for (const t of [
    dx > 0 ? (HALF_W - R - cue.x) / dx : dx < 0 ? (-HALF_W + R - cue.x) / dx : Infinity,
    dy > 0 ? (HALF_L - R - cue.y) / dy : dy < 0 ? (-HALF_L + R - cue.y) / dy : Infinity,
  ]) {
    if (t > 0 && t < best) {
      best = t
      target = null
    }
  }
  return { ghost: { x: cue.x + dx * best, y: cue.y + dy * best }, target }
}

/**
 * Billiards inside a chat (product owner, 2026-11-25): eight-ball, simply played. Point the cue by touching the
 * table where to send the cue ball (the buttons beside the strength bar turn it a hair at a time); pull the
 * strength bar and let go to strike. The line shows where the cue ball meets the first ball and where that ball
 * will go. The server plays each strike out (shared/pool.js); this board plays the same strike out again with the
 * same physics, with the click of every touch and the drop into the pockets.
 */
export default function PoolGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<PoolState>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moving, setMoving] = useState(false)
  const [said, setSaid] = useState<{ text: string; until: number } | null>(null)
  const [power, setPower] = useState(0)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId && !moving

  const canvas = useRef<HTMLCanvasElement>(null)
  const replay = useRef<Replay | null>(null)
  const aim = useRef(-Math.PI / 2)
  const powerRef = useRef(0)
  const pulling = useRef<{ x: number; y: number; width: number } | null>(null)
  // How far each ball has rolled (its number turns with it), kept from one strike to the next.
  const rolled = useRef(new Map<number, { x: number; y: number }>())
  const latest = useRef(game)
  useEffect(() => {
    latest.current = game
  })

  const balls = useCallback((): Ball[] => game?.balls ?? [], [game])

  // —— Drawing ——

  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const w = el.clientWidth
    const h = el.clientHeight
    if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) {
      el.width = Math.round(w * ratio)
      el.height = Math.round(h * ratio)
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const s = w / (VIEW_W * 2)
    const X = (x: number) => w / 2 + x * s
    const Y = (y: number) => h / 2 + y * s

    // The wooden rim, with its grain catching the light, and the sights along it.
    const wood = ctx.createLinearGradient(0, 0, w, h)
    wood.addColorStop(0, '#7a4824')
    wood.addColorStop(0.5, '#5c3418')
    wood.addColorStop(1, '#3f2210')
    ctx.fillStyle = wood
    ctx.beginPath()
    ctx.roundRect(0, 0, w, h, 18)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 220, 170, 0.12)'
    ctx.lineWidth = 1
    for (let k = 1; k < 9; k += 1) {
      ctx.beginPath()
      ctx.roundRect(k * 0.8, k * 0.8, w - k * 1.6, h - k * 1.6, 18 - k)
      ctx.stroke()
    }
    ctx.fillStyle = '#f3e6c8'
    const rim = HALF_W + FRAME * 0.55
    for (let k = 1; k < 8; k += 1) {
      if (k === 4) continue
      const y = -HALF_L + (k * HALF_L) / 4
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(X(side * rim), Y(y), 2.2, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    for (const x of [-0.25, 0, 0.25]) {
      for (const end of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(X(x), Y(end * (HALF_L + FRAME * 0.55)), 2.2, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // The cushions, a darker green, and the cloth inside them, lit from above.
    ctx.fillStyle = '#145e3b'
    ctx.fillRect(X(-HALF_W - 0.035), Y(-HALF_L - 0.035), 2 * (HALF_W + 0.035) * s, 2 * (HALF_L + 0.035) * s)
    const cloth = ctx.createRadialGradient(X(0), Y(0), s * 0.1, X(0), Y(0), s * 1.2)
    cloth.addColorStop(0, '#2fa86b')
    cloth.addColorStop(1, '#1b7448')
    ctx.fillStyle = cloth
    ctx.fillRect(X(-HALF_W), Y(-HALF_L), 2 * HALF_W * s, 2 * HALF_L * s)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (const [x1, y1, x2, y2] of CUSHIONS) {
      ctx.moveTo(X(x1), Y(y1))
      ctx.lineTo(X(x2), Y(y2))
    }
    ctx.stroke()
    // The head string and the foot spot, faint.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.beginPath()
    ctx.moveTo(X(-HALF_W), Y(HEAD_SPOT.y))
    ctx.lineTo(X(HALF_W), Y(HEAD_SPOT.y))
    ctx.stroke()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
    ctx.beginPath()
    ctx.arc(X(FOOT_SPOT.x), Y(FOOT_SPOT.y), 2, 0, Math.PI * 2)
    ctx.fill()

    // The pockets: a leather rim and the dark hole.
    for (const p of POCKETS) {
      ctx.beginPath()
      ctx.arc(X(p.x), Y(p.y), (p.r + 0.012) * s, 0, Math.PI * 2)
      ctx.fillStyle = '#2b1a0e'
      ctx.fill()
      const hole = ctx.createRadialGradient(X(p.x), Y(p.y), 1, X(p.x), Y(p.y), p.r * s)
      hole.addColorStop(0, '#000000')
      hole.addColorStop(1, '#151515')
      ctx.beginPath()
      ctx.arc(X(p.x), Y(p.y), p.r * s, 0, Math.PI * 2)
      ctx.fillStyle = hole
      ctx.fill()
    }

    // The balls: the strike being played out, or the table as it stands.
    const r = replay.current
    const now = r ? r.world.filter((b) => !b.down) : balls().map((b) => ({ ...b, vx: 0, vy: 0, down: false }))
    const radius = R * s
    for (const b of now) {
      ctx.beginPath()
      ctx.arc(X(b.x) + radius * 0.25, Y(b.y) + radius * 0.35, radius, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
      ctx.fill()
    }
    for (const b of now) {
      const x = X(b.x)
      const y = Y(b.y)
      ctx.save()
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.clip()
      const striped = b.n > 8
      ctx.fillStyle = b.n === 0 || striped ? '#fbf7ec' : colourOf(b.n)
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
      const roll = rolled.current.get(b.n) ?? { x: 0, y: 0 }
      if (striped) {
        // The stripe turns as the ball rolls.
        const tilt = Math.sin(roll.y) * radius * 0.6
        ctx.fillStyle = colourOf(b.n)
        ctx.fillRect(x - radius, y - radius * 0.52 + tilt, radius * 2, radius * 1.04)
      }
      if (b.n !== 0) {
        // The number on its white disc, on the side of the ball that faces up.
        const ox = Math.sin(roll.x) * radius * 0.5
        const oy = Math.sin(roll.y) * radius * 0.5
        const facing = Math.cos(roll.x) * Math.cos(roll.y)
        if (facing > -0.2) {
          ctx.beginPath()
          ctx.ellipse(x + ox, y + oy, radius * 0.48 * Math.abs(Math.cos(roll.x)) + radius * 0.06, radius * 0.48 * Math.abs(Math.cos(roll.y)) + radius * 0.06, 0, 0, Math.PI * 2)
          ctx.fillStyle = '#fbf7ec'
          ctx.fill()
          if (facing > 0.4) {
            ctx.fillStyle = '#14161c'
            ctx.font = `800 ${Math.max(7, Math.round(radius * 0.72))}px sans-serif`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(String(b.n), x + ox, y + oy + 0.5)
          }
        }
      } else {
        ctx.beginPath()
        ctx.arc(x + Math.sin(roll.x) * radius * 0.5, y + Math.sin(roll.y) * radius * 0.5, radius * 0.12, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(214, 60, 60, 0.7)'
        ctx.fill()
      }
      const shine = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.4, radius * 0.05, x, y, radius)
      shine.addColorStop(0, 'rgba(255, 255, 255, 0.85)')
      shine.addColorStop(0.3, 'rgba(255, 255, 255, 0.1)')
      shine.addColorStop(1, 'rgba(0, 0, 0, 0.35)')
      ctx.fillStyle = shine
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
      ctx.restore()
    }

    // My turn: where the cue ball goes and what it meets, then the cue itself, drawn back as the bar is pulled.
    const g = latest.current
    const cue = balls().find((b) => b.n === 0)
    if (!r && cue && g?.status === 'active' && g.turnUserId === userId) {
      const angle = aim.current
      const { ghost, target } = aimLine(balls(), cue, angle)
      const mine = g.groups[userId]
      const cleared = mine ? !balls().some((b) => groupOf(b.n) === mine) : false
      const allowed =
        !target ||
        !g.shots ||
        (mine ? (cleared ? target.n === 8 : groupOf(target.n) === mine) : target.n !== 8)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 5])
      ctx.beginPath()
      ctx.moveTo(X(cue.x), Y(cue.y))
      ctx.lineTo(X(ghost.x), Y(ghost.y))
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(X(ghost.x), Y(ghost.y), radius, 0, Math.PI * 2)
      ctx.strokeStyle = allowed ? 'rgba(255, 255, 255, 0.9)' : '#ff5a4a'
      ctx.lineWidth = 1.5
      ctx.stroke()
      if (target) {
        // The ball hit goes off along the line between the two middles; the cue ball glances off across it.
        const nx = target.x - ghost.x
        const ny = target.y - ghost.y
        const d = Math.hypot(nx, ny) || 1
        ctx.strokeStyle = allowed ? 'rgba(255, 255, 255, 0.8)' : 'rgba(255, 90, 74, 0.8)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(X(target.x), Y(target.y))
        ctx.lineTo(X(target.x + (nx / d) * 0.28), Y(target.y + (ny / d) * 0.28))
        ctx.stroke()
        const across = Math.cos(angle) * -ny / d + Math.sin(angle) * nx / d
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(X(ghost.x), Y(ghost.y))
        ctx.lineTo(X(ghost.x + (-ny / d) * 0.14 * Math.sign(across || 1)), Y(ghost.y + (nx / d) * 0.14 * Math.sign(across || 1)))
        ctx.stroke()
        if (!allowed) {
          ctx.strokeStyle = '#ff5a4a'
          ctx.lineWidth = 2
          const k = radius * 0.5
          ctx.beginPath()
          ctx.moveTo(X(ghost.x) - k, Y(ghost.y) - k)
          ctx.lineTo(X(ghost.x) + k, Y(ghost.y) + k)
          ctx.moveTo(X(ghost.x) + k, Y(ghost.y) - k)
          ctx.lineTo(X(ghost.x) - k, Y(ghost.y) + k)
          ctx.stroke()
        }
      }
      // The cue: a tip, a pale shaft, a dark wrapped butt, and its shadow on the cloth.
      const back = R + 0.02 + powerRef.current * 0.28
      const length = 1.05
      const bx = -Math.cos(angle)
      const by = -Math.sin(angle)
      const from = { x: cue.x + bx * back, y: cue.y + by * back }
      const to = { x: cue.x + bx * (back + length), y: cue.y + by * (back + length) }
      ctx.lineCap = 'round'
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)'
      ctx.lineWidth = 7
      ctx.beginPath()
      ctx.moveTo(X(from.x) + 4, Y(from.y) + 6)
      ctx.lineTo(X(to.x) + 4, Y(to.y) + 6)
      ctx.stroke()
      const shaft = ctx.createLinearGradient(X(from.x), Y(from.y), X(to.x), Y(to.y))
      shaft.addColorStop(0, '#f3e2c0')
      shaft.addColorStop(0.55, '#d9b47c')
      shaft.addColorStop(0.62, '#2a1a10')
      shaft.addColorStop(1, '#4a2a16')
      for (const [width, part] of [
        [5.5, shaft],
        [2, 'rgba(255, 255, 255, 0.25)'],
      ] as const) {
        ctx.strokeStyle = part
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(X(from.x), Y(from.y))
        ctx.lineTo(X(to.x), Y(to.y))
        ctx.stroke()
      }
      ctx.strokeStyle = '#3b6fb6'
      ctx.lineWidth = 5.5
      ctx.lineCap = 'butt'
      ctx.beginPath()
      ctx.moveTo(X(from.x), Y(from.y))
      ctx.lineTo(X(from.x + bx * 0.012), Y(from.y + by * 0.012))
      ctx.stroke()
      ctx.lineCap = 'round'
    }
  }, [balls, userId])

  // —— The frame loop: running only while a strike moves ——

  const looping = useRef(false)
  const frame = useRef<(now: number) => void>(() => undefined)
  const kick = useCallback(() => {
    if (looping.current) return
    looping.current = true
    requestAnimationFrame((now) => frame.current(now))
  }, [])

  useEffect(() => {
    frame.current = (now: number) => {
      const r = replay.current
      if (r && !r.ended) {
        r.owed += Math.min(100, now - r.last)
        r.last = now
        while (r.owed >= STEP_MS && !r.ended) {
          r.owed -= STEP_MS
          const { hits, dropped } = stepWorld(r.world)
          r.steps += 1
          for (const b of r.world) {
            if (b.down || (b.vx === 0 && b.vy === 0)) continue
            const roll = rolled.current.get(b.n) ?? { x: 0, y: 0 }
            rolled.current.set(b.n, { x: roll.x + (b.vx * STEP) / R, y: roll.y + (b.vy * STEP) / R })
          }
          for (const hit of hits) {
            if (now - r.knockedAt < KNOCK_GAP_MS || hit.power < 0.05) continue
            r.knockedAt = now
            if (hit.kind === 'cushion') playSound('bump', Math.min(1, hit.power * 0.35))
            else playSound('clack', Math.min(2.2, 0.5 + hit.power * 0.5))
          }
          for (const n of dropped) {
            r.dropped.push(n)
            playSound('pocket')
            navigator.vibrate?.(20)
          }
          if (stopped(r.world) || r.steps >= MOST_STEPS) r.ended = true
        }
      }
      // Done once the strike has stopped and the server has counted it.
      if (r && r.ended && (latest.current?.shots ?? 0) >= r.n) {
        replay.current = null
        setMoving(false)
        const shot = latest.current?.lastShot
        if (shot && shot.n === r.n) {
          const mine = shot.by === userId
          const down = shot.dropped.filter((n) => n !== 0).length
          const text = shot.foul ? FOULS[shot.foul] : down ? `${mine ? 'انداختی' : `${them} انداخت`}: ${fa(down)} توپ` : ''
          if (text) setSaid({ text, until: performance.now() + SAY_MS })
        }
      }
      draw()
      if (replay.current || pulling.current) requestAnimationFrame((t) => frame.current(t))
      else looping.current = false
    }
  }, [draw, userId, them])

  useEffect(() => {
    draw()
    const redraw = () => draw()
    window.addEventListener('resize', redraw)
    return () => window.removeEventListener('resize', redraw)
  }, [draw])

  // A result said for a moment, then gone.
  useEffect(() => {
    if (!said) return
    const timer = window.setTimeout(() => setSaid(null), Math.max(0, said.until - performance.now()))
    return () => window.clearTimeout(timer)
  }, [said])

  const play = useCallback(
    (n: number, start: Ball[], shot: { x: number; y: number }) => {
      const world = worldOf(start)
      const cue = world.find((b) => b.n === 0)
      if (!cue) return
      cue.vx = shot.x
      cue.vy = shot.y
      replay.current = { n, world, steps: 0, owed: 0, last: performance.now(), ended: false, dropped: [], knockedAt: 0 }
      setMoving(true)
      setSaid(null)
      kick()
    },
    [kick],
  )

  // The other player's strike (or mine, if this board did not send it): played out as it comes in.
  useOnChange(`${game?.id ?? ''}:${game?.shots ?? 0}`, (before) => {
    const g = latest.current
    if (!g?.lastShot || g.lastShot.n !== g.shots) return
    if (replay.current?.n === g.shots) return
    if (!before.startsWith(`${g.id}:`)) return
    playSound('cue', Math.hypot(g.lastShot.shot.x, g.lastShot.shot.y) / MOST_SHOT + 0.4)
    play(g.shots, g.lastShot.start, g.lastShot.shot)
  })

  // On a new turn of mine, the cue points at the nearest ball I may play.
  const turnKey = myTurn && game ? `${game.id}:${game.shots}` : ''
  useEffect(() => {
    if (!turnKey) return
    const g = latest.current
    const cue = g?.balls.find((b) => b.n === 0)
    if (!g || !cue) return
    const mine = g.groups[userId]
    const left = mine ? g.balls.filter((b) => groupOf(b.n) === mine) : g.balls.filter((b) => b.n !== 0 && b.n !== 8)
    const options = left.length ? left : g.balls.filter((b) => b.n === 8)
    const nearest = options.sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y))[0]
    if (nearest) aim.current = Math.atan2(nearest.y - cue.y, nearest.x - cue.x)
    draw()
  }, [turnKey, userId, draw])

  const party = useOutcome(game?.id, moving ? null : outcomeFor(game, userId))

  // —— Aiming and striking ——

  function point(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!myTurn || busy || !game) return
    const cue = game.balls.find((b) => b.n === 0)
    if (!cue) return
    const box = e.currentTarget.getBoundingClientRect()
    const s = box.width / (VIEW_W * 2)
    const x = (e.clientX - box.left - box.width / 2) / s
    const y = (e.clientY - box.top - box.height / 2) / s
    if (Math.hypot(x - cue.x, y - cue.y) < R * 1.5) return
    aim.current = Math.atan2(y - cue.y, x - cue.x)
    draw()
  }

  function nudge(by: number) {
    aim.current += by
    playSound('tap', 1.4)
    draw()
  }

  function pull(e: ReactPointerEvent<HTMLDivElement>, kind: 'down' | 'move' | 'up') {
    if (!myTurn || busy) return
    const box = e.currentTarget.getBoundingClientRect()
    if (kind === 'down') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // A pointer the browser no longer knows: the pull still works while the finger stays on the bar.
      }
      pulling.current = { x: e.clientX, y: e.clientY, width: box.width }
      kick()
      return
    }
    const from = pulling.current
    if (!from) return
    // Pulled back (towards the bar's start, whichever way the page reads) as far as most of its length: full strength.
    const strength = Math.min(1, Math.hypot(e.clientX - from.x, e.clientY - from.y) / (from.width * 0.8))
    if (kind === 'move') {
      powerRef.current = strength
      setPower(strength)
      return
    }
    pulling.current = null
    powerRef.current = 0
    setPower(0)
    if (strength * MOST_SHOT >= LEAST_SHOT * 1.2) strike(strength)
    else draw()
  }

  async function strike(strength: number) {
    if (!game) return
    const shot = clampShot(Math.cos(aim.current) * strength * MOST_SHOT, Math.sin(aim.current) * strength * MOST_SHOT)
    playSound('cue', strength + 0.4)
    navigator.vibrate?.(12)
    play(game.shots + 1, game.balls, shot)
    await send(() => moveGame(peerId, 'pool', game.id, { x: shot.x, y: shot.y }), true)
  }

  async function send(work: () => Promise<{ message: SocialMessage }>, striking = false) {
    if (busy) return
    setBusy(true)
    setError('')
    onLocalChange()
    try {
      onGameMessage((await work()).message)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
      // The strike was refused: it never happened.
      if (striking) {
        replay.current = null
        setMoving(false)
        draw()
      }
    } finally {
      setBusy(false)
    }
  }

  // Each player's balls still on the table, for the strip at the top.
  const onTable = game?.balls ?? []
  const groupLeft = (group: 'solids' | 'stripes' | null) => (group ? onTable.filter((b) => groupOf(b.n) === group).map((b) => b.n) : [])
  const myGroup = game?.groups[userId] ?? null
  const theirGroup = game?.groups[peerId] ?? null

  let status = 'بازی را شروع کن؛ هشت‌توپ، شکستن با تو'
  if (moving) status = 'توپ‌ها در حرکت‌اند…'
  else if (said) status = said.text
  else if (game?.status === 'finished') status = game.winner === userId ? 'بردی! 🏆' : 'باختی'
  else if (running) status = myTurn ? (game.shots ? 'نوبت تو: نشانه بگیر و میله را بکش' : 'نوبت تو: بشکن!') : `در انتظار ${them}`

  const strip = (name: string, group: 'solids' | 'stripes' | null, leading: boolean, isMe: boolean) => (
    <div className={`pool-player${leading ? ' turn' : ''}`}>
      <strong>{isMe ? 'تو' : <bdi>{name}</bdi>}</strong>
      <span className="pool-group">{group ? GROUP_NAMES[group] : 'میز باز'}</span>
      <span className="pool-left" aria-label={`${fa(groupLeft(group).length)} توپ مانده`}>
        {groupLeft(group).map((n) => (
          <i key={n} className={n > 8 ? 'striped' : ''} style={{ background: n > 8 ? undefined : colourOf(n), color: colourOf(n) }} />
        ))}
      </span>
    </div>
  )

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running && !moving)
  return (
    <div className="pool">
      {party && <Confetti />}
      <div className="pool-players">
        {strip('تو', myGroup, Boolean(running && game?.turnUserId === userId), true)}
        {strip(them, theirGroup, Boolean(running && game?.turnUserId === peerId), false)}
      </div>
      {error && <p className="error-text">{error}</p>}

      <div className="pool-stage" style={{ aspectRatio: String(VIEW_W / VIEW_L) }}>
        <canvas
          ref={canvas}
          className="pool-canvas"
          role="img"
          aria-label="میز بیلیارد از بالا؛ جایی از میز را بزن تا چوب به آن سمت نشانه برود"
          onPointerDown={point}
          onPointerMove={(e) => e.buttons && point(e)}
        />
      </div>

      <p className="ttt-status" role="status">
        {status}
      </p>

      {running && (
        <div className="pool-controls" dir="ltr">
          <button type="button" className="pool-nudge" disabled={!myTurn} aria-label="کمی به چپ" onClick={() => nudge(-NUDGE)}>
            ‹
          </button>
          <div
            className={`pool-power${myTurn ? '' : ' off'}`}
            role="slider"
            aria-label="قدرت ضربه: بکش و رها کن"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(power * 100)}
            onPointerDown={(e) => pull(e, 'down')}
            onPointerMove={(e) => pull(e, 'move')}
            onPointerUp={(e) => pull(e, 'up')}
            onPointerCancel={() => {
              pulling.current = null
              powerRef.current = 0
              setPower(0)
            }}
          >
            <span className="pool-power-fill" style={{ width: `${power * 100}%` }} />
            <span className="pool-power-label" dir="rtl">
              {power ? `قدرت ${fa(Math.round(power * 100))}٪` : 'بکش و رها کن'}
            </span>
          </div>
          <button type="button" className="pool-nudge" disabled={!myTurn} aria-label="کمی به راست" onClick={() => nudge(NUDGE)}>
            ›
          </button>
        </div>
      )}
      {!running && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy || moving} onClick={() => send(() => startGame(peerId, 'pool'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}
