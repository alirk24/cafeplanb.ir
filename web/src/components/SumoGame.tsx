import { useCallback, useEffect, useRef, useState } from 'react'
import { startGame } from '../api'
import { sendSumo, useSumoFrames } from '../realtime'
import { playSound } from '../sound'
import type { SumoFrame, SumoGame as SumoState } from '../types'
import { useTilt } from '../useTilt'
import Confetti from './Confetti'
import { fa, teamOf, TEAM_SHADES, useGameRequest, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** How often the phone tells the server its tilt (the server moves the game on every 50 ms too). */
const SEND_MS = 50
/** The platform's size at the start, and each player's radius, in the server's units (server/sumo.js). */
const ARENA_START = 1
const ARENA_SMALLEST = 0.5
const BODY = 0.14
const DASH_COOLDOWN = 1.5
/** Positions are carried forward by their speed between the server's frames, but never further than this. */
const MOST_AHEAD_S = 0.1
/** Two players this close (centre to centre, in the server's units) are touching: a bump when they come together. */
const TOUCHING = BODY * 2 + 0.015
/** How long a bump's ring spreads, and how long one who went over the edge takes to fall out of sight (ms). */
const BUMP_MS = 450
const FALL_MS = 700
/** How long after the fall the round's or the game's result sounds (milliseconds). */
const RESULT_DELAY_MS = 750
/** How long a win's confetti falls (milliseconds). */
const PARTY_MS = 2600

type Props = ChatGameProps<SumoState> & {
  /** Whether the board is on screen: put away, it stops playing (the server pauses the match). */
  visible: boolean
}

/**
 * Sumo inside a chat (product owner, 2026-11-25): two players on a round platform, each on their own phone, played
 * live; whoever goes over the edge loses the round, best of three. Each player tilts their phone to move and taps
 * "dash" to ram the other; the wind pushes both. The server runs the game (server/sumoLive.js); this board sends
 * the tilt and draws what the server says. Each player sees themselves starting on the left: the second player's
 * view (and tilt) is turned half a circle.
 */
export default function SumoGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange, visible }: Props) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const them = peerName || 'حریف'
  const gameId = game?.status === 'active' ? game.id : null
  // The second player's view is turned half a circle, so each sees themselves on the left.
  const turn = game && userId === game.opponentId ? -1 : 1

  const [joined, setJoined] = useState(false)
  const [ui, setUi] = useState<Pick<SumoFrame, 'phase' | 'countdown' | 'ready' | 'roundWinner' | 'winner'> | null>(null)
  const [dashReady, setDashReady] = useState(true)
  const frame = useRef<{ data: SumoFrame; at: number } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const phase = useRef<SumoFrame['phase'] | null>(null)
  const tilt = useTilt(() => phase.current === 'countdown' || phase.current === 'playing')

  // What the frames have shown, for the canvas: where the last bumps were, and when the last round ended.
  const bumps = useRef<{ x: number; y: number; at: number; power: number }[]>([])
  const fellAt = useRef(0)
  const [party, setParty] = useState(false)

  /** The sounds of a new frame, from what changed since the one before: the countdown, a bump, a dash, a gust, a fall. */
  function hear(before: SumoFrame | null, data: SumoFrame, now: number) {
    if (data.phase === 'countdown' && (before?.phase !== 'countdown' || before.countdown !== data.countdown)) playSound('count')
    if (data.phase === 'playing' && before?.phase === 'countdown') playSound('go')
    const ended = (data.phase === 'roundOver' || data.phase === 'finished') && before?.phase === 'playing'
    if (ended) {
      fellAt.current = now
      playSound('fall')
      const result = data.phase === 'finished' ? (data.winner === userId ? 'win' : 'lose') : data.roundWinner === userId ? 'level' : null
      if (result) window.setTimeout(() => playSound(result), RESULT_DELAY_MS)
      if (result === 'win') {
        setParty(true)
        window.setTimeout(() => setParty(false), PARTY_MS + RESULT_DELAY_MS)
      }
    }
    const round = data.round
    const was = before?.round
    if (data.phase !== 'playing' || !round || !was || !game) return
    const a = round.players[game.challengerId]
    const b = round.players[game.opponentId]
    const a0 = was.players[game.challengerId]
    const b0 = was.players[game.opponentId]
    if (a && b && a0 && b0) {
      const apart = Math.hypot(a.x - b.x, a.y - b.y)
      const apartBefore = Math.hypot(a0.x - b0.x, a0.y - b0.y)
      if (apart < TOUCHING && apartBefore >= TOUCHING) {
        // As hard as they came together.
        const power = Math.min(1.6, 0.5 + Math.hypot(a0.vx - b0.vx, a0.vy - b0.vy) * 0.6)
        playSound('bump', power)
        navigator.vibrate?.(Math.round(15 * power))
        bumps.current = [...bumps.current.filter((x) => now - x.at < BUMP_MS), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, at: now, power }]
      }
    }
    // The other's dash, heard as their wait for the next one starts again.
    const theirs = round.players[peerId]
    const theirsBefore = was.players[peerId]
    if (theirs && theirsBefore && theirs.cooldown > theirsBefore.cooldown + 0.5) playSound('dash', 0.8)
    if (Math.hypot(round.wind.x, round.wind.y) > 0 && Math.hypot(was.wind.x, was.wind.y) === 0) playSound('gust', 1.2)
  }

  useSumoFrames(gameId, (data) => {
    const before = frame.current?.data ?? null
    frame.current = { data, at: performance.now() }
    phase.current = data.phase
    hear(before, data, frame.current.at)
    // Only a change the text shows re-renders; the positions are drawn from the ref.
    setUi((before) =>
      before &&
      before.phase === data.phase &&
      before.countdown === data.countdown &&
      before.ready.length === data.ready.length &&
      before.roundWinner === data.roundWinner &&
      before.winner === data.winner
        ? before
        : { phase: data.phase, countdown: data.countdown, ready: data.ready, roundWinner: data.roundWinner, winner: data.winner },
    )
    const mine = data.round?.players[userId]
    setDashReady(!mine || mine.cooldown === 0)
    if (data.phase === 'countdown' && data.countdown === 3) navigator.vibrate?.(30)
    if (data.phase === 'roundOver' || data.phase === 'finished') navigator.vibrate?.(data.roundWinner === userId ? 60 : 200)
  })


  // The tilt reader of the latest render, kept in a ref: the sending below must not restart on each render, as its
  // ending tells the server I left (which pauses the match).
  const readTilt = useRef(tilt.read)
  useEffect(() => {
    readTilt.current = tilt.read
  })

  // While I am in the match and the board is open: my tilt (and that I am still here) about twenty times a second.
  const playing = joined && visible && Boolean(gameId)
  useEffect(() => {
    if (!playing || !gameId) return
    const timer = window.setInterval(() => {
      const t = readTilt.current(SEND_MS / 1000)
      sendSumo({ gameId, ready: true, tilt: { x: t.x * turn, y: t.y * turn } })
    }, SEND_MS)
    return () => {
      window.clearInterval(timer)
      sendSumo({ gameId, leave: true })
    }
  }, [playing, gameId, turn])

  // The board put away, or the game over: out of the match until "ready" is tapped again.
  if ((!visible || !gameId) && joined) setJoined(false)

  const dash = useCallback(() => {
    if (!gameId || phase.current !== 'playing') return
    sendSumo({ gameId, dash: true })
    playSound('dash')
    navigator.vibrate?.(20)
  }, [gameId])

  // The space bar dashes too, for playing on a computer.
  useEffect(() => {
    if (!playing) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat) return
      e.preventDefault()
      dash()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playing, dash])

  /** The platform, the wind and the two players, as the server last said, carried forward by their speed. */
  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const size = el.clientWidth
    if (el.width !== Math.round(size * ratio)) {
      el.width = Math.round(size * ratio)
      el.height = Math.round(size * ratio)
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, size, size)
    const css = getComputedStyle(el)
    const navy = css.getPropertyValue('--navy').trim() || '#1a2744'
    const sun = css.getPropertyValue('--sun').trim() || '#e85a2a'
    const half = size / 2
    const scale = half * 0.96
    const live = frame.current
    const round = live?.data.round ?? null
    const ahead = live && live.data.phase === 'playing' ? Math.min(MOST_AHEAD_S, (performance.now() - live.at) / 1000) : 0
    const at = (x: number, y: number) => [half + x * turn * scale, half + y * turn * scale]

    // Where the platform was at the start, faintly; then the platform as it is now: a clay ring with a straw
    // edge, the two starting lines, and the edge reddening as it nears its smallest.
    ctx.beginPath()
    ctx.arc(half, half, ARENA_START * scale, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.25)'
    ctx.setLineDash([6, 8])
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.setLineDash([])
    const arena = (round?.arena ?? ARENA_START) * scale
    const floor = ctx.createRadialGradient(half - arena * 0.25, half - arena * 0.3, arena * 0.1, half, half, arena)
    floor.addColorStop(0, '#2c3d66')
    floor.addColorStop(1, navy)
    ctx.beginPath()
    ctx.arc(half, half, arena, 0, Math.PI * 2)
    ctx.fillStyle = floor
    ctx.fill()
    ctx.lineWidth = 6
    ctx.strokeStyle = sun
    ctx.stroke()
    // The straw edge's bindings: short marks around it.
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.35)'
    ctx.lineWidth = 2
    for (let k = 0; k < 28; k += 1) {
      const angle = (k / 28) * Math.PI * 2
      ctx.beginPath()
      ctx.moveTo(half + Math.cos(angle) * (arena - 3), half + Math.sin(angle) * (arena - 3))
      ctx.lineTo(half + Math.cos(angle) * (arena + 3), half + Math.sin(angle) * (arena + 3))
      ctx.stroke()
    }
    const shrunk = round ? (ARENA_START - round.arena) / (ARENA_START - ARENA_SMALLEST) : 0
    if (shrunk > 0.6) {
      ctx.beginPath()
      ctx.arc(half, half, arena, 0, Math.PI * 2)
      ctx.strokeStyle = `rgba(214, 60, 60, ${(shrunk - 0.6) * 1.6 * (0.6 + 0.4 * Math.sin(performance.now() / 160))})`
      ctx.lineWidth = 6
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(255, 250, 240, 0.55)'
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    for (const side of [-1, 1]) {
      const [lx, ly] = at(side * 0.2, 0)
      ctx.beginPath()
      ctx.moveTo(lx, ly - scale * 0.09)
      ctx.lineTo(lx, ly + scale * 0.09)
      ctx.stroke()
    }

    // The wind: streaks drifting the way it pushes.
    const wind = round?.wind ?? { x: 0, y: 0 }
    const strength = Math.hypot(wind.x, wind.y)
    if (strength > 0) {
      const dx = (wind.x / strength) * turn
      const dy = (wind.y / strength) * turn
      const drift = ((round?.time ?? 0) * 0.9) % 1
      ctx.strokeStyle = 'rgba(244, 240, 230, 0.55)'
      ctx.lineWidth = 3
      ctx.lineCap = 'round'
      for (const offset of [-0.5, -0.15, 0.2, 0.55]) {
        const along = -0.8 + drift * 1.4 + offset * 0.3
        const cx = half + (dx * along - dy * offset) * scale
        const cy = half + (dy * along + dx * offset) * scale
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx + dx * 0.2 * scale, cy + dy * 0.2 * scale)
        ctx.stroke()
      }
    }

    // Each bump: a ring spreading from where they met, fading.
    const now = performance.now()
    for (const bump of bumps.current) {
      const age = (now - bump.at) / BUMP_MS
      if (age >= 1) continue
      const [bx, by] = at(bump.x, bump.y)
      ctx.beginPath()
      ctx.arc(bx, by, BODY * scale * (0.4 + age * 1.4 * bump.power), 0, Math.PI * 2)
      ctx.strokeStyle = `rgba(255, 250, 240, ${0.8 * (1 - age)})`
      ctx.lineWidth = 4 * (1 - age) + 1
      ctx.stroke()
    }

    // The players: the one who started the game in blue, the other in red; before a round, where each will start. One who went over
    // the edge falls out of sight; one moving fast leaves a short trail; each looks the way it is going.
    const players = round?.players ?? null
    const ids = game ? [game.challengerId, game.opponentId] : []
    const arenaUnits = round?.arena ?? ARENA_START
    const over = live && (live.data.phase === 'roundOver' || live.data.phase === 'finished')
    ids.forEach((id, i) => {
      const p = players?.[id]
      const x = p ? p.x + p.vx * ahead : i === 0 ? -0.45 : 0.45
      const y = p ? p.y + p.vy * ahead : 0
      const [px, py] = at(x, y)
      const off = over && Math.hypot(x, y) > arenaUnits
      const size = off ? Math.max(0, 1 - (now - fellAt.current) / FALL_MS) : 1
      if (size <= 0) return
      const r = BODY * scale * size
      const mine = id === userId
      const shade = TEAM_SHADES[i === 0 ? 'blue' : 'red']
      const colour = shade.mid
      const speed = p ? Math.hypot(p.vx, p.vy) : 0
      if (p && speed > 0.7) {
        for (let k = 3; k >= 1; k -= 1) {
          const [tx, ty] = at(x - p.vx * 0.04 * k, y - p.vy * 0.04 * k)
          ctx.beginPath()
          ctx.arc(tx, ty, r * (1 - k * 0.12), 0, Math.PI * 2)
          ctx.globalAlpha = 0.18 * (4 - k) * Math.min(1, speed - 0.7)
          ctx.fillStyle = colour
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }
      ctx.beginPath()
      ctx.arc(px + 2, py + 4, r, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
      ctx.fill()
      const body = ctx.createRadialGradient(px - r * 0.35, py - r * 0.4, r * 0.1, px, py, r)
      body.addColorStop(0, shade.light)
      body.addColorStop(1, shade.dark)
      ctx.beginPath()
      ctx.arc(px, py, r, 0, Math.PI * 2)
      ctx.fillStyle = body
      ctx.fill()
      // The belt: a darker ring.
      ctx.beginPath()
      ctx.arc(px, py, r * 0.86, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)'
      ctx.lineWidth = Math.max(1, r * 0.12)
      ctx.stroke()
      // My dash coming back: a ring that closes as it does.
      if (mine && p && p.cooldown > 0) {
        ctx.beginPath()
        ctx.arc(px, py, r * 0.72, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.cooldown / DASH_COOLDOWN))
        ctx.strokeStyle = 'rgba(255, 250, 240, 0.8)'
        ctx.lineWidth = 3
        ctx.stroke()
      }
      ctx.fillStyle = '#fffaf0'
      ctx.font = `800 ${Math.round(r * 0.62)}px Pelak, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.direction = 'rtl'
      ctx.fillText(mine ? 'تو' : them.slice(0, 6), px, py + 1)
      // Two eyes near the front edge, looking the way it moves (at the other player while still).
      const other = players?.[ids[1 - i]]
      const lookX = speed > 0.08 && p ? p.vx : (other?.x ?? (i === 0 ? 1 : -1)) - x
      const lookY = speed > 0.08 && p ? p.vy : (other?.y ?? 0) - y
      const look = Math.hypot(lookX, lookY) || 1
      const fx = (lookX / look) * turn
      const fy = (lookY / look) * turn
      for (const side of [-1, 1]) {
        const ex = px + fx * r * 0.66 - fy * r * 0.3 * side
        const ey = py + fy * r * 0.66 + fx * r * 0.3 * side
        ctx.beginPath()
        ctx.arc(ex, ey, r * 0.13, 0, Math.PI * 2)
        ctx.fillStyle = '#fffaf0'
        ctx.fill()
        ctx.beginPath()
        ctx.arc(ex + fx * r * 0.05, ey + fy * r * 0.05, r * 0.07, 0, Math.PI * 2)
        ctx.fillStyle = '#10131a'
        ctx.fill()
      }
    })
  }, [game, turn, userId, them])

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

  async function join() {
    if (!gameId) return
    // iOS asks for the sensor only on a tap: this is that tap. How the phone is held now counts as level.
    await tilt.begin()
    setJoined(true)
    sendSumo({ gameId, ready: true, tilt: { x: 0, y: 0 } })
  }

  const mine = game?.score[userId] ?? 0
  const theirs = game?.score[peerId] ?? 0
  const roundNo = (game?.rounds.filter((r) => r.winner !== 'draw').length ?? 0) + 1
  const live = joined ? ui : null
  const theyReady = Boolean(live?.ready.includes(peerId))

  let status = 'بازی را شروع کن؛ سه دور، هر که دو دور ببرد'
  if (game?.status === 'finished') status = game.winner === userId ? 'بردی! 🏆' : 'باختی'
  else if (gameId && !joined) status = 'گوشی را صاف نگه دار و «آماده‌ام» را بزن'
  else if (live?.phase === 'waiting' || !live) status = theyReady ? 'شروع می‌شود…' : `منتظر ${them}…`
  else if (live.phase === 'countdown') status = 'آماده باش!'
  else if (live.phase === 'playing') status = 'گوشی را کج کن؛ «جهش» حریف را هل می‌دهد'
  else if (live.phase === 'roundOver' || live.phase === 'finished') {
    status = live.roundWinner === 'draw' ? 'هر دو افتادید؛ مساوی' : live.roundWinner === userId ? 'این دور را بردی!' : 'این دور را باختی'
  }

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !gameId)
  return (
    <div className="sumo">
      {party && <Confetti />}
      <dl className="doz-score" aria-label="امتیاز دورها">
        <div className={mine > theirs ? 'leading' : ''}>
          <dt>تو</dt>
          <dd>{fa(mine)}</dd>
        </div>
        <div>
          <dt>دور</dt>
          <dd>{fa(game?.status === 'active' ? roundNo : Math.max(1, roundNo - 1))}</dd>
        </div>
        <div className={theirs > mine ? 'leading' : ''}>
          <dt>
            <bdi>{them}</bdi>
          </dt>
          <dd>{fa(theirs)}</dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className="sumo-stage">
        <canvas
          ref={canvas}
          className="sumo-canvas"
          role="img"
          aria-label={`سکوی سومو از بالا؛ دایرهٔ ${teamOf(game, userId, userId) === 'blue' ? 'آبی' : 'قرمز'} تویی`}
          {...tilt.dragHandlers}
        />
        {live?.phase === 'countdown' && (
          <span key={live.countdown} className="sumo-countdown" aria-live="assertive">
            {fa(live.countdown)}
          </span>
        )}
      </div>

      <p className="ttt-status" role="status">
        {status}
      </p>
      {tilt.note && joined && <p className="sumo-note">{tilt.note}</p>}

      {gameId && !joined && (
        <button type="button" className="btn btn-primary doz-new-game" onClick={join}>
          آماده‌ام
        </button>
      )}
      {gameId && joined && (
        <button
          type="button"
          className="btn btn-primary sumo-dash"
          disabled={live?.phase !== 'playing' || !dashReady}
          // On the press, not the release: a dash is about timing.
          onPointerDown={(e) => {
            e.preventDefault()
            dash()
          }}
        >
          جهش!
        </button>
      )}
      {!gameId && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'sumo'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}

