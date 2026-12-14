import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  BOMB,
  DIR,
  FLAT_FIELD,
  GRAVITY,
  GROUND,
  H,
  RELOAD_SECONDS,
  SOLDIER_H,
  STEP,
  TOWER_H,
  TOWER_W,
  TOWER_X,
  W,
  groundAt,
  launch,
  launchPoint,
  throwFrom,
  type Field,
  type Spot,
  type Team,
} from '../../../shared/siege.js'
import { startGame } from '../api'
import { drawPerson, lookFor, type Look } from '../figureArt'
import { sendSiege, useSiegeFrames } from '../realtime'
import { playSound } from '../sound'
import type { SiegeFrame, SiegeGame as SiegeState } from '../types'
import Confetti from './Confetti'
import { TEAM_SHADES, useGameRequest, useNewGameReady, type ChatGameProps } from './useGameRequest'

/** How much of the field is in view: all of it on a computer; on a phone the stretch in front of my tower. */
const VIEW_W_WIDE = W
const VIEW_W_PHONE = 1.75
/** How far a pull at full strength reaches (field units), and the least pull that throws. */
const PULL_FULL = 0.5
const LEAST_POWER = 0.15
/** How far back the pouch comes with the ball at full strength, and how long the bands sway after a throw. */
const POUCH_DRAW = 0.15
const SNAP_SECONDS = 0.7
/** How long the dotted aim shows of the flight, and the rate the bomb's path is kept at (points a second). */
const AIM_PREVIEW_SECONDS = 0.42
const PATH_RATE = 30
/** How often the phone says it is still in the match (milliseconds); the server waits three seconds before pausing. */
const HEARTBEAT_MS = 500
/** Soldiers are carried forward by their pace between the server's frames, but never further than this (seconds). */
const MOST_AHEAD = 0.3
/** How far along the field a soldier goes in one step cycle: his legs keep pace with his feet. */
const STRIDE = 0.03
const WIN_PARTY_MS = 3000
const TEAM_DARK = { blue: '#22386f', red: '#7e1c22' }

type Shade = { light: string; mid: string; dark: string }
type Particle = { x: number; y: number; vx: number; vy: number; life: number; full: number; size: number; color: string; kind: 'fire' | 'smoke' | 'dirt' | 'blood' }
/** A bomb in the air, as this board plays it: its path, from when, and whose. */
type Flying = { team: Team; path: [number, number][]; at: number }
type Ui = Pick<SiegeFrame, 'phase' | 'countdown' | 'ready' | 'winner' | 'stats'>

/** The same "random" numbers every time, so the sky looks the same each game. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/**
 * The night, as the tanks' field has it (product owner, 2026-11-29): stars (some twinkling), clouds, the far ranges,
 * fireflies over the grass, and blades of grass along the top.
 */
const NIGHT = (() => {
  const rand = seeded(29)
  const stars = Array.from({ length: 200 }, () => ({ x: rand() * W, y: rand() * H * 0.62, r: 0.0012 + rand() * 0.0022, twinkle: rand() < 0.35, speed: 1.5 + rand() * 3, phase: rand() * Math.PI * 2 }))
  const clouds = Array.from({ length: 7 }, () => ({ x: rand() * W * 1.2, y: 0.08 + rand() * 0.3, w: 0.18 + rand() * 0.2, speed: 0.004 + rand() * 0.008 }))
  const ranges = [0.55, 0.78].map((depth, n) => Array.from({ length: 61 }, (_, i) => H * (0.66 + n * 0.07) - (Math.sin(i * 0.37 + n * 2) * 0.05 + Math.sin(i * 0.11 + n) * 0.08 + rand() * 0.015) * depth))
  const fireflies = Array.from({ length: 26 }, () => ({ x: rand() * W, lift: 0.02 + rand() * 0.09, phase: rand() * Math.PI * 2, speed: 0.5 + rand() }))
  const grass = Array.from({ length: 360 }, () => ({ x: rand() * W, h: 0.006 + rand() * 0.008 }))
  return { stars, clouds, ranges, fireflies, grass }
})()

const teamColours = (team: Team): Shade => TEAM_SHADES[team]
/** A soldier's look: his own face and build (from his id), his side's colours on his shirt and helmet. */
const soldierLook = (id: number, team: Team): Look => ({ ...lookFor(id * 7 + 3), height: 1, head: 1, shirt: TEAM_SHADES[team].mid, pants: '#3a3f4a', hair: 'helmet' })

/** Where the pouch is pulled back to for a throw at `angle` and `power`: straight back from the way it goes. */
function pulledFor(angle: number, power: number): Spot {
  const a = (angle * Math.PI) / 180
  return { x: -Math.cos(a) * power * POUCH_DRAW, y: Math.sin(a) * power * POUCH_DRAW }
}

/** A pull's throw: the way back from where it began is the way the bomb goes, its length the strength. */
function aimFrom(aim: { start: Spot; now: Spot }, s: number) {
  const dx = (aim.start.x - aim.now.x) / s
  const dy = (aim.start.y - aim.now.y) / s
  const angle = Math.max(2, Math.min(178, (Math.atan2(-dy, dx) * 180) / Math.PI))
  return { angle, power: Math.min(1, Math.hypot(dx, dy) / PULL_FULL) }
}

