import { useState } from 'react'
import SoloGame, { type SoloEngine } from '../components/SoloGame'
import { CUP_RADIUS, formatSeconds, startState, step, trayRadius, type BalanceState, type Vec } from '../balance'

/** How close to the tray's edge (in the game's units) the cup is in danger: the edge glows and a tick sounds. */
const DANGER = 0.1
/** Seconds between the warning ticks. */
const TICK_EVERY = 0.4

/** How far the cup's centre is inside the tray's edge (below zero: off it). */
const room = (s: BalanceState) => trayRadius(s.time) - Math.hypot(s.pos.x, s.pos.y)

/** The game itself for the shell: balance.ts's physics, and the tray and the cup drawn from above. */
function balanceEngine(): SoloEngine {
  let s = startState()
  let lastTick = 0
  return {
    reset: () => {
      s = startState()
      lastTick = 0
    },
    frame: (dt: number, tilt: Vec) => {
      const blewBefore = s.gust.x !== 0 || s.gust.y !== 0
      s = step(s, tilt, dt)
      if (s.over) return { over: true, sound: 'spill' }
      if (!blewBefore && (s.gust.x !== 0 || s.gust.y !== 0)) return { over: false, sound: 'gust', buzz: 25 }
      if (room(s) < DANGER && s.time - lastTick > TICK_EVERY) {
        lastTick = s.time
        return { over: false, sound: 'step', pitch: 0.55 }
      }
      return { over: false }
    },
    score: () => Math.round(s.time * 1000),
    live: () => formatSeconds(s.time),
    draw: (ctx, size, _height, tilt) => {
      const css = getComputedStyle(ctx.canvas)
      const navy = css.getPropertyValue('--navy').trim() || '#1a2744'
      const sun = css.getPropertyValue('--sun').trim() || '#e85a2a'
      const half = size / 2
      const scale = half * 0.98
      // Where the tray was at the start, faintly: how much it has shrunk.
      ctx.beginPath()
      ctx.arc(half, half, trayRadius(0) * scale, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(128, 128, 128, 0.25)'
      ctx.setLineDash([6, 8])
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.setLineDash([])
      // The tray: navy, its rim in the accent.
      ctx.beginPath()
      ctx.arc(half, half, trayRadius(s.time) * scale, 0, Math.PI * 2)
      ctx.fillStyle = navy
      ctx.fill()
      ctx.lineWidth = 5
      ctx.strokeStyle = sun
      ctx.stroke()
      // The tray's grain: two faint rings inside it (grey, to show on the navy tray and the light one of the dark theme).
      ctx.strokeStyle = 'rgba(128, 128, 128, 0.14)'
      ctx.lineWidth = 2
      for (const ring of [0.45, 0.75]) {
        ctx.beginPath()
        ctx.arc(half, half, trayRadius(s.time) * scale * ring, 0, Math.PI * 2)
        ctx.stroke()
      }
      // Near the edge: the edge by the cup glows red, brighter the closer it is.
      const danger = Math.max(0, 1 - room(s) / DANGER)
      if (danger > 0 && !s.over) {
        const towards = Math.atan2(s.pos.y, s.pos.x)
        ctx.beginPath()
        ctx.arc(half, half, trayRadius(s.time) * scale, towards - 0.6, towards + 0.6)
        ctx.strokeStyle = `rgba(214, 60, 60, ${0.35 + danger * 0.6})`
        ctx.lineWidth = 7
        ctx.stroke()
      }
      // A gust blowing: three short streaks the way it pushes.
      const g = Math.hypot(s.gust.x, s.gust.y)
      if (g > 0) {
        const dx = s.gust.x / g
        const dy = s.gust.y / g
        ctx.strokeStyle = 'rgba(244, 240, 230, 0.7)'
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        for (const offset of [-0.3, 0, 0.3]) {
          const cx = half + (-dx * 0.55 - dy * offset) * scale
          const cy = half + (-dy * 0.55 + dx * offset) * scale
          ctx.beginPath()
          ctx.moveTo(cx, cy)
          ctx.lineTo(cx + dx * 0.18 * scale, cy + dy * 0.18 * scale)
          ctx.stroke()
        }
      }
      // The cup, seen from above: a shadow on the low side, a white rim, coffee inside, and a handle.
      const x = half + s.pos.x * scale
      const y = half + s.pos.y * scale
      const r = CUP_RADIUS * scale
      ctx.beginPath()
      ctx.arc(x + tilt.x * 6, y + tilt.y * 6, r * 1.05, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x + r * 1.05, y, r * 0.42, 0, Math.PI * 2)
      ctx.lineWidth = r * 0.22
      ctx.strokeStyle = '#fffaf0'
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fillStyle = '#fffaf0'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, r * 0.72, 0, Math.PI * 2)
      ctx.fillStyle = '#6f4425'
      ctx.fill()
      // The coffee sloshes the way the cup is pushed: a lighter crescent on that side, and a ring of froth.
      ctx.save()
      ctx.beginPath()
      ctx.arc(x, y, r * 0.72, 0, Math.PI * 2)
      ctx.clip()
      const slosh = Math.min(1, Math.hypot(s.vel.x, s.vel.y) * 1.5 + Math.hypot(tilt.x, tilt.y) * 0.6)
      const sx = (tilt.x + s.vel.x) * r * 0.35
      const sy = (tilt.y + s.vel.y) * r * 0.35
      ctx.beginPath()
      ctx.arc(x + sx, y + sy, r * 0.72, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(160, 105, 60, ${0.35 + slosh * 0.4})`
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x - sx * 0.5, y - sy * 0.5, r * 0.5, 0, Math.PI * 2)
      ctx.fillStyle = '#5a3519'
      ctx.fill()
      ctx.restore()
      ctx.beginPath()
      ctx.arc(x, y, r * 0.66, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(230, 200, 160, 0.45)'
      ctx.lineWidth = r * 0.08
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x - r * 0.22, y - r * 0.22, r * 0.18, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
      ctx.fill()
      // Steam: three soft wisps rising and drifting from the cup, grey for either theme's tray.
      ctx.lineCap = 'round'
      ctx.lineWidth = r * 0.12
      for (let k = 0; k < 3; k += 1) {
        const phase = (s.time * 0.8 + k / 3) % 1
        const wx = x + (k - 1) * r * 0.35 + Math.sin(s.time * 3 + k * 2) * r * 0.15
        const wy = y - r * 0.2 - phase * r * 1.4
        ctx.strokeStyle = `rgba(150, 150, 150, ${0.55 * (1 - phase)})`
        ctx.beginPath()
        ctx.moveTo(wx, wy)
        ctx.quadraticCurveTo(wx + r * 0.2, wy - r * 0.25, wx, wy - r * 0.5)
        ctx.stroke()
      }
    },
  }
}

/**
 * The balance game (product owner, 2026-11-25): one player, just for fun. A cup on a tray; tilt the phone to keep
 * it on (balance.ts is the physics). The best time is kept on the member's account.
 */
export default function BalancePage() {
  const [engine] = useState(balanceEngine)
  return (
    <SoloGame
      game="balance"
      title="تعادل"
      engine={engine}
      format={(ms) => formatSeconds(ms / 1000)}
      intro={{
        heading: 'فنجان را روی سینی نگه دار',
      }}
      overHeading={() => 'فنجان افتاد!'}
      label="سینی و فنجان؛ گوشی را کج کن تا فنجان روی سینی بماند"
      className="solo-round"
    />
  )
}
