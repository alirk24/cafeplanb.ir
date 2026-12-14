import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { BARREL, FUEL, GRAVITY, H, HP, MOST_SPEED, MOST_WIND, TANK_H, TANK_W, W, driveTo, groundAt, gunAt, makeTerrain, tankY } from '../../../shared/tanks.js'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { SocialMessage, TanksGame as TanksState } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** How the field is shown: wider on a computer, a closer view that follows the action on a phone. */
const ASPECT_WIDE = 2
const ASPECT_PHONE = 1.3
/**
 * How much of the field's height is in view (of H): a phone shows a closer piece so the tanks are big enough to see,
 * a computer more of it. The camera pans across and up and down to follow the play.
 */
const VIEW_H_WIDE = 0.95
const VIEW_H_PHONE = 0.62
/** The ranges' foot (in the sky's measure) stands where the field's ground is at RANGE_FOOT, with the view at its lowest. */
const RANGE_FOOT = 0.82
const RANGE_FOOT_SKY = 0.8
const viewHeightFor = (width: number, height: number) => (width / height >= 1.8 ? VIEW_H_WIDE : VIEW_H_PHONE)
/** How fast a tank drives (units a second), how long its gun takes to turn, and the shell's path (points a second). */
const DRIVE_SPEED = 0.4
/** How fast my tank creeps while ◀ or ▶ is held (units a second): slow enough to stop where I want. */
const HOLD_SPEED = 0.2
const AIM_SECONDS = 0.45
const PATH_RATE = 30
/** How long the burst and the ground settling are shown before the turn is over (seconds). */
const AFTER_SECONDS = 1.4
/** How far back a gun jumps when it fires (units), and how long it takes to come forward again. */
const RECOIL = 0.016
const RECOIL_SECONDS = 0.35
const TEAM = { left: { body: '#3f6fb8', dark: '#22447e' }, right: { body: '#b8433d', dark: '#7c2420' } }

type Side = 'left' | 'right'
type Particle = { x: number; y: number; vx: number; vy: number; life: number; full: number; size: number; kind: 'fire' | 'smoke' | 'dirt' | 'spark' }
type Replay = {
  n: number
  shot: NonNullable<TanksState['lastShot']>
  /** When it started (seconds, the page's clock), and the moments of its parts. */
  at: number
  driveEnd: number
  aimEnd: number
  flightEnd: number
  end: number
  /** Mine, sent from this board: its drive, aim and gunshot were already shown. */
  own: boolean
  fired: boolean
  whistled: boolean
  struck: boolean
}

/** The same "random" numbers every time, so the sky looks the same each game. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** The night: stars (some twinkling), clouds, the far ranges, fireflies, and when birds and shooting stars pass. */
const NIGHT = (() => {
  const rand = seeded(29)
  const stars = Array.from({ length: 170 }, () => ({
    x: rand() * W,
    y: rand() * H * 0.62,
    r: 0.0012 + rand() * 0.0022,
    twinkle: rand() < 0.35,
    speed: 1.5 + rand() * 3,
    phase: rand() * Math.PI * 2,
  }))
  const clouds = Array.from({ length: 6 }, () => ({ x: rand() * W * 1.2, y: 0.08 + rand() * 0.3, w: 0.18 + rand() * 0.2, speed: 0.004 + rand() * 0.008 }))
  const ranges = [0.55, 0.78].map((depth, n) =>
    Array.from({ length: 61 }, (_, i) => H * (0.58 + n * 0.08) - (Math.sin(i * 0.37 + n * 2) * 0.05 + Math.sin(i * 0.11 + n) * 0.08 + rand() * 0.015) * depth),
  )
  const fireflies = Array.from({ length: 22 }, () => ({ x: rand() * W, lift: 0.02 + rand() * 0.09, phase: rand() * Math.PI * 2, speed: 0.5 + rand() }))
  return { stars, clouds, ranges, fireflies }
})()

type Props = ChatGameProps<TanksState> & {
  /** Whether the board is on screen: hidden, it stops drawing and its crickets fall quiet. */
  visible: boolean
}

/**
 * Tanks inside a chat (product owner, 2026-11-25): two tanks on night hills, taking turns. On my turn I may drive a
 * little (◀ ▶, a tank of fuel a turn), set my gun's angle and the shot's strength (pull back on the field as a
 * slingshot is pulled, and let go to fire; or the buttons, and fire); the wind (shown at the top) pushes the shell. The server plays the turn out
 * (shared/tanks.js) and both boards play it back: the drive (the tracks turning, the engine), the gun turning, the
 * shot (the gun jumping back, a flash), the shell's glowing path and its whistle, the burst digging its crater,
 * and a tank it reaches taking a hit, smoking, burning, and on its third, blowing up.
 */