type Props = ChatGameProps<SiegeState> & {
  /** Whether the board is on screen: put away, it stops playing (the server pauses the battle). */
  visible: boolean
}

/**
 * The slingshot battle inside a chat (product owner, 2026-11-29): the tower battle seen from the side. Each player
 * stands on top of their tower (the starter's blue, at the left) with a slingshot; soldiers march from each tower at
 * the other, fighting where they meet; a player pulls the ball back in the slingshot's pouch (anywhere on the field)
 * and lets go, and the bomb bursts where it lands, felling the other side's soldiers near it. A soldier reaching a
 * tower wins the battle for his side. Played live: the server runs it (server/siegeLive.js) and this board draws it,
 * playing each throw's flight with the same physics (shared/siege.js).
 */
export default function SiegeGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange, visible }: Props) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const them = peerName || 'حریف'
  const gameId = game?.status === 'active' ? game.id : null
  const mine: Team = game && userId === game.opponentId ? 'red' : 'blue'
  const field: Field = game?.field ?? FLAT_FIELD
  const wide = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches
  const viewW = wide ? VIEW_W_WIDE : VIEW_W_PHONE

  const [joined, setJoined] = useState(false)
  const [ui, setUi] = useState<Ui | null>(null)
  const [party, setParty] = useState(false)
  const [peek, setPeek] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = useRef<{ data: SiegeFrame; at: number } | null>(null)
  const flying = useRef<Flying[]>([])
  const particles = useRef<Particle[]>([])
  const pull = useRef<{ start: Spot; now: Spot } | null>(null)
  // When each side last let go (and how far it had pulled), for the bands' sway; when mine is loaded again.
  const released = useRef<Partial<Record<Team, { at: number; pulled: Spot }>>>({})
  const reloadAt = useRef(0)
  const myThrowAt = useRef(-1e9)
  const camera = useRef<number | null>(null)
  const lastFrame = useRef(0)
  const latest = useRef({ mine, viewW, peek, field, joined })
  useEffect(() => {
    latest.current = { mine, viewW, peek, field, joined }
  })

  /** Fire, smoke and dirt where a bomb bursts; blood where a soldier is caught. */
  const spray = (at: Spot, kind: Particle['kind'], count: number, force: number) => {
    for (let k = 0; k < count; k += 1) {
      const a = Math.random() * Math.PI * 2
      const v = force * (0.25 + Math.random() * 0.75)
      const color = kind === 'dirt' ? ['#6b4a2b', '#8a5a2b', '#4f9a3f'][k % 3] : kind === 'blood' ? '#a3121c' : ''
      particles.current.push({ x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - force * 0.6, life: kind === 'smoke' ? 1.6 : 0.6 + Math.random() * 0.5, full: kind === 'smoke' ? 1.6 : 1.1, size: kind === 'smoke' ? 0.025 : kind === 'fire' ? 0.018 : 0.006, color, kind })
    }
  }

  /** Where soldier `id` stands now (from the last frame), or null. */
  const soldierAt = (id: number) => {
    const s = frame.current?.data.soldiers.find((x) => x[0] === id)
    if (!s) return null
    return { x: s[2], y: groundAt(s[2], latest.current.field) - SOLDIER_H * 0.5 }
  }

  useSiegeFrames(gameId, (data) => {
    const before = frame.current?.data
    frame.current = { data, at: performance.now() }
    setUi((was) =>
      was && was.phase === data.phase && was.countdown === data.countdown && was.ready.length === data.ready.length && was.winner === data.winner && JSON.stringify(was.stats) === JSON.stringify(data.stats)
        ? was
        : { phase: data.phase, countdown: data.countdown, ready: data.ready, winner: data.winner, stats: data.stats },
    )
    if (data.phase === 'countdown' && (before?.phase !== 'countdown' || before.countdown !== data.countdown)) playSound('count')
    if (data.phase === 'playing' && before?.phase === 'countdown') playSound('go')
    if (data.phase === 'finished' && before?.phase !== 'finished') {
      const won = data.winner === userId
      playSound(won ? 'win' : 'lose')
      navigator.vibrate?.(won ? [40, 60, 40] : 250)
      if (won) {
        setParty(true)
        window.setTimeout(() => setParty(false), WIN_PARTY_MS)
      }
    }
    const t = performance.now() / 1000
    for (const e of data.events) {
      if (e.k === 'throw') {
        // Mine was played out as I let go; the other's from now, with the same physics.
        if (e.by === userId && t - myThrowAt.current < 3) continue
        const team: Team = e.by === userId ? mine : mine === 'blue' ? 'red' : 'blue'
        flying.current.push({ team, path: throwFrom(team, e.angle, e.power, latest.current.field).path, at: t })
        released.current[team] = { at: t, pulled: pulledFor(e.angle, e.power) }
        playSound('kick', 1.5)
      } else if (e.k === 'boom') {
        spray({ x: e.x, y: e.y }, 'fire', 22, 0.45)
        spray({ x: e.x, y: e.y }, 'smoke', 8, 0.12)
        spray({ x: e.x, y: e.y }, 'dirt', 14, 0.6)
        for (const id of e.kills) {
          const at = soldierAt(id)
          if (at) spray(at, 'blood', 16, 0.3)
        }
        playSound('boom')
        if (e.kills.length) playSound('hit', e.by === userId ? 1 : 0.7)
        navigator.vibrate?.(e.kills.length ? 50 : 20)
      } else if (e.k === 'fell') {
        const at = soldierAt(e.s)
        if (at) spray(at, 'blood', 8, 0.2)
      }
    }
  })

  // While I am in the match and the board is open: that I am still here, twice a second.
  const playing = joined && visible && Boolean(gameId)
  useEffect(() => {
    if (!playing || !gameId) return
    sendSiege({ gameId, ready: true })
    const timer = window.setInterval(() => sendSiege({ gameId, ready: true }), HEARTBEAT_MS)
    return () => {
      window.clearInterval(timer)
      sendSiege({ gameId, leave: true })
    }
  }, [playing, gameId])

  // The board put away, or the game over: out of the match until "ready" is tapped again.
  if ((!visible || !gameId) && joined) setJoined(false)

  function join() {
    if (!gameId) return
    setJoined(true)
    sendSiege({ gameId, ready: true })
  }

  const canThrow = () => joined && frame.current?.data.phase === 'playing' && performance.now() >= reloadAt.current

  // —— Aiming: pull back anywhere on the field and let go ——

  const fieldPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }

  function down(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!canThrow()) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const at = fieldPoint(e)
    pull.current = { start: at, now: at }
    setPeek(false)
  }

  function move(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (pull.current) pull.current.now = fieldPoint(e)
  }

  function up(e: ReactPointerEvent<HTMLCanvasElement>) {
    const aim = pull.current
    pull.current = null
    if (!aim || !gameId || !canThrow()) return
    const { angle, power } = aimFrom(aim, e.currentTarget.getBoundingClientRect().width / viewW)
    if (power < LEAST_POWER) return
    const throwAt = { angle: Math.round(angle * 10) / 10, power: Math.round(power * 1000) / 1000 }
    if (!sendSiege({ gameId, throw: throwAt })) return
    const t = performance.now()
    myThrowAt.current = t / 1000
    reloadAt.current = t + RELOAD_SECONDS * 1000
    flying.current.push({ team: mine, path: throwFrom(mine, throwAt.angle, throwAt.power, field).path, at: t / 1000 })
    released.current[mine] = { at: t / 1000, pulled: pulledFor(throwAt.angle, throwAt.power) }
    playSound('kick', 1.5)
    playSound('whiz', 0.9)
    navigator.vibrate?.(15)
  }

  // —— Drawing, every frame while on screen ——

  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    const now = latest.current
    if (!el || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const cw = el.clientWidth
    const ch = el.clientHeight
    if (el.width !== Math.round(cw * ratio) || el.height !== Math.round(ch * ratio)) {
      el.width = Math.round(cw * ratio)
      el.height = Math.round(ch * ratio)
    }
    const ms = performance.now()
    const t = ms / 1000
    const dt = Math.min(0.05, t - (lastFrame.current || t))
    lastFrame.current = t
    const live = frame.current
    const ahead = live && live.data.phase === 'playing' ? Math.min(MOST_AHEAD, (ms - live.at) / 1000) : 0

    // The bombs in the air, where each is now; those that have landed are let go.
    flying.current = flying.current.filter((f) => (t - f.at) * PATH_RATE < f.path.length)
    const bombs = flying.current.map((f) => {
      const q = (t - f.at) * PATH_RATE
      const i = Math.min(f.path.length - 2, Math.floor(q))
      const k = q - i
      const [x1, y1] = f.path[Math.max(0, i)]
      const [x2, y2] = f.path[Math.min(f.path.length - 1, i + 1)]
      return { f, x: x1 + (x2 - x1) * k, y: y1 + (y2 - y1) * k, i }
    })

    // The camera: on a phone the stretch in front of my tower (or, to look, theirs), following my own bomb.
    const vw = now.viewW
    let target = now.mine === 'blue' ? vw / 2 : W - vw / 2
    if (now.peek) target = W - target
    const mineInAir = bombs.find((b) => b.f.team === now.mine)
    if (mineInAir) target = mineInAir.x
    target = Math.max(vw / 2, Math.min(W - vw / 2, target))
    if (camera.current === null) camera.current = target
    camera.current += (target - camera.current) * Math.min(1, dt * (mineInAir ? 5 : 3))
    const left = vw >= W ? 0 : camera.current - vw / 2
    const s = cw / vw
    const X = (x: number) => (x - left) * s
    const Y = (y: number) => y * s

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    drawSky(ctx, X, Y, s, cw, ch, t, left)
    drawGround(ctx, X, Y, s, ch, now.field, t)
    for (const team of ['blue', 'red'] as const) drawTower(ctx, X, Y, s, team, teamColours(team), t)

    // The soldiers: marching, fighting, fallen (drawn in field units, as the figures are).
    const soldiers = (live?.data.soldiers ?? []).map((row) => {
      const team: Team = row[1] === 0 ? 'blue' : 'red'
      const x = row[2] + (row[4] === 0 ? DIR[team] * row[3] * ahead : 0)
      return { id: row[0], team, x, mode: row[4], age: row[6] + (row[4] === 2 ? ahead : 0) }
    })
    ctx.save()
    ctx.setTransform(ratio * s, 0, 0, ratio * s, -left * s * ratio, 0)
    for (const sd of soldiers) {
      drawPerson(ctx, sd.x, groundAt(sd.x, now.field), SOLDIER_H, soldierLook(sd.id, sd.team), {
        mode: sd.mode === 1 ? 'fight' : sd.mode === 2 ? 'stand' : 'walk',
        phase: sd.x / STRIDE,
        time: t + sd.id,
        facing: DIR[sd.team],
        view: 'side',
        spear: true,
        helmet: TEAM_DARK[sd.team],
        dead: sd.mode === 2 ? { age: sd.age, fall: (-DIR[sd.team] as 1 | -1), headless: false } : undefined,
      })
    }
    ctx.restore()

    // The slingshots on the towers: mine pulled by my finger, each swaying after a throw, loaded when ready.
    for (const team of ['blue', 'red'] as const) {
      let pouch: Spot = { x: 0, y: 0 }
      let loaded = true
      const last = released.current[team]
      if (last && t - last.at < SNAP_SECONDS) {
        const since = t - last.at
        const sway = Math.exp(-6 * since) * Math.cos(28 * since)
        pouch = { x: last.pulled.x * sway, y: last.pulled.y * sway }
      }
      if (team === now.mine) {
        loaded = ms >= reloadAt.current
        if (pull.current && loaded) {
          const { angle, power } = aimFrom(pull.current, s)
          pouch = pulledFor(angle, power)
        }
      } else if (last && t - last.at < RELOAD_SECONDS) loaded = false
      drawSlingshot(ctx, X, Y, s, team, teamColours(team), pouch, loaded, t)
    }

    // The aim: the bomb's way out as dots (the first moment of its flight), and how the throw stands.
    if (pull.current && now.joined && ms >= reloadAt.current) {
      const { angle, power } = aimFrom(pull.current, s)
      if (power >= LEAST_POWER) {
        const from = launchPoint(now.mine)
        const v = launch(angle, power)
        let x = from.x
        let y = from.y
        let vy = v.y
        ctx.fillStyle = '#fffaf0'
        for (let n = 1; n <= AIM_PREVIEW_SECONDS / STEP; n += 1) {
          vy += GRAVITY * STEP
          x += v.x * STEP
          y += vy * STEP
          if (n % 10 === 0) {
            ctx.globalAlpha = 1 - (n / (AIM_PREVIEW_SECONDS / STEP)) * 0.7
            ctx.beginPath()
            ctx.arc(X(x), Y(y), Math.max(1.5, 0.006 * s), 0, Math.PI * 2)
            ctx.fill()
          }
        }
        ctx.globalAlpha = 1
        const ahead2 = now.mine === 'blue' ? angle : 180 - angle
        const label = `زاویه ${Math.round(ahead2).toLocaleString('fa-IR')} درجه · قدرت ${Math.round(power * 100).toLocaleString('fa-IR')} درصد`
        pill(ctx, label, cw / 2, 20, power >= 0.95 ? '#ffd34d' : '#fffaf0')
      }
    }

    // The bombs in flight: a trail of smoke, the black ball, its fuse burning.
    for (const b of bombs) {
      for (let k = 1; k <= 5; k += 1) {
        const p = b.f.path[Math.max(0, b.i - k)]
        ctx.fillStyle = `rgba(230, 230, 230, ${0.28 - k * 0.045})`
        ctx.beginPath()
        ctx.arc(X(p[0]), Y(p[1]), (0.012 + k * 0.003) * s, 0, Math.PI * 2)
        ctx.fill()
      }
      drawBomb(ctx, X(b.x), Y(b.y), s, t)
    }

    // Fire, smoke, dirt and blood.
    for (const p of particles.current) {
      p.life -= dt
      p.vy += (p.kind === 'smoke' ? -0.12 : p.kind === 'fire' ? 0.2 : GRAVITY) * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      if ((p.kind === 'dirt' || p.kind === 'blood') && p.y > groundAt(p.x, now.field)) {
        p.y = groundAt(p.x, now.field)
        p.vx = 0
        p.vy = 0
      }
    }
    particles.current = particles.current.filter((p) => p.life > 0)
    for (const p of particles.current) {
      const q = p.life / p.full
      ctx.globalAlpha = p.kind === 'smoke' ? q * 0.5 : Math.min(1, q * 1.6)
      ctx.fillStyle = p.kind === 'fire' ? (q > 0.6 ? '#fff3b0' : q > 0.3 ? '#ffb02e' : '#e8562a') : p.kind === 'smoke' ? '#6b6b6b' : p.color
      ctx.beginPath()
      ctx.arc(X(p.x), Y(p.y), p.size * s * (p.kind === 'smoke' ? 1.8 - q : 1), 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }, [])

  useEffect(() => {
    if (!visible) return
    let id = 0
    const loop = () => {
      draw()
      id = requestAnimationFrame(loop)
    }
    id = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(id)
  }, [visible, draw])

  const live = joined ? ui : null
  const theyReady = Boolean(live?.ready.includes(peerId))
  let status = ''
  if (game?.status === 'finished') status = game.winner === userId ? 'بردی! 🏆 به برج حریف رسیدی' : 'باختی؛ به برجت رسیدند'
  else if (gameId && !joined) status = `برج تو ${mine === 'blue' ? 'آبی' : 'قرمز'} است`
  else if (live?.phase === 'waiting' || (gameId && !live)) status = theyReady ? 'شروع می‌شود…' : `منتظر ${them}…`
  else if (live?.phase === 'countdown') status = 'آماده باش!'
  else if (live?.phase === 'finished') status = live.winner === userId ? 'بردی! 🏆' : 'باختی'
  // Waiting for the other: said on the field itself, the only words on it.
  const waiting = joined && gameId && (!live || live.phase === 'waiting')

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !gameId)
  return (
    <div className="tanks siege">
      {party && <Confetti />}
      {error && <p className="error-text">{error}</p>}
      <div className="tanks-stage siege-stage" style={{ aspectRatio: String(viewW / H) }}>
        <canvas
          ref={canvas}
          className="tanks-canvas"
          role="img"
          aria-label="میدان تیرکمون؛ سربازهای حریف به سمت برجت می‌آیند؛ از هر جای میدان به عقب بکش و رها کن تا بمب پرتاب شود"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => {
            pull.current = null
          }}
        />
        {!wide && gameId && joined && (
          <button type="button" className="siege-peek" onClick={() => setPeek((p) => !p)} aria-pressed={peek}>
            {peek ? 'برج من' : 'برج حریف'}
          </button>
        )}
        {live?.phase === 'countdown' && (
          <span key={live.countdown} className="sumo-countdown" aria-live="assertive">
            {live.countdown.toLocaleString('fa-IR')}
          </span>
        )}
        {waiting && <span className="siege-waiting">{status}</span>}
      </div>
      <p className="sr-only" role="status">
        {status}
      </p>
      {gameId && !joined && (
        <button type="button" className="btn btn-primary doz-new-game" onClick={join}>
          آماده‌ام
        </button>
      )}
      {!gameId && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'siege'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}

