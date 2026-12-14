/**
 * The sniper's scope, drawn the same in the one-player sniper (pages/SniperPage.tsx) and the tower battle
 * (components/BattleGame.tsx).
 */

/** The scope's glass and reticle at (`cx`, `cy`), `r` across (the sniper and the tower battle share it): thick posts from the rim, fine lines in, a red dot. */
export function drawReticle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, reloading: number | null) {
  // The glass: a faint tint, darker towards the rim.
  const shade = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r)
  shade.addColorStop(0, 'rgba(0, 0, 0, 0)')
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.6)')
  ctx.fillStyle = shade
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(120, 200, 255, 0.05)'
  ctx.fill()
  // The posts and the fine lines: hairline thin towards the middle.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)'
  const inner = r * 0.42
  ctx.lineWidth = 3.2
  ctx.beginPath()
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    ctx.moveTo(cx + dx * r, cy + dy * r)
    ctx.lineTo(cx + dx * inner, cy + dy * inner)
  }
  ctx.stroke()
  ctx.lineWidth = 0.75
  ctx.beginPath()
  ctx.moveTo(cx - inner, cy)
  ctx.lineTo(cx + inner, cy)
  ctx.moveTo(cx, cy - inner)
  ctx.lineTo(cx, cy + inner)
  ctx.stroke()
  // Range marks along the fine lines.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.9)'
  for (let k = 1; k <= 4; k += 1) {
    const d = (inner / 5) * k
    for (const [dx, dy] of [
      [d, 0],
      [-d, 0],
      [0, d],
      [0, -d],
    ]) {
      ctx.beginPath()
      ctx.arc(cx + dx, cy + dy, 1.1, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.fillStyle = '#ff2a2a'
  ctx.beginPath()
  ctx.arc(cx, cy, 1.4, 0, Math.PI * 2)
  ctx.fill()
  // The tube: a heavy dark rim, a thin light edge inside it, and the glass catching the light.
  ctx.beginPath()
  ctx.arc(cx, cy, r + 4, 0, Math.PI * 2)
  ctx.lineWidth = 9
  ctx.strokeStyle = '#08090d'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2)
  ctx.lineWidth = 1.2
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.82, Math.PI * 1.08, Math.PI * 1.42)
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)'
  ctx.stroke()
  // The rifle being reloaded (`reloading`, how far along, 0 to 1): an arc along the rim filling up.
  if (reloading !== null) {
    const done = reloading
    ctx.beginPath()
    ctx.arc(cx, cy, r + 4, Math.PI * 0.62, Math.PI * 0.62 + done * Math.PI * 0.76)
    ctx.lineWidth = 4
    ctx.strokeStyle = '#f2c14e'
    ctx.stroke()
  }
}