export default function TanksGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange, visible }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState(false)
  // The last shot of this game played back on this board. A newer one in the game is held back (its hits, the win)
  // until it has been played: the result shows when the shell lands, not when the message arrives.
  const [seen, setSeen] = useState(() => ({ id: game?.id ?? '', shots: game?.shots ?? 0 }))
  if (game && seen.id !== game.id) setSeen({ id: game.id, shots: game.shots })
  const behind = !!game && seen.id === game.id && game.shots > seen.shots
  // The tanks a shot being played back will hit, still whole until the shell strikes.
  const [unstruck, setUnstruck] = useState<string[]>([])
  const animating = playing || behind
  const [drive, setDrive] = useState(0)
  // The gun's raise from the ground ahead (towards the other tank); turned into the server's angle by my side.
  const [elevation, setElevation] = useState(45)
  const [power, setPower] = useState(0.65)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId && !animating && !busy
  const wide = typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches
  const aspect = wide ? ASPECT_WIDE : ASPECT_PHONE
  const mySide: Side = game && userId === game.opponentId ? 'right' : 'left'
  const angle = mySide === 'left' ? elevation : 180 - elevation

  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef(game)
  const replay = useRef<Replay | null>(null)
  const particles = useRef<Particle[]>([])
  const blasts = useRef<{ x: number; y: number; at: number; r: number }[]>([])
  // The view's top left corner on the field.
  const camera = useRef<{ x: number; y: number } | null>(null)
  const lastFrame = useRef(0)
  const shake = useRef(0)
  // Each tank as drawn: where it is, how far its tracks have turned, where its gun points, when it last fired.
  const shown = useRef<Record<string, { x: number; y: number; tracks: number; angle: number; firedAt: number }>>({})
  const local = useRef({ drive: 0, angle, power })
  const holding = useRef<0 | 1 | -1>(0)
  const aiming = useRef(false)
  useEffect(() => {
    latest.current = game
    local.current = { drive, angle, power }
  })

  const sideOf = useCallback((id: string): Side => (latest.current && id === latest.current.opponentId ? 'right' : 'left'), [])
  /** The ground as it was first made, to tell dug ground (bare earth) from untouched (grass). */
  const original = useRef<{ seed: number; heights: number[] } | null>(null)

  /** Bits flying from a point: fire, smoke, earth or sparks. */
  const burst = (x: number, y: number, count: number, force: number, kind: Particle['kind'], size = 1) => {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2
      const speed = force * (0.3 + Math.random() * 0.7)
      const life = kind === 'smoke' ? 1.2 + Math.random() * 1.6 : kind === 'spark' ? 0.2 + Math.random() * 0.3 : 0.5 + Math.random() * 0.7
      particles.current.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: kind === 'smoke' || kind === 'fire' ? -Math.abs(Math.sin(a)) * speed : Math.sin(a) * speed - force * 0.6,
        life,
        full: life,
        size: size * (kind === 'smoke' ? 0.012 : kind === 'fire' ? 0.009 : kind === 'dirt' ? 0.003 + Math.random() * 0.004 : 0.0018),
        kind,
      })
    }
  }

  // —— A turn played back: the drive, the gun turning, the shot, the flight, the burst ——

  const startReplay = useCallback((g: TanksState, own: boolean) => {
    const shot = g.lastShot
    if (!shot) return
    const now = performance.now() / 1000
    const driveEnd = now + (own ? 0 : Math.abs(shot.x - shot.from) / DRIVE_SPEED)
    const aimEnd = driveEnd + (own ? 0 : AIM_SECONDS)
    const flightEnd = aimEnd + shot.path.length / PATH_RATE
    replay.current = { n: shot.n, shot, at: now, driveEnd, aimEnd, flightEnd, end: flightEnd + AFTER_SECONDS, own, fired: own, whistled: false, struck: false }
    setPlaying(true)
    setUnstruck(shot.hits)
  }, [])

  // A new turn in the game (the other's, or mine coming back from the server): played back.
  const sentShot = useRef<number | null>(null)
  useEffect(() => {
    const g = latest.current
    if (!behind || !g?.lastShot || replay.current) return
    startReplay(g, sentShot.current === g.lastShot.n)
    sentShot.current = null
  }, [behind, game?.shots, startReplay])

  const party = useOutcome(game?.id, animating ? null : outcomeFor(game, userId))

  // —— My turn: driving (held), the angle and strength, and firing ——

  async function fire() {
    const g = latest.current
    if (!g || !myTurn) return
    const { drive: d, angle: a, power: p } = local.current
    setBusy(true)
    setError('')
    onLocalChange()
    sentShot.current = (g.shots || 0) + 1
    // The gun fires at once on my screen: the jump back, the flash, the bang; the shell flies once the server answers.
    const me = shown.current[userId]
    if (me) {
      me.firedAt = performance.now() / 1000
      const a2 = (a * Math.PI) / 180
      const pivot = gunAt(g.terrain, me.x)
      burst(pivot.x + Math.cos(a2) * BARREL, pivot.y - Math.sin(a2) * BARREL, 10, 0.12, 'smoke', 0.6)
      burst(pivot.x + Math.cos(a2) * BARREL, pivot.y - Math.sin(a2) * BARREL, 12, 0.5, 'spark')
    }
    playSound('cannon')
    navigator.vibrate?.(30)
    shake.current = 0.01
    try {
      const { message } = await moveGame(peerId, 'tanks', g.id, { drive: d, angle: a, power: p })
      onGameMessage(message as SocialMessage)
      setDrive(0)
    } catch (e) {
      sentShot.current = null
      setError(e instanceof Error ? e.message : 'شلیک نشد')
    } finally {
      setBusy(false)
    }
  }

  async function newGame() {
    setBusy(true)
    setError('')
    onLocalChange()
    try {
      onGameMessage((await startGame(peerId, 'tanks')).message)
      setDrive(0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  // Driving while ◀ or ▶ is held: no further than a tank of fuel each way, the engine heard as it goes.
  useEffect(() => {
    if (!myTurn) return
    let last = performance.now()
    let heard = 0
    let id = 0
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (holding.current) {
        const g = latest.current
        const meId = userId
        if (g) {
          const start = g.tanks[meId].x
          const other = Object.entries(g.tanks).find(([k]) => k !== meId)?.[1].x ?? 0
          const wanted = Math.max(-FUEL, Math.min(FUEL, local.current.drive + holding.current * HOLD_SPEED * dt))
          const reachable = driveTo(start, wanted, other) - start
          if (Math.abs(reachable - local.current.drive) > 1e-6) {
            local.current.drive = reachable
            setDrive(reachable)
            if (now - heard > 230) {
              playSound('engine')
              heard = now
            }
          }
        }
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [myTurn, userId])

  /** The gun aimed by a finger (or the mouse) on the field: the way from my gun to it, and how far, its strength. */
  /**
   * Aiming as a slingshot is (product owner, 2026-11-29): press anywhere on the field and pull back; the gun turns
   * the other way from the pull (pull back and down to fire up and ahead), harder the further it is pulled; let go
   * and it fires. A pull too short to mean anything only lets go.
   */
  const pullFrom = useRef<{ x: number; y: number } | null>(null)
  const pulled = useRef(false)
  function aim(e: ReactPointerEvent<HTMLCanvasElement>, kind: 'down' | 'move' | 'up') {
    const box = e.currentTarget.getBoundingClientRect()
    const viewH = viewHeightFor(box.width, box.height)
    const unit = box.height / viewH
    const at = { x: (e.clientX - box.left) / unit, y: (e.clientY - box.top) / unit }
    if (kind === 'up') {
      const fireNow = aiming.current && pulled.current && myTurn
      aiming.current = false
      pullFrom.current = null
      pulled.current = false
      if (fireNow) fire()
      return
    }
    if (!myTurn) return
    if (kind === 'down') {
      aiming.current = true
      pullFrom.current = at
      pulled.current = false
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // A pointer the browser no longer knows: aiming still works while it is over the field.
      }
      return
    }
    const start = pullFrom.current
    if (!aiming.current || !start) return
    // The pull, from where the finger went down to where it is (y down); the shot goes the other way.
    const px = at.x - start.x
    const py = at.y - start.y
    const length = Math.hypot(px, py)
    if (length < 0.02) return
    pulled.current = true
    const a = Math.max(0, Math.min(180, (Math.atan2(Math.max(0, py), -px) * 180) / Math.PI))
    const p = Math.max(0.15, Math.min(1, length / (viewH * 0.45)))
    const elevationNow = Math.round(mySide === 'left' ? a : 180 - a)
    setElevation(elevationNow)
    setPower(Math.round(p * 100) / 100)
    // Kept at once too: letting go fires with this aim, before the board has drawn it again.
    local.current = { ...local.current, angle: mySide === 'left' ? elevationNow : 180 - elevationNow, power: Math.round(p * 100) / 100 }
  }

  // On a computer, the keys: ← → (held) drive, ↑ ↓ raise and lower the gun, + − the strength, space or Enter fires.
  const fireButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!visible || !myTurn) return
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.altKey || e.ctrlKey || e.metaKey) return
      const step = e.shiftKey ? 5 : 1
      if (e.key === 'ArrowLeft') holding.current = -1
      else if (e.key === 'ArrowRight') holding.current = 1
      else if (e.key === 'ArrowUp') setElevation((a) => Math.min(180, a + step))
      else if (e.key === 'ArrowDown') setElevation((a) => Math.max(0, a - step))
      else if (e.key === '+' || e.key === '=') setPower((p) => Math.min(1, Math.round((p + 0.01 * step) * 100) / 100))
      else if (e.key === '-' || e.key === '_') setPower((p) => Math.max(0.15, Math.round((p - 0.01 * step) * 100) / 100))
      else if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) fireButton.current?.click()
      else return
      e.preventDefault()
    }
    const up = (e: KeyboardEvent) => {
      if ((e.key === 'ArrowLeft' && holding.current === -1) || (e.key === 'ArrowRight' && holding.current === 1)) holding.current = 0
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      holding.current = 0
    }
  }, [visible, myTurn])

  // Crickets in the grass now and then while the board is open.
  useEffect(() => {
    if (!visible) return
    let timer = 0
    const chirp = () => {
      playSound('cricket', 0.9 + Math.random() * 0.25)
      timer = window.setTimeout(chirp, 2500 + Math.random() * 4500)
    }
    timer = window.setTimeout(chirp, 1500)
    return () => window.clearTimeout(timer)
  }, [visible])

  // —— Drawing ——

  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    const g = latest.current
    if (!el || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const cw = el.clientWidth
    const ch = el.clientHeight
    if (el.width !== Math.round(cw * ratio) || el.height !== Math.round(ch * ratio)) {
      el.width = Math.round(cw * ratio)
      el.height = Math.round(ch * ratio)
    }
    const t = performance.now() / 1000
    // The real time since the last picture (screens draw 60 or 120 times a second), at most a twentieth after a pause.
    const dt = Math.max(0.001, Math.min(0.05, t - (lastFrame.current || t - 1 / 60)))
    lastFrame.current = t
    const viewH = viewHeightFor(cw, ch)
    const unit = ch / viewH
    const viewW = Math.min(W, cw / unit)
    // The sky is drawn at the whole field's height to the picture, so it stays the same however close the view.
    const skyUnit = ch / H
    const skyW = cw / skyUnit
    const r = replay.current

    // The turn being played back: where it has got to.
    let shell: { x: number; y: number; trail: [number, number][] } | null = null
    if (r) {
      const shooter = shown.current[r.shot.by]
      if (shooter) {
        if (t < r.driveEnd) {
          const q = (t - r.at) / Math.max(0.001, r.driveEnd - r.at)
          const x = r.shot.from + (r.shot.x - r.shot.from) * q
          shooter.tracks += (x - shooter.x) / 0.0045
          if (Math.abs(x - shooter.x) > 1e-5 && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) playSound('engine')
          shooter.x = x
        } else {
          shooter.x = r.shot.x
          if (t < r.aimEnd) {
            const q = Math.min(1, (t - r.driveEnd) / Math.max(0.001, r.aimEnd - r.driveEnd))
            shooter.angle += (r.shot.angle - shooter.angle) * Math.min(1, q * 0.35 + 0.05)
          } else shooter.angle = r.shot.angle
        }
      }
      if (!r.fired && t >= r.aimEnd) {
        r.fired = true
        if (shooter) {
          shooter.firedAt = t
          const a = (r.shot.angle * Math.PI) / 180
          const pivot = gunAt(r.shot.before, r.shot.x)
          burst(pivot.x + Math.cos(a) * BARREL, pivot.y - Math.sin(a) * BARREL, 10, 0.12, 'smoke', 0.6)
          burst(pivot.x + Math.cos(a) * BARREL, pivot.y - Math.sin(a) * BARREL, 12, 0.5, 'spark')
        }
        playSound('cannon')
        shake.current = 0.01
      }
      if (t >= r.aimEnd && t < r.flightEnd) {
        const f = (t - r.aimEnd) * PATH_RATE
        const i = Math.min(r.shot.path.length - 2, Math.floor(f))
        const a = r.shot.path[i]
        const b = r.shot.path[i + 1] ?? a
        const q = f - i
        shell = { x: a[0] + (b[0] - a[0]) * q, y: a[1] + (b[1] - a[1]) * q, trail: r.shot.path.slice(0, i + 1) }
        if (!r.whistled) {
          r.whistled = true
          playSound('shell', r.shot.path.length / PATH_RATE)
        }
        if (Math.random() < 0.6) burst(shell.x, shell.y, 1, 0.01, 'smoke', 0.35)
      }
      if (!r.struck && t >= r.flightEnd) {
        r.struck = true
        setUnstruck([])
        const hit = r.shot.impact
        if (hit) {
          const tankHit = r.shot.hits.length > 0
          blasts.current.push({ x: hit.x, y: hit.y, at: t, r: 0.09 })
          burst(hit.x, hit.y, 40, 0.5, 'dirt')
          burst(hit.x, hit.y, 18, 0.14, 'fire')
          burst(hit.x, hit.y, 16, 0.06, 'smoke')
          burst(hit.x, hit.y, 20, 0.7, 'spark')
          shake.current = 0.025
          playSound('crater')
          if (tankHit) {
            playSound('metal')
            const gone = r.shot.hits.some((id) => (g?.tanks[id]?.hp ?? 1) <= 0)
            if (gone) {
              playSound('boom')
              shake.current = 0.04
              for (const id of r.shot.hits) {
                const tk = shown.current[id]
                if (tk && (g?.tanks[id]?.hp ?? 1) <= 0) {
                  burst(tk.x, tk.y - TANK_H, 40, 0.35, 'fire', 1.4)
                  burst(tk.x, tk.y - TANK_H, 30, 0.6, 'dirt')
                  blasts.current.push({ x: tk.x, y: tk.y - TANK_H, at: t, r: 0.14 })
                }
              }
            }
            navigator.vibrate?.(r.shot.hits.includes(userId) ? [60, 40, 120] : [30, 30, 60])
          } else navigator.vibrate?.(25)
        }
      }
      if (t >= r.end) {
        replay.current = null
        setPlaying(false)
        if (g) setSeen({ id: g.id, shots: r.n })
      }
    }

    // The ground and the tanks as they stand now: the ground before the burst until the shell strikes.
    const terrain = r && !r.struck ? r.shot.before : (g?.terrain ?? [])
    if (g && (!original.current || original.current.seed !== g.seed)) original.current = { seed: g.seed, heights: makeTerrain(g.seed) }
    const ids = g ? [g.challengerId, g.opponentId] : []
    for (const id of ids) {
      const real = g?.tanks[id]
      if (!real) continue
      const s = (shown.current[id] ??= { x: real.x, y: tankY(terrain, real.x), tracks: 0, angle: id === g?.opponentId ? 135 : 45, firedAt: -10 })
      if (!r || r.shot.by !== id) {
        // Mine on my turn follows my drive and aim; otherwise where the server says.
        const target = id === userId && myTurnRef(g, userId) ? real.x + local.current.drive : real.x
        s.tracks += (target - s.x) / 0.0045
        s.x = target
        if (id === userId && myTurnRef(g, userId)) s.angle = local.current.angle
      }
      // It settles onto the ground: falling into a crater dug under it.
      const rest = terrain.length ? tankY(terrain, s.x) : s.y
      s.y += (rest - s.y) * Math.min(1, dt * 10)
    }

    // The camera: on the turn's tank while aiming or driving, on the shell in flight, on the burst after.
    // Once the game is over, on the tank destroyed.
    const destroyed = g?.status === 'finished' && !r ? ids.find((id) => (g.tanks[id]?.hp ?? 1) <= 0) : undefined
    const active = destroyed ?? r?.shot.by ?? g?.turnUserId ?? userId
    const focusTank = shown.current[active]
    const enemy = ids.find((id) => id !== active)
    const towards = focusTank && enemy && shown.current[enemy] ? Math.sign(shown.current[enemy].x - focusTank.x) : 1
    let focus = focusTank ? focusTank.x + (destroyed ? 0 : towards * viewW * 0.28) : W / 2
    let focusY = focusTank ? focusTank.y : H * 0.75
    if (shell) focus = shell.x
    else if (r && r.struck && r.shot.impact) {
      focus = r.shot.impact.x
      focusY = r.shot.impact.y
    }
    // The ground about two thirds down the picture; a shell climbing high is followed up, and the view comes down after.
    const lowest = H - viewH
    let wantY = Math.min(lowest, focusY - viewH * 0.62)
    if (shell) wantY = Math.min(wantY, shell.y - viewH * 0.3)
    const wantX = Math.max(0, Math.min(W - viewW, focus - viewW / 2))
    const view = (camera.current ??= { x: wantX, y: wantY })
    const follow = Math.min(1, dt * (shell ? 6 : 2.5))
    view.x += (wantX - view.x) * follow
    view.y += (wantY - view.y) * follow
    const cam = view.x
    // How far the view has risen above its lowest, in the sky's measure: the sky drifts down a little as it rises.
    const lift = ((lowest - view.y) * unit) / skyUnit

    // Bits flying.
    particles.current = particles.current
      .map((p) => {
        const rising = p.kind === 'smoke' || p.kind === 'fire'
        const vy = rising ? p.vy * Math.exp(-dt * 1.2) - dt * 0.02 : p.vy + GRAVITY * 0.9 * dt
        return { ...p, x: p.x + p.vx * dt, y: p.y + vy * dt, vx: p.vx * Math.exp(-dt * (rising ? 1.5 : 0.6)), vy, life: p.life - dt, size: p.size + (rising ? dt * 0.01 : 0) }
      })
      .filter((p) => p.life > 0 && p.y < H + 0.1 && !(p.kind === 'dirt' && terrain.length && p.y > groundAt(terrain, p.x) + 0.01))
    blasts.current = blasts.current.filter((b) => t - b.at < 0.7)
    // A tank hit smokes; on its last hit it burns; a wreck burns on.
    for (const id of ids) {
      const hp = g?.tanks[id]?.hp ?? HP
      const s = shown.current[id]
      if (!s || hp >= HP || (r && !r.struck && r.shot.hits.includes(id) && hp === HP - 1)) continue
      if (Math.random() < (hp <= 0 ? 0.7 : hp === 1 ? 0.45 : 0.2)) burst(s.x - TANK_W * 0.1, s.y - TANK_H, 1, 0.03, 'smoke', hp <= 0 ? 1.2 : 0.8)
      if (hp <= 1 && Math.random() < (hp <= 0 ? 0.6 : 0.3)) burst(s.x + (Math.random() - 0.5) * TANK_W * 0.6, s.y - TANK_H * 0.7, 1, 0.04, 'fire', 0.6)
    }

    shake.current *= Math.exp(-dt * 8)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    const shakeX = (Math.random() - 0.5) * shake.current * unit
    const shakeY = (Math.random() - 0.5) * shake.current * unit
    ctx.translate(shakeX, shakeY)
    ctx.scale(skyUnit, skyUnit)

    // The sky: deep night above, a glow low down; stars (some twinkling), slower than the ground as the view moves.
    const sky = ctx.createLinearGradient(0, 0, 0, H)
    sky.addColorStop(0, '#050816')
    sky.addColorStop(0.55, '#141a3a')
    sky.addColorStop(1, '#2c2547')
    ctx.fillStyle = sky
    ctx.fillRect(-0.05, -0.05, skyW + 0.1, H + 0.1)
    ctx.translate(0, lift * 0.25)
    const camSky = (cam * unit) / skyUnit
    const far = (depth: number, x: number) => x - camSky * depth
    for (const star of NIGHT.stars) {
      const x = ((far(0.15, star.x) % W) + W) % W
      if (x > skyW + 0.01) continue
      const alpha = star.twinkle ? 0.35 + 0.65 * Math.abs(Math.sin(t * star.speed + star.phase)) : 0.85
      ctx.fillStyle = `rgba(255, 252, 235, ${alpha})`
      ctx.beginPath()
      ctx.arc(x, star.y, star.r * (star.twinkle ? 0.8 + 0.4 * alpha : 1), 0, Math.PI * 2)
      ctx.fill()
    }
    // A shooting star every so often, streaking down across the sky.
    const shooting = t % 9
    if (shooting < 0.7) {
      const n = Math.floor(t / 9)
      const sx = ((n * 0.37) % 1) * skyW
      const sy = 0.05 + ((n * 0.53) % 1) * 0.18
      const q = shooting / 0.7
      const hx = sx + q * 0.35
      const hy = sy + q * 0.12
      const trail = ctx.createLinearGradient(hx - 0.12, hy - 0.04, hx, hy)
      trail.addColorStop(0, 'rgba(255, 255, 255, 0)')
      trail.addColorStop(1, `rgba(255, 255, 255, ${0.9 * (1 - q)})`)
      ctx.strokeStyle = trail
      ctx.lineWidth = 0.003
      ctx.beginPath()
      ctx.moveTo(hx - 0.12, hy - 0.04)
      ctx.lineTo(hx, hy)
      ctx.stroke()
    }
    // The moon: a halo, the disc, its seas.
    const mx = skyW * 0.8 - (camSky * 0.1) % 0.4
    const my = 0.2
    const halo = ctx.createRadialGradient(mx, my, 0.02, mx, my, 0.22)
    halo.addColorStop(0, 'rgba(240, 235, 200, 0.35)')
    halo.addColorStop(1, 'rgba(240, 235, 200, 0)')
    ctx.fillStyle = halo
    ctx.fillRect(mx - 0.25, my - 0.25, 0.5, 0.5)
    const disc = ctx.createRadialGradient(mx - 0.015, my - 0.015, 0.005, mx, my, 0.055)
    disc.addColorStop(0, '#fffbe6')
    disc.addColorStop(1, '#d9d0aa')
    ctx.fillStyle = disc
    ctx.beginPath()
    ctx.arc(mx, my, 0.055, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(150, 140, 110, 0.35)'
    for (const [cx, cy, cr] of [
      [-0.018, -0.01, 0.012],
      [0.015, 0.012, 0.009],
      [0.006, -0.025, 0.006],
      [-0.01, 0.025, 0.007],
    ]) {
      ctx.beginPath()
      ctx.arc(mx + cx, my + cy, cr, 0, Math.PI * 2)
      ctx.fill()
    }
    // Clouds drifting past the moon, lit at their edges.
    for (const c of NIGHT.clouds) {
      const x = ((((c.x + t * c.speed - camSky * 0.2) % (W * 1.3)) + W * 1.3) % (W * 1.3)) - 0.2
      ctx.fillStyle = 'rgba(70, 72, 110, 0.45)'
      ctx.beginPath()
      ctx.ellipse(x, c.y, c.w, c.w * 0.16, 0, 0, Math.PI * 2)
      ctx.ellipse(x + c.w * 0.3, c.y - c.w * 0.08, c.w * 0.5, c.w * 0.14, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(220, 215, 190, 0.12)'
      ctx.lineWidth = 0.003
      ctx.stroke()
    }
    // Birds crossing the moonlit sky now and then, in a loose V, their wings beating.
    const flight = t % 16
    if (flight < 11) {
      const n = Math.floor(t / 16)
      const dir = n % 2 ? -1 : 1
      const q = flight / 11
      const baseX = dir > 0 ? -0.2 + q * (skyW + 0.4) : skyW + 0.2 - q * (skyW + 0.4)
      const baseY = 0.14 + ((n * 0.41) % 1) * 0.16 + Math.sin(t * 0.8) * 0.01
      ctx.strokeStyle = '#0b0d18'
      ctx.lineWidth = 0.0028
      ctx.lineCap = 'round'
      for (let b = 0; b < 5; b += 1) {
        const bx = baseX - dir * Math.abs(b - 2) * 0.035
        const by = baseY + (b - 2) * 0.012 + Math.abs(b - 2) * 0.012
        const wing = Math.sin(t * 9 + b * 1.3) * 0.012
        ctx.beginPath()
        ctx.moveTo(bx - 0.014, by - wing)
        ctx.quadraticCurveTo(bx - 0.006, by - 0.006, bx, by)
        ctx.quadraticCurveTo(bx + 0.006, by - 0.006, bx + 0.014, by - wing)
        ctx.stroke()
      }
    }
    // The far ranges: small with distance (the sky's scale), standing behind the field's ground line, sliding
    // slower than the field across and up and down.
    ctx.translate(0, -lift * 0.25)
    const groundLine = ((RANGE_FOOT - lowest) * unit) / skyUnit
    NIGHT.ranges.forEach((range, n) => {
      const depth = n ? 0.6 : 0.35
      ctx.save()
      ctx.translate(0, groundLine - RANGE_FOOT_SKY + lift * (0.4 + n * 0.25))
      ctx.fillStyle = n ? '#1b2237' : '#232a45'
      ctx.beginPath()
      ctx.moveTo(-0.1, H * 2)
      range.forEach((y, i) => ctx.lineTo((i / (range.length - 1)) * (W * 2.2) - camSky * depth * 0.5 - 0.1, y))
      ctx.lineTo(W * 2.2, H * 2)
      ctx.fill()
      ctx.restore()
    })

    // The field: everything from here moves with the view.
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.translate(shakeX, shakeY)
    ctx.scale(unit, unit)
    ctx.translate(-cam, -view.y)
    if (terrain.length) {
      const step = W / terrain.length
      const first = Math.max(0, Math.floor(cam / step) - 1)
      const last = Math.min(terrain.length - 1, Math.ceil((cam + viewW) / step) + 1)
      const soil = ctx.createLinearGradient(0, 0.4, 0, H)
      soil.addColorStop(0, '#3a2b1f')
      soil.addColorStop(1, '#140d08')
      ctx.fillStyle = soil
      ctx.beginPath()
      ctx.moveTo(first * step, H)
      for (let i = first; i <= last; i += 1) ctx.lineTo(i * step, terrain[i])
      ctx.lineTo(last * step, H)
      ctx.fill()
      // Grass on the top where the ground is untouched, bare earth where shells have dug it, a moonlit edge.
      const orig = original.current?.heights
      ctx.lineCap = 'round'
      for (let i = first; i < last; i += 1) {
        const dug = orig && (terrain[i] - orig[i] > 0.003 || terrain[i + 1] - orig[i + 1] > 0.003)
        ctx.strokeStyle = dug ? '#6b4a2c' : '#3e7d34'
        ctx.lineWidth = dug ? 0.004 : 0.008
        ctx.beginPath()
        ctx.moveTo(i * step, terrain[i] + (dug ? 0.002 : 0.004))
        ctx.lineTo((i + 1) * step, terrain[i + 1] + (dug ? 0.002 : 0.004))
        ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(210, 225, 190, 0.25)'
      ctx.lineWidth = 0.0015
      ctx.beginPath()
      for (let i = first; i <= last; i += 1) (i === first ? ctx.moveTo : ctx.lineTo).call(ctx, i * step, terrain[i])
      ctx.stroke()
      // Blades of grass swaying a little along the untouched top.
      ctx.strokeStyle = '#4f9440'
      ctx.lineWidth = 0.0012
      ctx.beginPath()
      for (let i = first; i < last; i += 2) {
        if (orig && terrain[i] - orig[i] > 0.003) continue
        const x = i * step
        const lean = Math.sin(t * 1.6 + i * 0.7) * 0.003
        ctx.moveTo(x, terrain[i] + 0.002)
        ctx.lineTo(x + lean, terrain[i] - 0.007 - ((i * 7) % 5) * 0.001)
      }
      ctx.stroke()
      // Fireflies over the grass, drifting and glowing on and off.
      for (const fly of NIGHT.fireflies) {
        const x = fly.x + Math.sin(t * fly.speed * 0.4 + fly.phase) * 0.04
        if (x < cam - 0.05 || x > cam + viewW + 0.05) continue
        const y = groundAt(terrain, x) - fly.lift - Math.sin(t * fly.speed + fly.phase) * 0.015
        const glow = Math.max(0, Math.sin(t * fly.speed * 1.7 + fly.phase))
        if (glow < 0.05) continue
        const light = ctx.createRadialGradient(x, y, 0, x, y, 0.012)
        light.addColorStop(0, `rgba(230, 255, 140, ${0.9 * glow})`)
        light.addColorStop(1, 'rgba(230, 255, 140, 0)')
        ctx.fillStyle = light
        ctx.fillRect(x - 0.012, y - 0.012, 0.024, 0.024)
      }
    }

    // The tanks.
    for (const id of ids) {
      const s = shown.current[id]
      const real = g?.tanks[id]
      if (!s || !real || !terrain.length) continue
      // The hits shown: before the shell strikes, still the ones it had.
      const hp = r && !r.struck && r.shot.hits.includes(id) ? real.hp + 1 : real.hp
      drawTank(ctx, terrain, s, sideOf(id), hp, t)
    }

    // My aim: the first part of the shell's way, as dots, with this turn's wind.
    if (g && myTurnRef(g, userId) && !r && !busy) {
      const me = shown.current[userId]
      if (me) {
        const a = (local.current.angle * Math.PI) / 180
        const pivot = gunAt(g.terrain, me.x)
        let x = pivot.x + Math.cos(a) * BARREL
        let y = pivot.y - Math.sin(a) * BARREL
        let vx = Math.cos(a) * local.current.power * MOST_SPEED
        let vy = -Math.sin(a) * local.current.power * MOST_SPEED
        ctx.fillStyle = 'rgba(255, 236, 160, 0.85)'
        for (let n = 0; n < 16; n += 1) {
          for (let k = 0; k < 6; k += 1) {
            vx += g.wind * (1 / 120)
            vy += GRAVITY * (1 / 120)
            x += vx / 120
            y += vy / 120
          }
          ctx.globalAlpha = 1 - n / 16
          ctx.beginPath()
          ctx.arc(x, y, 0.004, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }
    }

    // The way the last shell went, faint and dotted, to aim the next one by (until the next shot flies).
    const way = shell ? shell.trail : g?.status === 'active' && !r ? g.lastShot?.path : null
    if (way && way.length > 1) {
      ctx.save()
      ctx.setLineDash([0.006, 0.01])
      ctx.strokeStyle = shell ? 'rgba(255, 220, 160, 0.35)' : 'rgba(255, 255, 255, 0.16)'
      ctx.lineWidth = 0.0018
      ctx.beginPath()
      way.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      if (shell) ctx.lineTo(shell.x, shell.y)
      ctx.stroke()
      ctx.restore()
    }

    // The shell: its glowing tail, and the shell itself.
    if (shell) {
      const tail = shell.trail.slice(-10)
      ctx.lineCap = 'round'
      for (const [width, colour] of [
        [0.012, 'rgba(255, 140, 40, 0.18)'],
        [0.005, 'rgba(255, 190, 80, 0.55)'],
        [0.0018, 'rgba(255, 245, 210, 0.95)'],
      ] as const) {
        ctx.strokeStyle = colour
        ctx.lineWidth = width
        ctx.beginPath()
        tail.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
        ctx.lineTo(shell.x, shell.y)
        ctx.stroke()
      }
      ctx.fillStyle = '#1a1a1a'
      ctx.beginPath()
      ctx.arc(shell.x, shell.y, 0.0055, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = 'rgba(255, 220, 140, 0.9)'
      ctx.beginPath()
      ctx.arc(shell.x, shell.y, 0.0025, 0, Math.PI * 2)
      ctx.fill()
    }

    // Fire, smoke, earth and sparks; then the bursts' flash and shock ring.
    for (const p of particles.current) {
      const q = p.life / p.full
      if (p.kind === 'smoke') ctx.fillStyle = `rgba(40, 38, 42, ${0.5 * q})`
      else if (p.kind === 'fire') ctx.fillStyle = q > 0.6 ? `rgba(255, 220, 120, ${q})` : `rgba(255, 110, 40, ${q})`
      else if (p.kind === 'dirt') ctx.fillStyle = '#3b2a1c'
      else ctx.fillStyle = `rgba(255, 230, 140, ${q})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
      ctx.fill()
    }
    for (const b of blasts.current) {
      const q = (t - b.at) / 0.7
      const flash = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r * (0.5 + q))
      flash.addColorStop(0, `rgba(255, 250, 220, ${0.95 * (1 - q)})`)
      flash.addColorStop(0.4, `rgba(255, 160, 60, ${0.7 * (1 - q)})`)
      flash.addColorStop(1, 'rgba(255, 80, 20, 0)')
      ctx.fillStyle = flash
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r * (0.5 + q), 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = `rgba(255, 240, 210, ${0.5 * (1 - q)})`
      ctx.lineWidth = 0.004
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r * (0.3 + q * 1.8), 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()

    // The wind, at the top: an arrow the way it blows, longer the stronger.
    if (g) {
      const wind = r ? r.shot.wind : g.wind
      const strength = Math.abs(wind) / MOST_WIND
      const cx = cw / 2
      const cy = 18
      ctx.fillStyle = 'rgba(8, 10, 24, 0.55)'
      ctx.beginPath()
      ctx.roundRect(cx - 62, cy - 12, 124, 24, 12)
      ctx.fill()
      ctx.fillStyle = '#e8ecff'
      ctx.font = '700 11px Pelak, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.direction = 'rtl'
      ctx.fillText('باد', cx + 44, cy + 1)
      const len = 8 + strength * 52
      const dir = Math.sign(wind) || 1
      ctx.strokeStyle = strength < 0.05 ? 'rgba(232, 236, 255, 0.4)' : '#9fd3ff'
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(cx - 8 - (dir * len) / 2, cy)
      ctx.lineTo(cx - 8 + (dir * len) / 2, cy)
      ctx.lineTo(cx - 8 + (dir * len) / 2 - dir * 6, cy - 5)
      ctx.moveTo(cx - 8 + (dir * len) / 2, cy)
      ctx.lineTo(cx - 8 + (dir * len) / 2 - dir * 6, cy + 5)
      ctx.stroke()
    }
  }, [userId, sideOf, busy])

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

  // A tank's hits left as shown: one more while a shot that hits it is still to land.
  const pending = playing ? unstruck : behind ? (game?.lastShot?.hits ?? []) : []
  const hpOf = (id: string) => Math.min(HP, (game?.tanks[id]?.hp ?? HP) + (pending.includes(id) ? 1 : 0))
  const fuelLeft = Math.max(0, 1 - Math.abs(drive) / FUEL)
  let status = ''
  if (game?.status === 'finished' && !animating) status = game.winner === 'draw' ? 'هر دو تانک از بین رفتند' : game.winner === userId ? 'بردی! 🏆' : 'باختی'
  else if (running && !animating && !myTurn && game.turnUserId !== userId) status = `نوبت ${them}`

  const hold = (dir: 1 | -1) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      holding.current = dir
    },
    onPointerUp: () => (holding.current = 0),
    onPointerLeave: () => (holding.current = 0),
    onPointerCancel: () => (holding.current = 0),
  })

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running && !animating)
  return (
    <div className="tanks">
      {party && <Confetti />}
      <dl className="doz-score tanks-score" aria-label="جان تانک‌ها">
        <div className={game?.turnUserId === userId ? 'leading' : ''}>
          <dt>
            <span className="battle-dot" style={{ background: game && userId === game.opponentId ? TEAM.right.body : TEAM.left.body }} aria-hidden /> تو
          </dt>
          <dd className="tanks-hp" aria-label={`${fa(hpOf(userId))} از ${fa(HP)}`}>
            {Array.from({ length: HP }, (_, i) => (
              <i key={i} className={i < hpOf(userId) ? 'on' : ''} />
            ))}
          </dd>
        </div>
        <div className={game?.turnUserId === peerId ? 'leading' : ''}>
          <dt>
            <span className="battle-dot" style={{ background: game && peerId === game.opponentId ? TEAM.right.body : TEAM.left.body }} aria-hidden />{' '}
            <bdi>{them}</bdi>
          </dt>
          <dd className="tanks-hp" aria-label={`${fa(hpOf(peerId))} از ${fa(HP)}`}>
            {Array.from({ length: HP }, (_, i) => (
              <i key={i} className={i < hpOf(peerId) ? 'on' : ''} />
            ))}
          </dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className="tanks-stage" style={{ aspectRatio: String(aspect) }}>
        <canvas
          ref={canvas}
          className="tanks-canvas"
          role="img"
          aria-label="میدان تانک‌ها در شب؛ مثل تیرکمون از هر جای میدان به عقب بکش و رها کن تا به جلو شلیک شود"
          onPointerDown={(e) => aim(e, 'down')}
          onPointerMove={(e) => aim(e, 'move')}
          onPointerUp={(e) => aim(e, 'up')}
          onPointerCancel={(e) => aim(e, 'up')}
        />
        {/* Over the field's foot, so the controls under it never move as the turn passes. */}
        {status && (
          <p className="tanks-status" role="status">
            {status}
          </p>
        )}
      </div>

      {(running || animating) && (
        <div className={`tanks-controls${myTurn ? '' : ' off'}`}>
          <div className="tanks-row tanks-drive" dir="ltr">
            <button type="button" className="tanks-btn" aria-label="حرکت به چپ" disabled={!myTurn} {...hold(-1)}>
              ◀
            </button>
            <div className="tanks-fuel" aria-label={`سوخت ${fa(Math.round(fuelLeft * 100))}٪`}>
              <span style={{ width: `${fuelLeft * 100}%` }} />
              <b>⛽</b>
            </div>
            <button type="button" className="tanks-btn" aria-label="حرکت به راست" disabled={!myTurn} {...hold(1)}>
              ▶
            </button>
          </div>
          <div className="tanks-row tanks-tune" dir="ltr">
            <button type="button" className="tanks-btn small" disabled={!myTurn} onClick={() => setElevation((a) => Math.min(180, a + 1))} aria-label="لوله بالاتر">
              ▲
            </button>
            <span dir="rtl">زاویه {fa(Math.round(elevation <= 90 ? elevation : 180 - elevation))}°</span>
            <button type="button" className="tanks-btn small" disabled={!myTurn} onClick={() => setElevation((a) => Math.max(0, a - 1))} aria-label="لوله پایین‌تر">
              ▼
            </button>
            <button type="button" className="tanks-btn small" disabled={!myTurn} onClick={() => setPower((p) => Math.max(0.15, Math.round((p - 0.01) * 100) / 100))} aria-label="قدرت کمتر">
              −
            </button>
            <span dir="rtl">قدرت {fa(Math.round(power * 100))}٪</span>
            <button type="button" className="tanks-btn small" disabled={!myTurn} onClick={() => setPower((p) => Math.min(1, Math.round((p + 0.01) * 100) / 100))} aria-label="قدرت بیشتر">
              +
            </button>
          </div>
          <button ref={fireButton} type="button" className="btn btn-primary tanks-fire" disabled={!myTurn} onClick={fire}>
            💥 شلیک
          </button>
        </div>
      )}
      {!running && !animating && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={newGame}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}

/** Whether it is `userId`'s turn in `g` (read inside the drawing, from the game as it is now). */
const myTurnRef = (g: TanksState | null, userId: string) => g?.status === 'active' && g.turnUserId === userId

/** Most a tank leans (radians): any steeper and it would look to be rolling over. */
const MOST_TILT = 0.45

/**
 * How a tank at `x` leans: along the line through the highest ground under each half of its tracks, which is what
 * it rests on. Over a crater's edge it sits on the rim rather than tipping into the hole.
 */
function restingTilt(terrain: number[], x: number) {
  const top = (from: number, to: number) => {
    let best = { x: from, y: Infinity }
    for (let k = 0; k <= 4; k += 1) {
      const at = from + ((to - from) * k) / 4
      const y = groundAt(terrain, at)
      if (y < best.y) best = { x: at, y }
    }
    return best
  }
  const left = top(x - TANK_W / 2, x - TANK_W * 0.05)
  const right = top(x + TANK_W * 0.05, x + TANK_W / 2)
  const tilt = Math.atan2(right.y - left.y, Math.max(TANK_W * 0.3, right.x - left.x))
  return Math.max(-MOST_TILT, Math.min(MOST_TILT, tilt))
}

/**
 * One tank on the ground, tilted with the slope under it: tracks whose links run round as it moves, wheels turning,
 * the hull in its side's colour, the turret, the gun at its angle (jumping back when fired), an aerial with a
 * pennant; darker as it is hit, and a burnt-out wreck once destroyed.
 */
function drawTank(
  ctx: CanvasRenderingContext2D,
  terrain: number[],
  s: { x: number; y: number; tracks: number; angle: number; firedAt: number },
  side: Side,
  hp: number,
  t: number,
) {
  const colour = TEAM[side]
  const wreck = hp <= 0
  // A shot throws the gun back into the turret and the whole tank back a little on its tracks, then it rolls forward.
  const sinceShot = t - s.firedAt
  const kick = sinceShot >= 0 && sinceShot < RECOIL_SECONDS ? RECOIL * (1 - sinceShot / RECOIL_SECONDS) ** 2 : 0
  const a = ((wreck ? (side === 'left' ? -12 : 192) : s.angle) * Math.PI) / 180
  const x0 = s.x - Math.cos(a) * kick * 0.55
  const tilt = restingTilt(terrain, x0)
  const hw = TANK_W / 2
  ctx.save()
  ctx.translate(x0, s.y)
  ctx.rotate(tilt)
  // The shadow on the ground.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
  ctx.beginPath()
  ctx.ellipse(0, 0.002, hw * 1.05, 0.005, 0, 0, Math.PI * 2)
  ctx.fill()
  // The tracks: a dark loop, its links moving with the wheels.
  ctx.fillStyle = '#18181b'
  ctx.beginPath()
  ctx.roundRect(-hw, -0.014, TANK_W, 0.014, 0.007)
  ctx.fill()
  ctx.strokeStyle = '#3a3a40'
  ctx.lineWidth = 0.0016
  const link = 0.0055
  const shift = ((((s.tracks * 0.0045 + x0 - s.x) % link) + link) % link)
  ctx.beginPath()
  for (let x = -hw + 0.004 + shift; x < hw - 0.004; x += link) {
    ctx.moveTo(x, -0.0138)
    ctx.lineTo(x + 0.0022, -0.0138)
    ctx.moveTo(-x, -0.0004)
    ctx.lineTo(-x - 0.0022, -0.0004)
  }
  ctx.stroke()
  // The wheels, turning.
  for (let k = 0; k < 5; k += 1) {
    const wx = -hw + 0.0075 + k * ((TANK_W - 0.015) / 4)
    ctx.fillStyle = '#4b4b52'
    ctx.beginPath()
    ctx.arc(wx, -0.007, 0.0048, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#26262b'
    ctx.lineWidth = 0.0011
    ctx.beginPath()
    for (let spoke = 0; spoke < 3; spoke += 1) {
      const turn = s.tracks + (x0 - s.x) / 0.0045 + (spoke * Math.PI) / 3
      ctx.moveTo(wx - Math.cos(turn) * 0.004, -0.007 - Math.sin(turn) * 0.004)
      ctx.lineTo(wx + Math.cos(turn) * 0.004, -0.007 + Math.sin(turn) * 0.004)
    }
    ctx.stroke()
  }
  // The hull, sloping at the front, in its side's colour (blackened as it is hit).
  const hull = ctx.createLinearGradient(0, -0.026, 0, -0.013)
  hull.addColorStop(0, wreck ? '#2a2522' : hp === 1 ? colour.dark : colour.body)
  hull.addColorStop(1, wreck ? '#141210' : colour.dark)
  ctx.fillStyle = hull
  ctx.beginPath()
  const front = side === 'left' ? 1 : -1
  ctx.moveTo(-hw * 0.96 * front, -0.013)
  ctx.lineTo(hw * 0.96 * front, -0.013)
  ctx.lineTo(hw * 0.78 * front, -0.024)
  ctx.lineTo(-hw * 0.85 * front, -0.024)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
  ctx.fillRect(-hw * 0.8, -0.0236, TANK_W * 0.75, 0.0018)
  ctx.restore()

  // The turret and gun stand level whatever the slope: the gun's pivot is where the server fires from.
  const pivot = { x: x0, y: s.y - TANK_H * 0.8 }
  ctx.lineCap = 'round'
  ctx.strokeStyle = wreck ? '#1c1a18' : '#2b2f35'
  ctx.lineWidth = 0.0055
  ctx.beginPath()
  ctx.moveTo(pivot.x + Math.cos(a) * (0.006 - kick), pivot.y - Math.sin(a) * (0.006 - kick))
  ctx.lineTo(pivot.x + Math.cos(a) * (BARREL - kick), pivot.y - Math.sin(a) * (BARREL - kick))
  ctx.stroke()
  ctx.lineWidth = 0.0075
  ctx.beginPath()
  ctx.moveTo(pivot.x + Math.cos(a) * (BARREL - kick - 0.006), pivot.y - Math.sin(a) * (BARREL - kick - 0.006))
  ctx.lineTo(pivot.x + Math.cos(a) * (BARREL - kick), pivot.y - Math.sin(a) * (BARREL - kick))
  ctx.stroke()
  // The muzzle's flash, just after a shot.
  if (sinceShot >= 0 && sinceShot < 0.08) {
    const mx = pivot.x + Math.cos(a) * BARREL
    const my = pivot.y - Math.sin(a) * BARREL
    const flash = ctx.createRadialGradient(mx, my, 0, mx, my, 0.03)
    flash.addColorStop(0, 'rgba(255, 250, 210, 0.95)')
    flash.addColorStop(0.5, 'rgba(255, 170, 60, 0.6)')
    flash.addColorStop(1, 'rgba(255, 90, 20, 0)')
    ctx.fillStyle = flash
    ctx.beginPath()
    ctx.arc(mx, my, 0.03, 0, Math.PI * 2)
    ctx.fill()
  }
  const dome = ctx.createRadialGradient(pivot.x - 0.004, pivot.y - 0.004, 0.001, pivot.x, pivot.y, 0.013)
  dome.addColorStop(0, wreck ? '#3a3430' : colour.body)
  dome.addColorStop(1, wreck ? '#151210' : colour.dark)
  ctx.fillStyle = dome
  ctx.beginPath()
  ctx.arc(pivot.x, pivot.y + 0.002, 0.012, Math.PI, 0)
  ctx.closePath()
  ctx.fill()
  // An aerial with a pennant in the wind.
  if (!wreck) {
    const ax = pivot.x - (side === 'left' ? 0.008 : -0.008)
    ctx.strokeStyle = '#1a1a1a'
    ctx.lineWidth = 0.0008
    ctx.beginPath()
    ctx.moveTo(ax, pivot.y - 0.006)
    ctx.lineTo(ax, pivot.y - 0.034)
    ctx.stroke()
    ctx.fillStyle = colour.body
    ctx.beginPath()
    ctx.moveTo(ax, pivot.y - 0.034)
    ctx.lineTo(ax + 0.012, pivot.y - 0.031 + Math.sin(t * 7) * 0.0015)
    ctx.lineTo(ax, pivot.y - 0.027)
    ctx.fill()
  }
  // Its hits left, as three small bars above it.
  for (let k = 0; k < HP; k += 1) {
    ctx.fillStyle = k < hp ? (hp === 1 ? '#ff5a4a' : '#7ee36b') : 'rgba(255, 255, 255, 0.18)'
    ctx.fillRect(x0 - 0.017 + k * 0.012, s.y - TANK_H - 0.032, 0.01, 0.004)
  }
}
