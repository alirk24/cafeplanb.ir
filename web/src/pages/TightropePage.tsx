import { useState } from 'react'
import SoloGame, { type SoloEngine } from '../components/SoloGame'
import { FALL_LEAN, formatMetres, startState, step } from '../tightrope'

/** How long one step of his is (metres): his legs swing once each step. */
const STRIDE = 0.6
/** How many metres of rope the canvas shows across. */
const METRES_ACROSS = 6

/** The game itself for the shell: tightrope.ts's physics, and the walker drawn from the side. */
function tightropeEngine(): SoloEngine {
  let s = startState()
  return {
    reset: () => {
      s = startState()
    },
    frame: (dt, tilt) => {
      const blewBefore = s.wind !== 0
      const strideBefore = Math.floor(s.distance / STRIDE)
      s = step(s, tilt.x, dt)
      if (s.over) return { over: true, sound: 'fall' }
      // A gust starting is heard and felt as well as seen; otherwise each step is a soft tap on the rope.
      if (!blewBefore && s.wind !== 0) return { over: false, buzz: 30, sound: 'gust' }
      const stride = Math.floor(s.distance / STRIDE)
      if (stride !== strideBefore) return { over: false, sound: 'step', pitch: stride % 2 ? 0.5 : 0.56 }
      return { over: false }
    },
    score: () => Math.floor(s.distance * 100),
    live: () => formatMetres(s.distance),
    draw: (ctx, w, h) => {
      const css = getComputedStyle(ctx.canvas)
      const navy = css.getPropertyValue('--navy').trim() || '#1a2744'
      const sun = css.getPropertyValue('--sun').trim() || '#e85a2a'
      const muted = css.getPropertyValue('--navy-muted').trim() || '#5b6478'
      const ropeY = h * 0.7
      const perMetre = w / METRES_ACROSS

      // The air: a soft panel, and the gauge of how far he leans at the top.
      ctx.fillStyle = 'rgba(26, 39, 68, 0.06)'
      ctx.beginPath()
      ctx.roundRect(0, 0, w, h, 24)
      ctx.fill()
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(0, 0, w, h, 24)
      ctx.clip()
      // Far away and moving slower than the rope as he walks: clouds high up, and a row of rooftops below the rope.
      // A grey see-through enough to sit quietly on the light and the dark page alike.
      ctx.fillStyle = 'rgba(128, 128, 128, 0.16)'
      for (let k = 0; k < 4; k += 1) {
        const span = w * 1.6
        const cx = ((((k * 0.42 + 0.1) * span - s.distance * perMetre * 0.15) % span) + span) % span - w * 0.3
        const cy = h * (0.24 + (k % 2) * 0.07)
        const size = w * (0.05 + (k % 3) * 0.015)
        ctx.beginPath()
        ctx.arc(cx, cy, size, 0, Math.PI * 2)
        ctx.arc(cx + size * 0.9, cy + size * 0.2, size * 0.75, 0, Math.PI * 2)
        ctx.arc(cx - size * 0.9, cy + size * 0.25, size * 0.65, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillStyle = 'rgba(128, 128, 128, 0.13)'
      const block = w * 0.11
      const shift = (s.distance * perMetre * 0.35) % block
      for (let k = -1; k < w / block + 2; k += 1) {
        // The same building each time it comes round: its height from its number along the street.
        const n = k + Math.floor((s.distance * perMetre * 0.35) / block)
        const noise = Math.sin(n * 12.9898) * 43758.5453
        const tall = h * (0.08 + (noise - Math.floor(noise)) * 0.12)
        ctx.fillRect(k * block - shift, h - tall, block - 3, tall)
      }
      // Leaning too far: the edges of the picture redden.
      const tipping = Math.abs(s.lean) / FALL_LEAN
      if (tipping > 0.6 && !s.over) {
        const glow = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75)
        glow.addColorStop(0, 'rgba(214, 60, 60, 0)')
        glow.addColorStop(1, `rgba(214, 60, 60, ${(tipping - 0.6) * 0.9})`)
        ctx.fillStyle = glow
        ctx.fillRect(0, 0, w, h)
      }
      ctx.restore()
      const gaugeY = h * 0.12
      const gaugeR = w * 0.28
      ctx.lineCap = 'round'
      ctx.lineWidth = 8
      ctx.strokeStyle = 'rgba(128, 128, 128, 0.25)'
      ctx.beginPath()
      ctx.arc(w / 2, gaugeY + gaugeR, gaugeR, -Math.PI / 2 - FALL_LEAN, -Math.PI / 2 + FALL_LEAN)
      ctx.stroke()
      const danger = Math.min(1, Math.abs(s.lean) / FALL_LEAN)
      ctx.strokeStyle = danger > 0.65 ? sun : navy
      ctx.beginPath()
      ctx.arc(w / 2, gaugeY + gaugeR, gaugeR, -Math.PI / 2 + Math.min(0, s.lean), -Math.PI / 2 + Math.max(0, s.lean) + 0.001)
      ctx.stroke()

      // The wind: streaks drifting the way it pushes.
      if (s.wind !== 0) {
        const dir = Math.sign(s.wind)
        ctx.strokeStyle = 'rgba(91, 100, 120, 0.45)'
        ctx.lineWidth = 3
        for (let i = 0; i < 6; i += 1) {
          const y = h * (0.28 + i * 0.07)
          const run = ((s.time * 1.6 + i * 0.37) % 1) * (w + 80) - 40
          const x = dir > 0 ? run : w - run
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.lineTo(x + dir * w * 0.12, y)
          ctx.stroke()
        }
      }

      // The rope, and a mark each metre going by (a number each five).
      ctx.strokeStyle = muted
      ctx.lineWidth = 3
      // The rope dips a little under his weight.
      ctx.beginPath()
      ctx.moveTo(0, ropeY - 6)
      ctx.quadraticCurveTo(w / 2, ropeY + 6, w, ropeY - 6)
      ctx.stroke()
      ctx.fillStyle = muted
      ctx.font = `600 ${Math.round(w * 0.035)}px Pelak, sans-serif`
      ctx.textAlign = 'center'
      for (let m = Math.floor(s.distance - METRES_ACROSS / 2); m <= s.distance + METRES_ACROSS / 2; m += 1) {
        if (m < 0) continue
        const x = w / 2 + (m - s.distance) * perMetre
        ctx.lineWidth = m % 5 === 0 ? 3 : 1.5
        ctx.beginPath()
        ctx.moveTo(x, ropeY + 4)
        ctx.lineTo(x, ropeY + (m % 5 === 0 ? 18 : 10))
        ctx.stroke()
        if (m % 5 === 0) ctx.fillText(m.toLocaleString('fa-IR'), x, ropeY + 36)
      }

      // The walker: turned about his feet on the rope by how far he leans; the pole turns with him.
      const unit = h * 0.06
      const swing = Math.sin((s.distance / STRIDE) * Math.PI) * unit * 0.45
      ctx.save()
      ctx.translate(w / 2, ropeY)
      ctx.rotate(s.lean)
      ctx.strokeStyle = navy
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = unit * 0.32
      // Legs, one each side of the rope as he steps, and the body.
      ctx.beginPath()
      ctx.moveTo(swing, 0)
      ctx.lineTo(0, -unit * 1.9)
      ctx.lineTo(-swing, 0)
      ctx.moveTo(0, -unit * 1.9)
      ctx.lineTo(0, -unit * 3.9)
      ctx.stroke()
      // The pole across his hands, its ends drooping, a weight on each.
      const poleY = -unit * 3.2
      const reach = w * 0.3
      ctx.lineWidth = unit * 0.14
      ctx.strokeStyle = muted
      ctx.beginPath()
      ctx.moveTo(-reach, poleY + unit * 0.5)
      ctx.quadraticCurveTo(0, poleY - unit * 0.35, reach, poleY + unit * 0.5)
      ctx.stroke()
      ctx.fillStyle = sun
      for (const end of [-reach, reach]) {
        ctx.beginPath()
        ctx.arc(end, poleY + unit * 0.5, unit * 0.28, 0, Math.PI * 2)
        ctx.fill()
      }
      // Arms to the pole, and the head.
      ctx.strokeStyle = navy
      ctx.lineWidth = unit * 0.24
      ctx.beginPath()
      ctx.moveTo(-unit * 0.9, poleY + unit * 0.05)
      ctx.lineTo(0, -unit * 3.65)
      ctx.lineTo(unit * 0.9, poleY + unit * 0.05)
      ctx.stroke()
      ctx.fillStyle = navy
      ctx.beginPath()
      ctx.arc(0, -unit * 4.55, unit * 0.55, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    },
  }
}

/**
 * The tightrope walker (product owner, 2026-11-25): one player, just for fun. Tilt the phone left and right to keep
 * him upright as he walks (tightrope.ts is the physics); the furthest walk is kept on the member's account (cm).
 */
export default function TightropePage() {
  const [engine] = useState(tightropeEngine)
  return (
    <SoloGame
      game="tightrope"
      title="طناب‌باز"
      engine={engine}
      format={(cm) => formatMetres(cm / 100)}
      intro={{
        heading: 'نگذار طناب‌باز بیفتد',
      }}
      overHeading={() => 'طناب‌باز افتاد!'}
      label="طناب‌باز روی طناب؛ گوشی را به چپ و راست کج کن تا نیفتد"
      aspect={0.8}
    />
  )
}