/** A line of words in a dark pill, at the top of the field. */
function pill(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, colour: string) {
  ctx.font = '700 12px Pelak, sans-serif'
  ctx.direction = 'rtl'
  const tw = ctx.measureText(text).width
  ctx.fillStyle = 'rgba(20, 30, 50, 0.55)'
  ctx.beginPath()
  ctx.roundRect(cx - tw / 2 - 10, cy - 12, tw + 20, 24, 12)
  ctx.fill()
  ctx.fillStyle = colour
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, cy + 0.5)
}

// —— The pieces of the picture ——

type Map = (v: number) => number

/**
 * The night sky, as the tanks': deep blue above and a glow low down, stars twinkling, a shooting star now and then,
 * the moon with its halo and seas, dim clouds drifting past it, birds crossing, and the far ranges. The far things
 * move less than the field as the view pans (`left`, where the view starts on the field).
 */
function drawSky(ctx: CanvasRenderingContext2D, X: Map, Y: Map, s: number, cw: number, ch: number, t: number, left: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, ch)
  sky.addColorStop(0, '#050816')
  sky.addColorStop(0.55, '#141a3a')
  sky.addColorStop(1, '#2c2547')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, cw, ch)
  // Far things are drawn as if the view were nearly still.
  const far = (depth: number, x: number) => X(x + left * (1 - depth))
  for (const star of NIGHT.stars) {
    const alpha = star.twinkle ? 0.35 + 0.65 * Math.abs(Math.sin(t * star.speed + star.phase)) : 0.85
    ctx.fillStyle = `rgba(255, 252, 235, ${alpha})`
    ctx.beginPath()
    ctx.arc(far(0.1, star.x), Y(star.y), Math.max(0.6, star.r * s * (star.twinkle ? 0.8 + 0.4 * alpha : 1)), 0, Math.PI * 2)
    ctx.fill()
  }
  // A shooting star every so often, streaking down across the sky.
  const shooting = t % 9
  if (shooting < 0.7) {
    const n = Math.floor(t / 9)
    const sx = ((n * 0.37) % 1) * W
    const sy = 0.05 + ((n * 0.53) % 1) * 0.18
    const q = shooting / 0.7
    const hx = far(0.1, sx + q * 0.35)
    const hy = Y(sy + q * 0.12)
    const trail = ctx.createLinearGradient(hx - 0.12 * s, hy - 0.04 * s, hx, hy)
    trail.addColorStop(0, 'rgba(255, 255, 255, 0)')
    trail.addColorStop(1, `rgba(255, 255, 255, ${0.9 * (1 - q)})`)
    ctx.strokeStyle = trail
    ctx.lineWidth = Math.max(1, 0.003 * s)
    ctx.beginPath()
    ctx.moveTo(hx - 0.12 * s, hy - 0.04 * s)
    ctx.lineTo(hx, hy)
    ctx.stroke()
  }
  // The moon: a halo, the disc, its seas.
  const mx = far(0.05, W * 0.5)
  const my = Y(0.2)
  const halo = ctx.createRadialGradient(mx, my, 0.02 * s, mx, my, 0.22 * s)
  halo.addColorStop(0, 'rgba(240, 235, 200, 0.35)')
  halo.addColorStop(1, 'rgba(240, 235, 200, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(mx - 0.25 * s, my - 0.25 * s, 0.5 * s, 0.5 * s)
  const disc = ctx.createRadialGradient(mx - 0.015 * s, my - 0.015 * s, 0.005 * s, mx, my, 0.055 * s)
  disc.addColorStop(0, '#fffbe6')
  disc.addColorStop(1, '#d9d0aa')
  ctx.fillStyle = disc
  ctx.beginPath()
  ctx.arc(mx, my, 0.055 * s, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(150, 140, 110, 0.35)'
  for (const [cx, cy, cr] of [
    [-0.018, -0.01, 0.012],
    [0.015, 0.012, 0.009],
    [0.006, -0.025, 0.006],
    [-0.01, 0.025, 0.007],
  ]) {
    ctx.beginPath()
    ctx.arc(mx + cx * s, my + cy * s, cr * s, 0, Math.PI * 2)
    ctx.fill()
  }
  // Clouds drifting past the moon, lit at their edges.
  for (const c of NIGHT.clouds) {
    const x = ((c.x + t * c.speed) % (W * 1.3)) - 0.2
    ctx.fillStyle = 'rgba(70, 72, 110, 0.45)'
    ctx.beginPath()
    ctx.ellipse(far(0.3, x), Y(c.y), c.w * s, c.w * 0.16 * s, 0, 0, Math.PI * 2)
    ctx.ellipse(far(0.3, x + c.w * 0.3), Y(c.y - c.w * 0.08), c.w * 0.5 * s, c.w * 0.14 * s, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(220, 215, 190, 0.12)'
    ctx.lineWidth = Math.max(1, 0.003 * s)
    ctx.stroke()
  }
  // Birds crossing the moonlit sky now and then, in a loose V, their wings beating.
  const flight = t % 16
  if (flight < 11) {
    const n = Math.floor(t / 16)
    const dir = n % 2 ? -1 : 1
    const q = flight / 11
    const baseX = dir > 0 ? -0.2 + q * (W + 0.4) : W + 0.2 - q * (W + 0.4)
    const baseY = 0.14 + ((n * 0.41) % 1) * 0.16 + Math.sin(t * 0.8) * 0.01
    ctx.strokeStyle = '#0b0d18'
    ctx.lineWidth = Math.max(1, 0.0028 * s)
    ctx.lineCap = 'round'
    for (let b = 0; b < 5; b += 1) {
      const bx = far(0.3, baseX - dir * Math.abs(b - 2) * 0.035)
      const by = Y(baseY + (b - 2) * 0.012 + Math.abs(b - 2) * 0.012)
      const wing = Math.sin(t * 9 + b * 1.3) * 0.012 * s
      ctx.beginPath()
      ctx.moveTo(bx - 0.014 * s, by - wing)
      ctx.quadraticCurveTo(bx - 0.006 * s, by - 0.006 * s, bx, by)
      ctx.quadraticCurveTo(bx + 0.006 * s, by - 0.006 * s, bx + 0.014 * s, by - wing)
      ctx.stroke()
    }
    ctx.lineCap = 'butt'
  }
  // The far ranges, darker the nearer.
  NIGHT.ranges.forEach((range, n) => {
    ctx.fillStyle = n ? '#1b2237' : '#232a45'
    ctx.beginPath()
    ctx.moveTo(0, ch)
    range.forEach((y, i) => ctx.lineTo(far(n ? 0.5 : 0.3, (i / (range.length - 1)) * W * 1.4 - 0.2), Y(y)))
    ctx.lineTo(cw, ch)
    ctx.closePath()
    ctx.fill()
  })
}

/** The field's ground at night, as the tanks': dark soil, grass along its top with a moonlit edge, swaying blades, fireflies. */
function drawGround(ctx: CanvasRenderingContext2D, X: Map, Y: Map, s: number, ch: number, field: Field, t: number) {
  const soil = ctx.createLinearGradient(0, Y(GROUND - 0.25), 0, ch)
  soil.addColorStop(0, '#3a2b1f')
  soil.addColorStop(1, '#140d08')
  ctx.fillStyle = soil
  ctx.beginPath()
  ctx.moveTo(X(-0.1), Y(H + 0.1))
  for (let x = -0.1; x <= W + 0.1; x += 0.02) ctx.lineTo(X(x), Y(groundAt(x, field)))
  ctx.lineTo(X(W + 0.1), Y(H + 0.1))
  ctx.closePath()
  ctx.fill()
  const top = (width: number, colour: string, down: number) => {
    ctx.strokeStyle = colour
    ctx.lineWidth = Math.max(1, width * s)
    ctx.beginPath()
    for (let x = -0.1; x <= W + 0.1; x += 0.02) {
      const y = Y(groundAt(x, field) + down)
      if (x === -0.1) ctx.moveTo(X(x), y)
      else ctx.lineTo(X(x), y)
    }
    ctx.stroke()
  }
  top(0.008, '#3e7d34', 0.004)
  top(0.0015, 'rgba(210, 225, 190, 0.25)', 0)
  // Blades of grass swaying a little.
  ctx.strokeStyle = '#4f9440'
  ctx.lineWidth = Math.max(0.6, 0.0012 * s)
  ctx.beginPath()
  NIGHT.grass.forEach((g, i) => {
    const y = groundAt(g.x, field)
    const lean = Math.sin(t * 1.6 + i * 0.7) * 0.003
    ctx.moveTo(X(g.x), Y(y + 0.002))
    ctx.lineTo(X(g.x + lean), Y(y - g.h))
  })
  ctx.stroke()
  // Fireflies over the grass, drifting and glowing on and off.
  for (const fly of NIGHT.fireflies) {
    const x = fly.x + Math.sin(t * fly.speed * 0.4 + fly.phase) * 0.04
    const y = groundAt(x, field) - fly.lift - Math.sin(t * fly.speed + fly.phase) * 0.015
    const glow = Math.max(0, Math.sin(t * fly.speed * 1.7 + fly.phase))
    if (glow < 0.05) continue
    const light = ctx.createRadialGradient(X(x), Y(y), 0, X(x), Y(y), 0.012 * s)
    light.addColorStop(0, `rgba(230, 255, 140, ${0.9 * glow})`)
    light.addColorStop(1, 'rgba(230, 255, 140, 0)')
    ctx.fillStyle = light
    ctx.fillRect(X(x) - 0.012 * s, Y(y) - 0.012 * s, 0.024 * s, 0.024 * s)
  }
}

/**
 * A tower: stone, wider at its foot, battlements on top, a door, a band of its side's colour and, at its back corner,
 * its flag in the wind.
 */
function drawTower(ctx: CanvasRenderingContext2D, X: Map, Y: Map, s: number, team: Team, colours: Shade, t: number) {
  const cx = TOWER_X[team]
  const half = TOWER_W / 2
  const top = GROUND - TOWER_H
  const stone = ctx.createLinearGradient(X(cx - half), 0, X(cx + half), 0)
  stone.addColorStop(0, '#b3b6bb')
  stone.addColorStop(0.55, '#9a9ea5')
  stone.addColorStop(1, '#73777e')
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.beginPath()
  ctx.ellipse(X(cx), Y(GROUND), half * 1.3 * s, 0.012 * s, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = stone
  ctx.beginPath()
  ctx.moveTo(X(cx - half * 1.12), Y(GROUND))
  ctx.lineTo(X(cx - half), Y(top))
  ctx.lineTo(X(cx + half), Y(top))
  ctx.lineTo(X(cx + half * 1.12), Y(GROUND))
  ctx.closePath()
  ctx.fill()
  // The courses of stone.
  ctx.strokeStyle = 'rgba(50, 54, 60, 0.35)'
  ctx.lineWidth = Math.max(0.6, 0.0025 * s)
  ctx.beginPath()
  for (let y = top + 0.04; y < GROUND; y += 0.04) {
    ctx.moveTo(X(cx - half * 1.1), Y(y))
    ctx.lineTo(X(cx + half * 1.1), Y(y))
    const offset = Math.round((y - top) / 0.04) % 2 ? 0.25 : 0.75
    ctx.moveTo(X(cx - half + TOWER_W * offset), Y(y))
    ctx.lineTo(X(cx - half + TOWER_W * offset), Y(y - 0.04))
  }
  ctx.stroke()
  // The battlements.
  ctx.fillStyle = '#a7abb1'
  for (let k = 0; k < 4; k += 1) {
    const x = cx - half + (k * TOWER_W) / 3.5
    ctx.fillRect(X(x), Y(top - 0.03), (TOWER_W / 7) * s, 0.03 * s)
  }
  // The band of its side's colour, and the door.
  ctx.fillStyle = colours.mid
  ctx.fillRect(X(cx - half), Y(top + 0.03), TOWER_W * s, 0.02 * s)
  ctx.fillStyle = '#3a2410'
  ctx.beginPath()
  ctx.moveTo(X(cx - 0.025), Y(GROUND))
  ctx.lineTo(X(cx - 0.025), Y(GROUND - 0.05))
  ctx.arc(X(cx), Y(GROUND - 0.05), 0.025 * s, Math.PI, 0)
  ctx.lineTo(X(cx + 0.025), Y(GROUND))
  ctx.closePath()
  ctx.fill()
  // The flag, at the back corner (the slingshot stands at the front).
  const px = X(cx - DIR[team] * (half - 0.012))
  const py = Y(top - 0.03)
  const pole = 0.1 * s
  ctx.strokeStyle = '#4a3220'
  ctx.lineWidth = Math.max(1.5, 0.006 * s)
  ctx.beginPath()
  ctx.moveTo(px, py)
  ctx.lineTo(px, py - pole)
  ctx.stroke()
  const dir = -DIR[team]
  const wave = Math.sin(t * 3.8 + (team === 'blue' ? 0 : 2)) * 0.006 * s
  ctx.fillStyle = colours.mid
  ctx.beginPath()
  ctx.moveTo(px, py - pole)
  ctx.quadraticCurveTo(px + dir * 0.03 * s, py - pole - 0.006 * s + wave, px + dir * 0.06 * s, py - pole + 0.004 * s + wave)
  ctx.lineTo(px + dir * 0.058 * s, py - pole + 0.034 * s + wave)
  ctx.quadraticCurveTo(px + dir * 0.03 * s, py - pole + 0.026 * s + wave, px, py - pole + 0.034 * s)
  ctx.closePath()
  ctx.fill()
}

/**
 * A slingshot (product owner, 2026-11-29): a forked stick standing on its tower's top, its handle wrapped in the side's
 * colour, two rubber bands from the tips of its prongs to a leather pouch. The pouch is where it is pulled to
 * (`pouch`, from where it rests); the bands stretch to it, thinner the further they are drawn, the ball in the
 * pouch until it is let go. The band and prong on the far side are drawn behind the ball, the near ones in front.
 */
function drawSlingshot(ctx: CanvasRenderingContext2D, X: Map, Y: Map, s: number, side: Team, team: Shade, pouch: Spot, loaded: boolean, t: number) {
  const rest = launchPoint(side)
  const dir = DIR[side]
  const x = rest.x
  const spread = 0.03
  const tipY = rest.y - 0.008
  // It stands on the tower's top.
  const base = GROUND - TOWER_H
  const forkY = base - 0.042
  const far = { x: x + dir * spread, y: tipY }
  const near = { x: x - dir * spread, y: tipY }
  const at = { x: rest.x + pouch.x, y: rest.y + pouch.y }
  const stretch = Math.min(1, Math.hypot(pouch.x, pouch.y) / POUCH_DRAW)
  const band = Math.max(1, (0.011 - 0.0055 * stretch) * s)
  const wood = (from: Spot, to: Spot, width: number) => {
    ctx.strokeStyle = '#5a3412'
    ctx.lineWidth = width + Math.max(1, 0.004 * s)
    ctx.beginPath()
    ctx.moveTo(X(from.x), Y(from.y))
    ctx.lineTo(X(to.x), Y(to.y))
    ctx.stroke()
    ctx.strokeStyle = '#a8703a'
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(X(from.x), Y(from.y))
    ctx.lineTo(X(to.x), Y(to.y))
    ctx.stroke()
  }
  const rubber = (from: Spot) => {
    ctx.strokeStyle = '#4a1f0e'
    ctx.lineWidth = band
    ctx.beginPath()
    ctx.moveTo(X(from.x), Y(from.y))
    ctx.lineTo(X(at.x), Y(at.y))
    ctx.stroke()
  }
  ctx.lineCap = 'round'
  // Its shadow on the ground, the handle, and the far prong with its band, behind the ball.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.beginPath()
  ctx.ellipse(X(x), Y(base), 0.03 * s, 0.006 * s, 0, 0, Math.PI * 2)
  ctx.fill()
  wood({ x, y: base }, { x, y: forkY }, 0.016 * s)
  ctx.fillStyle = team.mid
  ctx.fillRect(X(x) - 0.011 * s, Y(forkY + 0.028), 0.022 * s, 0.014 * s)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)'
  ctx.fillRect(X(x) - 0.011 * s, Y(forkY + 0.028), 0.022 * s, 0.003 * s)
  wood({ x, y: forkY }, far, 0.012 * s)
  rubber(far)
  // The pouch, and the ball sitting in it.
  ctx.fillStyle = '#3a2410'
  ctx.beginPath()
  ctx.ellipse(X(at.x) - dir * 0.004 * s, Y(at.y), BOMB * 1.25 * s, BOMB * 1.05 * s, 0, 0, Math.PI * 2)
  ctx.fill()
  if (loaded) drawBomb(ctx, X(at.x), Y(at.y), s, t)
  // The near band and prong, in front.
  rubber(near)
  wood({ x, y: forkY }, near, 0.012 * s)
  ctx.lineCap = 'butt'
}

/** The bomb: a black iron ball with a shine, its fuse and the spark at its end. */
function drawBomb(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, t: number) {
  const r = BOMB * s
  const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r)
  body.addColorStop(0, '#6b6f7a')
  body.addColorStop(0.5, '#2a2d35')
  body.addColorStop(1, '#0d0e12')
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#c9a36a'
  ctx.lineWidth = Math.max(1, r * 0.18)
  ctx.beginPath()
  ctx.moveTo(x + r * 0.5, y - r * 0.75)
  ctx.quadraticCurveTo(x + r * 0.9, y - r * 1.4, x + r * 1.3, y - r * 1.25)
  ctx.stroke()
  const flicker = 0.7 + Math.sin(t * 40) * 0.3
  ctx.fillStyle = `rgba(255, 210, 80, ${flicker})`
  ctx.beginPath()
  ctx.arc(x + r * 1.35, y - r * 1.28, r * 0.42 * flicker, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff6c9'
  ctx.beginPath()
  ctx.arc(x + r * 1.35, y - r * 1.28, r * 0.18, 0, Math.PI * 2)
  ctx.fill()
}
