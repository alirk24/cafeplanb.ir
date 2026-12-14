import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { DIR, HORIZON_Y, RELOAD_SECONDS, TOWER_X, VIEW_H, bodyInView, distanceFrom, laneOf, project } from '../../../shared/battle.js'
import { startGame } from '../api'
import { drawPerson, lookFor, type Look } from '../figureArt'
import { sendBattle, useBattleFrames } from '../realtime'
import { LENS, ZOOM, sway } from '../sniper'
import { drawReticle } from '../sniperArt'
import { playSound } from '../sound'
import type { BattleFrame, BattleGame as BattleState } from '../types'
import Confetti from './Confetti'
import { fa, useGameRequest, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** How often the phone says it is still in the match (milliseconds); the server waits three seconds before pausing. */
const HEARTBEAT_MS = 500
/** A finger's slide moves the scope a little less than the finger, for a steady aim. */
const FINGER = 0.55
/** Soldiers are carried forward by their pace between the server's frames, but never further than this (seconds). */
const MOST_AHEAD = 0.3
const BOLT_AFTER_MS = 300
const PULSE_SECONDS = 0.5
const WIN_PARTY_MS = 3000
/** How far the scope dips while the bolt is worked (picture units). */
const BOLT_DIP = 0.05
/** How far along the field a soldier goes in one step cycle: his legs keep pace with his feet. */
const STRIDE = 0.035
const TEAM_COLOUR = { blue: '#3557a8', red: '#c8323a' }
const TEAM_DARK = { blue: '#22386f', red: '#7e1c22' }
/** The road's half-width and the soldiers' (as `project` takes them: 1 is the road's edge). */
const ROAD_EDGE = 1.15

type Team = 'blue' | 'red'
type Particle = { x: number; y: number; vx: number; vy: number; life: number; size: number; kind: 'blood' | 'dust' | 'mist' }
type Word = { text: string; at: number }

/** The same "random" numbers every time, so the field looks the same each game. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** Trees along both sides of the road at every distance, and clouds: placed once. */
const SCENERY = (() => {
  const rand = seeded(11)
  const trees = Array.from({ length: 30 }, () => ({
    d: 0.08 + rand() * 1.7,
    lane: (rand() < 0.5 ? -1 : 1) * (1.6 + rand() * 2.4),
    size: 0.6 + rand() * 0.6,
    shade: rand(),
  })).sort((a, b) => b.d - a.d)
  const clouds = Array.from({ length: 7 }, () => ({ x: rand(), y: 0.15 + rand() * 0.45, size: 0.05 + rand() * 0.06 }))
  return { trees, clouds }
})()

/** A soldier's look: his own face and build (from his id), his side's colours on his shirt and helmet. */
const soldierLook = (id: number, team: Team): Look => ({ ...lookFor(id * 7 + 3), height: 1, head: 1, shirt: TEAM_COLOUR[team], pants: '#3a3f4a', hair: 'helmet' })

type Props = ChatGameProps<BattleState> & {
  /** Whether the board is on screen: put away, it stops playing (the server pauses the battle). */
  visible: boolean
}

/**
 * The tower battle inside a chat (product owner, 2026-11-25): each player a sniper on their tower, the blue tower
 * the starter's and the red the other's; soldiers march from each at the other, fighting where they meet; each
 * player snipes the other side's soldiers, and a soldier reaching a tower wins the battle for his side. Played
 * live: the server runs it (server/battleLive.js) and this board draws it in depth, from the top of the player's own
 * tower (shared/battle.js): the other tower straight ahead on the horizon, their soldiers coming down the road at the
 * player, the player's own marching away. A finger slides the scope; the round button fires.
 */
export default function BattleGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange, visible }: Props) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const them = peerName || 'حریف'
  const gameId = game?.status === 'active' ? game.id : null
  const mine: Team = game && userId === game.opponentId ? 'red' : 'blue'
  const theirs: Team = mine === 'blue' ? 'red' : 'blue'

  const [joined, setJoined] = useState(false)
  const [ui, setUi] = useState<Pick<BattleFrame, 'phase' | 'countdown' | 'ready' | 'winner' | 'stats'> | null>(null)
  const [party, setParty] = useState(false)
  const frame = useRef<{ data: BattleFrame; at: number } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  // The scope (on my picture), its kick, the rifle's bolt, and what the shots left behind (on my picture too).
  const aim = useRef({ x: 0.5, y: HORIZON_Y + 0.25 })
  const kick = useRef(0)
  const readyAt = useRef(0)
  const shotAt = useRef(-1e9)
  const headshotAt = useRef(-1e9)
  const particles = useRef<Particle[]>([])
  const splats = useRef<{ x: number; y: number; r: number }[]>([])
  const words = useRef<Word[]>([])
  const finger = useRef<{ x: number; y: number } | null>(null)

  /** Blood (or dust) flying from a point on my picture, sized for how far off it is (`scale`). */
  const burst = (at: { x: number; y: number }, count: number, force: number, kind: Particle['kind'], scale: number) => {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2
      const speed = force * scale * (0.25 + Math.random() * 0.75)
      particles.current.push({
        x: at.x,
        y: at.y,
        vx: Math.cos(angle) * speed * (kind === 'mist' ? 0.1 : 1),
        vy: Math.sin(angle) * speed * (kind === 'mist' ? 0.1 : 1) - force * scale * 0.35,
        life: kind === 'mist' ? 0.6 : 0.5 + Math.random() * 0.6,
        size: scale * (kind === 'mist' ? 0.004 : 0.0012 + Math.random() * 0.0025),
        kind,
      })
    }
  }

  /** Where soldier `id` is on my picture now (from the last frame), with how far off he is, or null. */
  const soldierAt = (id: number | null) => {
    const live = frame.current
    const s = id === null ? null : live?.data.soldiers.find((x) => x[0] === id)
    if (!live || !s) return null
    return { ...bodyInView(mine, s[2], laneOf(s[0])), scale: project(mine, s[2]).scale }
  }

  useBattleFrames(gameId, (data) => {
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
      if (e.k === 'shot') {
        const body = soldierAt(e.s)
        if (e.by === userId) {
          if (e.hit === 2 && body) {
            burst(body.head, 70, 0.24, 'blood', body.scale)
            burst(body.head, 7, 0.2, 'mist', body.scale)
            headshotAt.current = t
            words.current.push({ text: 'هدشات!', at: t })
            playSound('headshot')
            navigator.vibrate?.([30, 40, 60])
          } else if (e.hit === 1 && body) {
            burst({ x: e.x, y: e.y }, 14, 0.1, 'blood', body.scale)
            playSound('hit')
          } else {
            burst({ x: e.x, y: e.y }, 10, 0.06, 'dust', 0.6)
            playSound('ricochet')
          }
        } else {
          // The other sniper's shot: heard from across the field, and one of mine falls if it struck.
          playSound('farshot')
          if (e.hit && body) burst(e.hit === 2 ? body.head : body.hip, e.hit === 2 ? 40 : 12, 0.15, 'blood', body.scale)
        }
      } else if (e.k === 'fell') {
        const body = soldierAt(e.s)
        if (body) {
          burst(body.hip, 10, 0.08, 'blood', body.scale)
          if (body.scale > 0.4) playSound('hit', 0.6)
        }
      }
    }
  })

  // While I am in the match and the board is open: that I am still here, twice a second.
  const playing = joined && visible && Boolean(gameId)
  useEffect(() => {
    if (!playing || !gameId) return
    sendBattle({ gameId, ready: true })
    const timer = window.setInterval(() => sendBattle({ gameId, ready: true }), HEARTBEAT_MS)
    return () => {
      window.clearInterval(timer)
      sendBattle({ gameId, leave: true })
    }
  }, [playing, gameId])

  // The board put away, or the game over: out of the match until "ready" is tapped again.
  if ((!visible || !gameId) && joined) setJoined(false)

  /** Where the crosshair is now (on my picture): the aim, drifting with the breath, lifted by the last kick. */
  const crosshair = useCallback(() => {
    const drift = sway(performance.now() / 1000)
    return { x: aim.current.x + drift.x, y: aim.current.y + drift.y - kick.current }
  }, [])

  const fire = useCallback(() => {
    const live = frame.current
    if (!gameId || !live || live.data.phase !== 'playing') return
    const now = performance.now()
    if (now < readyAt.current) return
    const cross = crosshair()
    const ahead = Math.min(MOST_AHEAD, (now - live.at) / 1000)
    sendBattle({ gameId, shot: { x: cross.x, y: cross.y, tick: live.data.tick, ahead } })
    readyAt.current = now + RELOAD_SECONDS * 1000
    shotAt.current = now
    kick.current = 0.05
    playSound('snipe')
    window.setTimeout(() => playSound('bolt'), BOLT_AFTER_MS)
    navigator.vibrate?.(20)
  }, [gameId, crosshair])

  // The space bar fires too, on a computer.
  useEffect(() => {
    if (!playing) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return
      e.preventDefault()
      fire()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, fire])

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
    const now = performance.now()
    const t = now / 1000
    const live = frame.current
    const ahead = live && live.data.phase === 'playing' ? Math.min(MOST_AHEAD, (now - live.at) / 1000) : 0
    const dt = 1 / 60
    kick.current *= Math.exp(-dt * 9)
    particles.current = particles.current.map((p) => {
      if (p.kind === 'mist') return { ...p, x: p.x + p.vx * dt, y: p.y + p.vy * dt, size: p.size + dt * 0.02, life: p.life - dt }
      const vy = p.vy + 0.9 * dt
      return { ...p, vy, x: p.x + p.vx * dt, y: p.y + vy * dt, life: p.life - dt }
    })
    particles.current = particles.current.filter((p) => p.life > 0)
    words.current = words.current.filter((word) => t - word.at < 1.4)

    // The soldiers now, furthest first, so the nearer are drawn over them.
    const soldiers = (live?.data.soldiers ?? [])
      .map((s) => {
        const team: Team = s[1] === 0 ? 'blue' : 'red'
        const x = s[2] + (s[4] === 0 ? DIR[team] * s[3] * ahead : 0)
        return { id: s[0], team, x, mode: s[4], head: s[5] === 1, age: s[6] + (s[4] === 2 ? ahead : 0), d: distanceFrom(mine, x) }
      })
      .sort((a, b) => b.d - a.d)

    /** The field in depth, the towers, the soldiers and the blood, on my picture (the caller sets the transform). */
    const field = () => {
      const sky = ctx.createLinearGradient(0, 0, 0, HORIZON_Y)
      sky.addColorStop(0, '#24345f')
      sky.addColorStop(0.6, '#6e5a86')
      sky.addColorStop(0.92, '#e5946a')
      sky.addColorStop(1, '#f4bd7a')
      ctx.fillStyle = sky
      ctx.fillRect(-0.2, 0, 1.4, HORIZON_Y + 0.01)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
      for (const c of SCENERY.clouds) {
        ctx.beginPath()
        ctx.ellipse(c.x, c.y, c.size * 1.8, c.size * 0.5, 0, 0, Math.PI * 2)
        ctx.ellipse(c.x + c.size, c.y - c.size * 0.22, c.size, c.size * 0.45, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      // Mountains on the horizon, and hills behind the other tower, paler further back.
      ctx.fillStyle = '#5b4a74'
      ctx.beginPath()
      ctx.moveTo(-0.2, HORIZON_Y + 0.02)
      for (let x = -0.2; x <= 1.2; x += 0.03) ctx.lineTo(x, HORIZON_Y - 0.06 - Math.sin(x * 9) * 0.025 - Math.sin(x * 23 + 1) * 0.01)
      ctx.lineTo(1.2, HORIZON_Y + 0.02)
      ctx.fill()
      for (const [lift, spread, colour] of [
        [0.11, 0.42, '#6f7f73'],
        [0.08, 0.3, '#557552'],
        [0.05, 0.2, '#4a7f42'],
      ] as const) {
        ctx.fillStyle = colour
        ctx.beginPath()
        ctx.moveTo(0.5 - spread, HORIZON_Y + 0.03)
        ctx.quadraticCurveTo(0.5 - spread * 0.4, HORIZON_Y - lift * 0.7, 0.5 + spread * 0.1, HORIZON_Y - lift)
        ctx.quadraticCurveTo(0.5 + spread * 0.6, HORIZON_Y - lift * 0.6, 0.5 + spread, HORIZON_Y + 0.03)
        ctx.fill()
      }
      // The ground, hazier towards the horizon.
      const grass = ctx.createLinearGradient(0, HORIZON_Y, 0, VIEW_H)
      grass.addColorStop(0, '#8aa06e')
      grass.addColorStop(0.15, '#5ea443')
      grass.addColorStop(1, '#2c5a22')
      ctx.fillStyle = grass
      ctx.fillRect(-0.2, HORIZON_Y, 1.4, VIEW_H - HORIZON_Y)
      // The road, narrowing to the other tower; bands across it every so far, to show the distance.
      const end = TOWER_X[theirs]
      const nearEdge = project(mine, TOWER_X[mine], ROAD_EDGE)
      const farEdge = project(mine, end, ROAD_EDGE)
      const nearL = project(mine, TOWER_X[mine], -ROAD_EDGE)
      const farL = project(mine, end, -ROAD_EDGE)
      ctx.fillStyle = '#9b8463'
      ctx.beginPath()
      ctx.moveTo(nearL.x, VIEW_H + 0.1)
      ctx.lineTo(farL.x, farL.y)
      ctx.lineTo(farEdge.x, farEdge.y)
      ctx.lineTo(nearEdge.x, VIEW_H + 0.1)
      ctx.fill()
      ctx.strokeStyle = 'rgba(70, 55, 35, 0.35)'
      for (let d = 0.05; d < 1.75; d += 0.1) {
        const x = TOWER_X[mine] + (mine === 'blue' ? d : -d)
        const l = project(mine, x, -ROAD_EDGE)
        const r = project(mine, x, ROAD_EDGE)
        ctx.lineWidth = 0.004 * l.scale
        ctx.beginPath()
        ctx.moveTo(l.x, l.y)
        ctx.lineTo(r.x, r.y)
        ctx.stroke()
      }
      // The other tower, straight ahead: stone, a band of its side's colour, battlements, a flag in the wind.
      const tower = project(mine, end)
      const towerH = 0.9 * tower.scale
      const half = 0.16 * tower.scale
      const stone = ctx.createLinearGradient(tower.x - half, 0, tower.x + half, 0)
      stone.addColorStop(0, '#8d8a86')
      stone.addColorStop(0.6, '#b3aea6')
      stone.addColorStop(1, '#6f6b66')
      ctx.fillStyle = stone
      ctx.beginPath()
      ctx.moveTo(tower.x - half * 1.15, tower.y + 0.005)
      ctx.lineTo(tower.x - half, tower.y - towerH)
      ctx.lineTo(tower.x + half, tower.y - towerH)
      ctx.lineTo(tower.x + half * 1.15, tower.y + 0.005)
      ctx.fill()
      ctx.fillStyle = TEAM_COLOUR[theirs]
      ctx.fillRect(tower.x - half, tower.y - towerH * 0.82, half * 2, towerH * 0.06)
      ctx.fillStyle = '#9a958f'
      for (let k = 0; k < 4; k += 1) ctx.fillRect(tower.x - half + k * ((half * 2) / 3.5), tower.y - towerH - towerH * 0.05, (half * 2) / 7, towerH * 0.05)
      ctx.fillStyle = '#1c1c22'
      ctx.fillRect(tower.x - half * 0.15, tower.y - towerH * 0.68, half * 0.3, towerH * 0.1)
      ctx.fillRect(tower.x - half * 0.3, tower.y - towerH * 0.22, half * 0.6, towerH * 0.22)
      ctx.strokeStyle = '#3b2b1d'
      ctx.lineWidth = towerH * 0.012
      ctx.beginPath()
      ctx.moveTo(tower.x, tower.y - towerH)
      ctx.lineTo(tower.x, tower.y - towerH * 1.35)
      ctx.stroke()
      ctx.fillStyle = TEAM_COLOUR[theirs]
      ctx.beginPath()
      ctx.moveTo(tower.x, tower.y - towerH * 1.35)
      for (let k = 0; k <= 8; k += 1) ctx.lineTo(tower.x + k * half * 0.12, tower.y - towerH * 1.35 + Math.sin(t * 6 - k * 0.8) * towerH * 0.012 * (k / 8))
      for (let k = 8; k >= 0; k -= 1) ctx.lineTo(tower.x + k * half * 0.12, tower.y - towerH * 1.24 + Math.sin(t * 6 - k * 0.8) * towerH * 0.012 * (k / 8))
      ctx.fill()
      // Trees along the sides, furthest first.
      for (const tree of SCENERY.trees) {
        const x = TOWER_X[mine] + (mine === 'blue' ? tree.d : -tree.d)
        const p = project(mine, x, tree.lane)
        if (p.x < -0.3 || p.x > 1.3) continue
        const size = 0.12 * tree.size * p.scale
        ctx.fillStyle = '#3d2a1a'
        ctx.fillRect(p.x - size * 0.06, p.y - size * 0.9, size * 0.12, size * 0.9)
        ctx.fillStyle = tree.shade < 0.5 ? '#2f6b2a' : '#3b7d31'
        ctx.beginPath()
        ctx.arc(p.x, p.y - size * 1.2, size * 0.5, 0, Math.PI * 2)
        ctx.arc(p.x - size * 0.3, p.y - size * 0.92, size * 0.38, 0, Math.PI * 2)
        ctx.arc(p.x + size * 0.3, p.y - size * 0.92, size * 0.38, 0, Math.PI * 2)
        ctx.fill()
      }
      // The stains where blood fell.
      ctx.fillStyle = 'rgba(130, 10, 18, 0.8)'
      for (const splat of splats.current) {
        ctx.beginPath()
        ctx.ellipse(splat.x, splat.y, splat.r * 1.6, splat.r * 0.45, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      // The soldiers: the other side's coming at me (their faces), mine marching away (their backs); fighting,
      // they turn to each other; fallen, they go over.
      for (const s of soldiers) {
        const lane = laneOf(s.id)
        const body = bodyInView(mine, s.x, lane)
        const towards = s.team !== mine
        drawPerson(ctx, body.feet.x, body.feet.y, body.size, soldierLook(s.id, s.team), {
          mode: s.mode === 1 ? 'fight' : s.mode === 2 ? 'stand' : 'walk',
          phase: s.x / STRIDE,
          time: t + s.id,
          facing: lane > 0 ? -1 : 1,
          view: s.mode === 1 ? 'side' : towards ? 'front' : 'back',
          spear: true,
          helmet: TEAM_DARK[s.team],
          dead: s.mode === 2 ? { age: s.age, fall: lane > 0 ? 1 : -1, headless: s.head } : undefined,
        })
        // Where one fell, his blood stays on the ground.
        if (s.mode === 2 && s.age < 0.05 && splats.current.length < 200) splats.current.push({ x: body.feet.x, y: body.feet.y, r: body.size * 0.08 })
      }
      for (const p of particles.current) {
        ctx.globalAlpha = p.kind === 'mist' ? Math.min(0.45, p.life) : Math.min(1, p.life * 2)
        ctx.fillStyle = p.kind === 'dust' ? '#cdbfa6' : p.kind === 'mist' ? '#a50d18' : '#c0141e'
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      // My own tower's parapet in front of me: stone, its battlements, my side's banner.
      const top = VIEW_H - 0.13
      const wall = ctx.createLinearGradient(0, top, 0, VIEW_H)
      wall.addColorStop(0, '#a6a19a')
      wall.addColorStop(1, '#6a6660')
      ctx.fillStyle = wall
      ctx.fillRect(-0.2, top, 1.4, VIEW_H - top + 0.1)
      ctx.fillStyle = '#8f8a83'
      for (let x = -0.2; x < 1.2; x += 0.16) ctx.fillRect(x, top - 0.05, 0.09, 0.05)
      ctx.strokeStyle = 'rgba(60, 55, 50, 0.35)'
      ctx.lineWidth = 0.003
      for (let y = top + 0.035; y < VIEW_H; y += 0.035) {
        ctx.beginPath()
        ctx.moveTo(-0.2, y)
        ctx.lineTo(1.2, y)
        ctx.stroke()
      }
      ctx.fillStyle = TEAM_COLOUR[mine]
      ctx.beginPath()
      ctx.moveTo(0.42, top - 0.02)
      ctx.lineTo(0.58, top - 0.02)
      ctx.lineTo(0.58, top + 0.11)
      ctx.lineTo(0.5, top + 0.08)
      ctx.lineTo(0.42, top + 0.11)
      ctx.closePath()
      ctx.fill()
    }

    const cross = crosshair()
    const headshotAge = t - headshotAt.current
    const pulse = headshotAge >= 0 && headshotAge < PULSE_SECONDS ? Math.sin((headshotAge / PULSE_SECONDS) * Math.PI) : 0
    const shake = pulse ? w * 0.016 * pulse : now - shotAt.current < 120 ? w * 0.006 : 0
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.save()
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake)
    ctx.save()
    ctx.scale(w, w)
    field()
    ctx.restore()

    // The scope over the field: outside it, the field in shadow; inside, magnified about the crosshair. While the
    // bolt is worked, it dips and comes back up.
    const reloading = now < readyAt.current ? 1 - (readyAt.current - now) / (RELOAD_SECONDS * 1000) : null
    const dip = reloading !== null ? Math.sin(reloading * Math.PI) * BOLT_DIP : 0
    const cx = cross.x * w
    const cy = (cross.y + dip) * w
    const r = LENS * w * (1 + pulse * 0.08)
    ctx.fillStyle = 'rgba(4, 6, 14, 0.55)'
    ctx.beginPath()
    ctx.rect(-w, -h, w * 3, h * 3)
    ctx.arc(cx, cy, r, 0, Math.PI * 2, true)
    ctx.fill()
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.clip()
    ctx.translate(cx, cy)
    ctx.scale(w * ZOOM, w * ZOOM)
    ctx.translate(-cross.x, -(cross.y + dip))
    field()
    ctx.restore()
    if (pulse > 0) {
      ctx.fillStyle = `rgba(200, 20, 30, ${0.2 * pulse})`
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()
    }
    drawReticle(ctx, cx, cy, r, reloading)
    if (pulse > 0) {
      ctx.beginPath()
      ctx.arc(cx, cy, r + 10, 0, Math.PI * 2)
      ctx.lineWidth = 10 * pulse + 2
      ctx.strokeStyle = `rgba(230, 30, 40, ${0.7 * pulse})`
      ctx.stroke()
    }
    ctx.restore()

    // "Headshot!" across the top.
    for (const word of words.current) {
      const age = t - word.at
      const fade = Math.max(0, Math.min(1, (1.4 - age) * 2.5))
      const pop = 1 + Math.max(0, 1 - age / 0.15) * 0.7
      const size = Math.round(w * 0.11 * pop)
      ctx.save()
      ctx.globalAlpha = fade
      ctx.translate(w / 2, h * 0.12)
      ctx.rotate(-0.06)
      ctx.font = `900 ${size}px Pelak, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.direction = 'rtl'
      ctx.lineWidth = Math.max(4, size * 0.12)
      ctx.strokeStyle = '#fffaf0'
      ctx.strokeText(word.text, 0, 0)
      ctx.fillStyle = '#c81e24'
      ctx.fillText(word.text, 0, 0)
      ctx.restore()
    }
  }, [mine, theirs, crosshair])

  // Drawn every frame while the board is open.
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

  // —— The finger (or the mouse): sliding the scope; a mouse's crosshair is where it points, and a click fires ——

  function touch(e: ReactPointerEvent<HTMLCanvasElement>, kind: 'down' | 'move' | 'up') {
    const box = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - box.left
    const y = e.clientY - box.top
    const w = box.width
    const clamp = (p: { x: number; y: number }) => ({ x: Math.max(0, Math.min(1, p.x)), y: Math.max(0.2, Math.min(VIEW_H, p.y)) })
    if (e.pointerType === 'mouse') {
      aim.current = clamp({ x: x / w, y: y / w })
      if (kind === 'down') fire()
      return
    }
    if (kind === 'up') {
      finger.current = null
      return
    }
    if (kind === 'down') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // A pointer the browser no longer knows: the slide still works while the finger is on the board.
      }
      finger.current = { x, y }
      return
    }
    if (!finger.current) return
    aim.current = clamp({
      x: aim.current.x + ((x - finger.current.x) / w) * FINGER,
      y: aim.current.y + ((y - finger.current.y) / w) * FINGER,
    })
    finger.current = { x, y }
  }

  function join() {
    if (!gameId) return
    setJoined(true)
    sendBattle({ gameId, ready: true })
  }

  const live = joined ? ui : null
  // The tally stays on show after the battle, until a new one starts.
  const tally = ui?.stats ?? {}
  const myStats = tally[userId] ?? { kills: 0, heads: 0 }
  const theirStats = tally[peerId] ?? { kills: 0, heads: 0 }
  const theyReady = Boolean(live?.ready.includes(peerId))

  let status = ''
  if (game?.status === 'finished') status = game.winner === userId ? 'بردی! 🏆 برج حریف گرفته شد' : 'باختی؛ به برجت رسیدند'
  else if (gameId && !joined) status = `برج تو ${mine === 'blue' ? 'آبی' : 'قرمز'} است`
  else if (!gameId) status = ''
  else if (live?.phase === 'waiting' || !live) status = theyReady ? 'شروع می‌شود…' : `منتظر ${them}…`
  else if (live.phase === 'countdown') status = 'آماده باش!'
  else if (live.phase === 'finished') status = live.winner === userId ? 'بردی! 🏆' : 'باختی'

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !gameId)
  return (
    <div className="battle">
      {party && <Confetti />}
      <dl className="doz-score" aria-label="کشته‌ها">
        <div className={myStats.kills > theirStats.kills ? 'leading' : ''}>
          <dt>
            <span className="battle-dot" style={{ background: TEAM_COLOUR[mine] }} aria-hidden /> تو
          </dt>
          <dd>
            {fa(myStats.kills)} <small>({fa(myStats.heads)} هدشات)</small>
          </dd>
        </div>
        <div className={theirStats.kills > myStats.kills ? 'leading' : ''}>
          <dt>
            <span className="battle-dot" style={{ background: TEAM_COLOUR[theirs] }} aria-hidden /> <bdi>{them}</bdi>
          </dt>
          <dd>
            {fa(theirStats.kills)} <small>({fa(theirStats.heads)} هدشات)</small>
          </dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className="battle-stage" style={{ aspectRatio: String(1 / VIEW_H) }}>
        <canvas
          ref={canvas}
          className="battle-canvas"
          role="img"
          aria-label="میدان نبرد از بالای برج تو؛ برج حریف روبه‌رو، سربازهایش به سمت تو می‌آیند"
          onPointerDown={(e) => touch(e, 'down')}
          onPointerMove={(e) => touch(e, 'move')}
          onPointerUp={(e) => touch(e, 'up')}
          onPointerCancel={(e) => touch(e, 'up')}
        />
        {live?.phase === 'countdown' && (
          <span key={live.countdown} className="sumo-countdown" aria-live="assertive">
            {fa(live.countdown)}
          </span>
        )}
        {joined && live?.phase === 'playing' && (
          <button
            type="button"
            className="solo-action battle-fire"
            aria-label="شلیک"
            onPointerDown={(e) => {
              e.preventDefault()
              fire()
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <circle cx="12" cy="12" r="7.5" />
              <path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6" />
              <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
            </svg>
          </button>
        )}
      </div>

      {status && (
        <p className="ttt-status" role="status">
          {status}
        </p>
      )}
      {gameId && !joined && (
        <button type="button" className="btn btn-primary doz-new-game" onClick={join}>
          آماده‌ام
        </button>
      )}
      {!gameId && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'battle'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}
