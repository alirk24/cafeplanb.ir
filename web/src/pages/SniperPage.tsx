import { useState } from 'react'
import SoloGame, { type SoloEngine } from '../components/SoloGame'
import { drawReticle } from '../sniperArt'
import { playSound, say } from '../sound'
import { drawPerson } from '../figureArt'
import {
  BARREL_H,
  BARREL_W,
  CAR,
  GROUND,
  HORIZON,
  LAYERS,
  LENS,
  MAG,
  ROUND_SECONDS,
  WORLD_H,
  ZOOM,
  aimAt,
  bodyOf,
  crosshair,
  flightOf,
  moveAim,
  rangeAt,
  scopeDip,
  shoot,
  startState,
  step,
  strike,
  type Figure,
  type LayerName,
  type Pane,
  type SniperState,
} from '../sniper'

/** How far the scope moves for a finger's slide: a little less than the finger, for a steady aim. */
const FINGER = 0.55
/** How long the lens pulses and the screen shakes after a headshot, and shakes after any shot (seconds). */
const PULSE_SECONDS = 0.5
const KICK_SHAKE_SECONDS = 0.12
const fa = (n: number) => n.toLocaleString('fa-IR')

/** Each row's colours: the buildings' faces (darker and nearer, or paler with distance), and the figures. */
const ROW_LOOK: Record<LayerName, { face: [string, string]; ledge: string; figure: string; haze: number }> = {
  far: { face: ['#4b4266', '#5d5480'], ledge: '#3a3354', figure: '#2a2838', haze: 0.3 },
  mid: { face: ['#343658', '#43476e'], ledge: '#24273f', figure: '#14151d', haze: 0.12 },
  near: { face: ['#262b48', '#363b62'], ledge: '#171a2e', figure: '#0b0c12', haze: 0 },
}

/** The same "random" numbers every time, so the city looks the same each game. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

/** A number from 0 to 1 for each window (and star), always the same: whether it is lit, and in which light. */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}
const litWindow = (id: number) => hash(id) < 0.38
const warmWindow = (id: number) => hash(id + 5000) < 0.7

/** The stars, across as wide a sky as a wide screen shows: made once. */
const STARS = (() => {
  const rand = seeded(43)
  return Array.from({ length: 220 }, () => ({ x: rand() * 3.2, y: rand() * 0.6 }))
})()

/** The sky, the stars, the low sun and the hills on the horizon, as wide as the city. */
function drawSky(ctx: CanvasRenderingContext2D, width: number) {
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON + 0.05)
  sky.addColorStop(0, '#171c3d')
  sky.addColorStop(0.5, '#5b3560')
  sky.addColorStop(0.82, '#c8604a')
  sky.addColorStop(1, '#f3a15a')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, WORLD_H)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
  for (const star of STARS) if (star.x < width) ctx.fillRect(star.x, star.y, 0.0016, 0.0016)
  const sun = width * 0.68
  const glow = ctx.createRadialGradient(sun, HORIZON, 0.01, sun, HORIZON, 0.32)
  glow.addColorStop(0, 'rgba(255, 220, 150, 0.9)')
  glow.addColorStop(0.25, 'rgba(255, 180, 110, 0.35)')
  glow.addColorStop(1, 'rgba(255, 150, 90, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, HORIZON - 0.35, width, 0.5)
  ctx.beginPath()
  ctx.arc(sun, HORIZON - 0.01, 0.05, 0, Math.PI * 2)
  ctx.fillStyle = '#ffe2a8'
  ctx.fill()
  ctx.fillStyle = '#4a3456'
  ctx.beginPath()
  ctx.moveTo(0, GROUND)
  for (let x = 0; x <= width + 0.001; x += 0.02) ctx.lineTo(x, HORIZON - 0.02 + Math.sin(x * 7) * 0.02 + Math.sin(x * 17 + 1) * 0.008)
  ctx.lineTo(width, GROUND)
  ctx.fill()
  // The ground between the rows, darker nearer.
  const ground = ctx.createLinearGradient(0, HORIZON, 0, GROUND)
  ground.addColorStop(0, '#3a2f4a')
  ground.addColorStop(1, '#1d1b2b')
  ctx.fillStyle = ground
  ctx.fillRect(0, LAYERS.far.base - 0.004, width, GROUND - LAYERS.far.base + 0.004)
}

/** A window shot out: dark inside (a glow where its light was), jagged glass left at the frame, cracks from the hole. */
function drawBroken(ctx: CanvasRenderingContext2D, pane: Pane, lit: boolean, hole: { x: number; y: number }) {
  const { x, y, w, h, id } = pane
  ctx.fillStyle = '#0a0c18'
  ctx.fillRect(x, y, w, h)
  if (lit) {
    ctx.fillStyle = 'rgba(255, 200, 110, 0.22)'
    ctx.fillRect(x, y, w, h)
  }
  const corners = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
  ctx.fillStyle = 'rgba(190, 225, 255, 0.45)'
  corners.forEach(([cx, cy], k) => {
    const reach = 0.35 + ((id * 7 + k * 3) % 5) * 0.08
    const [nx, ny] = corners[(k + 1) % 4]
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + (nx - cx) * 0.55, cy + (ny - cy) * 0.55)
    ctx.lineTo(cx + (hole.x - cx) * reach, cy + (hole.y - cy) * reach)
    ctx.closePath()
    ctx.fill()
  })
  ctx.strokeStyle = 'rgba(220, 240, 255, 0.6)'
  ctx.lineWidth = 0.0005 * (w / 0.014)
  ctx.beginPath()
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2 + id
    ctx.moveTo(hole.x, hole.y)
    ctx.lineTo(Math.max(x, Math.min(x + w, hole.x + Math.cos(a) * w)), Math.max(y, Math.min(y + h, hole.y + Math.sin(a) * w)))
  }
  ctx.stroke()
}

/** A fuel barrel: red, banded, a warning mark, sized for how far off. */
function drawBarrel(ctx: CanvasRenderingContext2D, x: number, y: number, k: number) {
  const w = BARREL_W * k
  const h = BARREL_H * k
  const body = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
  body.addColorStop(0, '#7d1212')
  body.addColorStop(0.4, '#d63a2a')
  body.addColorStop(1, '#6a0f0f')
  ctx.fillStyle = body
  ctx.fillRect(x - w / 2, y - h, w, h)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
  ctx.fillRect(x - w / 2, y - h * 0.72, w, h * 0.06)
  ctx.fillRect(x - w / 2, y - h * 0.3, w, h * 0.06)
  ctx.fillStyle = '#f2c14e'
  ctx.beginPath()
  ctx.moveTo(x, y - h * 0.64)
  ctx.lineTo(x + w * 0.22, y - h * 0.38)
  ctx.lineTo(x - w * 0.22, y - h * 0.38)
  ctx.closePath()
  ctx.fill()
}

/** One person, sized for how far off they are: walking, standing, running, or fallen (figureArt.ts draws them). */
function drawFigure(ctx: CanvasRenderingContext2D, s: SniperState, f: Figure) {
  const body = bodyOf(f, s.city)
  if (!f.look) return
  drawPerson(ctx, body.feet.x, body.feet.y, body.size, f.look, {
    mode: f.dead ? 'stand' : f.mode,
    phase: f.stride,
    time: s.time + f.id,
    facing: f.dir,
    view: 'side',
    dead: f.dead ? { age: s.time - f.dead.at, fall: f.dead.fall, headless: f.dead.kind === 'head' } : undefined,
  })
}

/** A scorch left by an explosion: a dark blur on what it stood on. */
function drawScorch(ctx: CanvasRenderingContext2D, scorch: { x: number; y: number; r: number }) {
  const glow = ctx.createRadialGradient(scorch.x, scorch.y, 0, scorch.x, scorch.y, scorch.r)
  glow.addColorStop(0, 'rgba(10, 8, 8, 0.8)')
  glow.addColorStop(1, 'rgba(10, 8, 8, 0)')
  ctx.fillStyle = glow
  ctx.beginPath()
  ctx.ellipse(scorch.x, scorch.y, scorch.r, scorch.r * 0.35, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** One row of buildings with everything on it: faces, windows, holes, balconies, barrels, the figures, stains. */
function drawRow(ctx: CanvasRenderingContext2D, s: SniperState, layer: LayerName) {
  const look = ROW_LOOK[layer]
  const row = LAYERS[layer]
  const city = s.city
  for (const b of city.buildings) {
    if (b.layer !== layer) continue
    const face = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0)
    face.addColorStop(0, look.face[0])
    face.addColorStop(1, look.face[1])
    ctx.fillStyle = face
    ctx.fillRect(b.x, b.top, b.w, b.base - b.top)
    ctx.fillStyle = 'rgba(255, 170, 110, 0.16)'
    ctx.fillRect(b.x + b.w - 0.004 * b.k, b.top, 0.004 * b.k, b.base - b.top)
    ctx.fillStyle = look.ledge
    ctx.fillRect(b.x - 0.004 * b.k, b.top - 0.006 * b.k, b.w + 0.008 * b.k, 0.008 * b.k)
  }
  for (const pane of city.windows) {
    if (city.buildings[pane.building].layer !== layer) continue
    const lit = litWindow(pane.id)
    const hole = s.broken[pane.id]
    if (hole) {
      drawBroken(ctx, pane, lit, hole)
      continue
    }
    ctx.fillStyle = lit ? (warmWindow(pane.id) ? '#ffd27a' : '#bfe3ff') : '#1d2140'
    ctx.fillRect(pane.x, pane.y, pane.w, pane.h)
    ctx.fillStyle = lit ? 'rgba(0, 0, 0, 0.18)' : 'rgba(255, 255, 255, 0.05)'
    ctx.fillRect(pane.x + pane.w / 2 - 0.0005 * row.k, pane.y, 0.001 * row.k, pane.h)
  }
  // Bullet holes: a dark hole, a pale ring of broken plaster, a few cracks; smaller further off.
  for (const hole of s.holes) {
    if (Math.abs(hole.k - row.k) > 0.01) continue
    const k = hole.k
    ctx.beginPath()
    ctx.arc(hole.x, hole.y, 0.0026 * k, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(190, 180, 165, 0.35)'
    ctx.fill()
    ctx.beginPath()
    ctx.arc(hole.x, hole.y, 0.0013 * k, 0, Math.PI * 2)
    ctx.fillStyle = '#07070b'
    ctx.fill()
    ctx.strokeStyle = 'rgba(10, 10, 15, 0.6)'
    ctx.lineWidth = 0.0004 * k
    ctx.beginPath()
    for (let n = 0; n < 4; n += 1) {
      const a = n * 1.7 + hole.x * 40
      ctx.moveTo(hole.x + Math.cos(a) * 0.0018 * k, hole.y + Math.sin(a) * 0.0018 * k)
      ctx.lineTo(hole.x + Math.cos(a) * 0.0045 * k, hole.y + Math.sin(a) * 0.0045 * k)
    }
    ctx.stroke()
  }
  // Roof things on a few: an aerial, a water tank.
  for (const b of city.buildings) {
    if (b.layer !== layer || b.id % 3 !== 0) continue
    ctx.strokeStyle = look.ledge
    ctx.lineWidth = 0.0025 * b.k
    ctx.beginPath()
    ctx.moveTo(b.x + b.w * 0.25, b.top)
    ctx.lineTo(b.x + b.w * 0.25, b.top - 0.08 * b.k)
    ctx.moveTo(b.x + b.w * 0.25 - 0.014 * b.k, b.top - 0.06 * b.k)
    ctx.lineTo(b.x + b.w * 0.25 + 0.014 * b.k, b.top - 0.06 * b.k)
    ctx.stroke()
  }
  for (const b of s.barrels) if (b.layer === layer && !b.blown) drawBarrel(ctx, b.x, b.y, b.k)
  for (const scorch of s.scorches) if (scorch.layer === layer) drawScorch(ctx, scorch)
  // Blood stains on this row's roofs and balconies.
  ctx.fillStyle = 'rgba(140, 10, 18, 0.85)'
  for (const splat of s.splats) {
    const way = city.walkways.find((w) => Math.abs(w.y - splat.y) < 1e-9 && splat.x >= w.x1 - 0.02 && splat.x <= w.x2 + 0.02)
    if (way?.layer !== layer) continue
    ctx.beginPath()
    ctx.ellipse(splat.x, splat.y, splat.r * 1.6, splat.r * 0.45, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const f of s.figures) if (city.walkways[f.way].layer === layer) drawFigure(ctx, s, f)
  // Balconies after their people: the railing in front of the legs.
  for (const b of city.balconies) {
    if (b.layer !== layer) continue
    const k = b.k
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
    ctx.fillRect(b.x1, b.y + 0.006 * k, b.x2 - b.x1, 0.012 * k)
    ctx.fillStyle = look.ledge
    ctx.fillRect(b.x1 - 0.004 * k, b.y, b.x2 - b.x1 + 0.008 * k, 0.007 * k)
    ctx.strokeStyle = look.ledge
    ctx.lineWidth = 0.0016 * k
    ctx.beginPath()
    ctx.moveTo(b.x1 - 0.004 * k, b.y - 0.022 * k)
    ctx.lineTo(b.x2 + 0.004 * k, b.y - 0.022 * k)
    for (let x = b.x1; x <= b.x2 + 1e-9; x += 0.014 * k) {
      ctx.moveTo(x, b.y)
      ctx.lineTo(x, b.y - 0.022 * k)
    }
    ctx.stroke()
  }
  // The air between: the further rows a little lost in the evening haze.
  if (look.haze) {
    ctx.fillStyle = `rgba(150, 100, 130, ${look.haze})`
    for (const b of city.buildings) if (b.layer === layer) ctx.fillRect(b.x, b.top - 0.01 * b.k, b.w, b.base - b.top + 0.01 * b.k)
  }
}

/** A car parked on the street (facing left when `flip`): burnt black once blown. */
function drawCar(ctx: CanvasRenderingContext2D, car: { x: number; flip: boolean }, blown: boolean) {
  const { w, h } = CAR
  const x = car.x
  const y = GROUND
  // Its shape drawn facing right, turned round for a car parked the other way.
  ctx.save()
  if (car.flip) {
    ctx.translate(x * 2 + w, 0)
    ctx.scale(-1, 1)
  }
  ctx.fillStyle = blown ? '#151313' : '#2f6fa8'
  ctx.beginPath()
  ctx.roundRect(x, y - h * 0.62, w, h * 0.45, h * 0.12)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(x + w * 0.22, y - h * 0.6)
  ctx.lineTo(x + w * 0.32, y - h)
  ctx.lineTo(x + w * 0.7, y - h)
  ctx.lineTo(x + w * 0.82, y - h * 0.6)
  ctx.closePath()
  ctx.fill()
  if (!blown) {
    ctx.fillStyle = '#a9c8e8'
    ctx.beginPath()
    ctx.moveTo(x + w * 0.27, y - h * 0.62)
    ctx.lineTo(x + w * 0.34, y - h * 0.92)
    ctx.lineTo(x + w * 0.49, y - h * 0.92)
    ctx.lineTo(x + w * 0.49, y - h * 0.62)
    ctx.closePath()
    ctx.moveTo(x + w * 0.52, y - h * 0.62)
    ctx.lineTo(x + w * 0.52, y - h * 0.92)
    ctx.lineTo(x + w * 0.68, y - h * 0.92)
    ctx.lineTo(x + w * 0.77, y - h * 0.62)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#ff4a3a'
    ctx.fillRect(x, y - h * 0.55, w * 0.03, h * 0.12)
    ctx.fillStyle = '#1b1b1b'
    ctx.beginPath()
    ctx.arc(x + CAR.tank.from + CAR.tank.w / 2, y - CAR.tank.h / 2 - 0.008, 0.0035, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#0b0b0e'
  for (const wx of [x + w * 0.2, x + w * 0.8]) {
    ctx.beginPath()
    ctx.arc(wx, y - h * 0.15, h * 0.17, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** The street: a pavement, the road, lamps with their light, the cars, a barrel, the people on it. */
function drawStreet(ctx: CanvasRenderingContext2D, s: SniperState) {
  const width = s.city.width
  ctx.fillStyle = '#585566'
  ctx.fillRect(0, GROUND, width, 0.012)
  ctx.fillStyle = '#1c1d2a'
  ctx.fillRect(0, GROUND + 0.012, width, WORLD_H - GROUND)
  ctx.fillStyle = 'rgba(255, 220, 150, 0.5)'
  for (let x = 0.05; x < width; x += 0.12) ctx.fillRect(x, GROUND + 0.085, 0.05, 0.004)
  ctx.fillStyle = '#3a3846'
  ctx.fillRect(0, WORLD_H - 0.03, width, 0.03)
  for (let block = 0; block < width; block += 1) for (const x of [block + 0.12, block + 0.47, block + 0.82].filter((x) => x < width)) {
    const light = ctx.createRadialGradient(x, GROUND - 0.09, 0.002, x, GROUND - 0.02, 0.09)
    light.addColorStop(0, 'rgba(255, 220, 150, 0.45)')
    light.addColorStop(1, 'rgba(255, 220, 150, 0)')
    ctx.fillStyle = light
    ctx.fillRect(x - 0.1, GROUND - 0.12, 0.2, 0.14)
    ctx.fillStyle = '#111324'
    ctx.fillRect(x - 0.0015, GROUND - 0.09, 0.003, 0.09)
    ctx.fillStyle = '#ffe1a0'
    ctx.fillRect(x - 0.006, GROUND - 0.093, 0.012, 0.004)
  }
  // Scorch marks where things blew up on the street.
  for (const scorch of s.scorches) if (scorch.layer === 'street') drawScorch(ctx, scorch)
  // The cars: a body, a cabin with its windows, wheels, a tail light, the tank's cap at the back; burnt black once blown.
  s.city.cars.forEach((car, n) => drawCar(ctx, car, s.cars[n].blown))
  for (const b of s.barrels) if (b.layer === 'street' && !b.blown) drawBarrel(ctx, b.x, b.y, b.k)
  ctx.fillStyle = 'rgba(140, 10, 18, 0.85)'
  for (const splat of s.splats) {
    if (Math.abs(splat.y - GROUND) > 1e-9) continue
    ctx.beginPath()
    ctx.ellipse(splat.x, splat.y, splat.r * 1.6, splat.r * 0.45, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  for (const f of s.figures) if (s.city.walkways[f.way].layer === 'street') drawFigure(ctx, s, f)
}

/** Everything in the world, at the world's own measure: back to front, then what flies, flashes and burns in front. */
function drawWorld(ctx: CanvasRenderingContext2D, s: SniperState) {
  drawSky(ctx, s.city.width)
  drawRow(ctx, s, 'far')
  drawRow(ctx, s, 'mid')
  drawRow(ctx, s, 'near')
  drawStreet(ctx, s)
  for (const p of s.particles) {
    if (p.kind === 'mist') ctx.globalAlpha = Math.min(0.45, p.life)
    else if (p.kind === 'smoke') ctx.globalAlpha = Math.min(0.55, p.life * 0.4)
    else if (p.kind === 'fire') ctx.globalAlpha = Math.min(0.9, p.life * 1.5)
    else ctx.globalAlpha = Math.min(1, p.life * 2)
    ctx.fillStyle =
      p.kind === 'dust'
        ? '#cdbfa6'
        : p.kind === 'mist'
          ? '#a50d18'
          : p.kind === 'glass'
            ? 'rgba(210, 235, 255, 0.9)'
            : p.kind === 'spark'
              ? '#ffe680'
              : p.kind === 'fire'
                ? p.life > 0.6
                  ? '#ffd36a'
                  : '#ff7a2a'
                : p.kind === 'smoke'
                  ? '#2c2a2e'
                  : p.kind === 'debris'
                    ? '#2b2522'
                    : '#c0141e'
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  // Explosions: a white-hot flash and a ring of shock running out.
  for (const blast of s.blasts) {
    const age = (s.time - blast.at) / 0.6
    const flash = ctx.createRadialGradient(blast.x, blast.y, 0, blast.x, blast.y, blast.r * (0.6 + age * 1.2))
    flash.addColorStop(0, `rgba(255, 250, 220, ${0.95 * (1 - age)})`)
    flash.addColorStop(0.4, `rgba(255, 170, 60, ${0.7 * (1 - age)})`)
    flash.addColorStop(1, 'rgba(255, 90, 30, 0)')
    ctx.fillStyle = flash
    ctx.beginPath()
    ctx.arc(blast.x, blast.y, blast.r * (0.6 + age * 1.2), 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = `rgba(255, 240, 210, ${0.5 * (1 - age)})`
    ctx.lineWidth = blast.r * 0.06
    ctx.beginPath()
    ctx.arc(blast.x, blast.y, blast.r * (0.4 + age * 2.2), 0, Math.PI * 2)
    ctx.stroke()
  }
  // Each bullet's tracer: a sharp yellow streak running along its path (from below, through the aim, dropping into
  // what it strikes), its tail fading; the whole streak fading once it has struck.
  for (const b of s.bullets) {
    const span = Math.max(0.01, b.landAt - b.firedAt)
    const run = Math.min(1, (s.time - b.firedAt) / span)
    const fade = b.done ? Math.max(0, 1 - (s.time - b.landAt) / 0.35) : 1
    const at = (t: number) => ({
      x: (1 - t) ** 2 * b.from.x + 2 * (1 - t) * t * b.aim.x + t * t * b.impact.point.x,
      y: (1 - t) ** 2 * b.from.y + 2 * (1 - t) * t * b.aim.y + t * t * b.impact.point.y,
    })
    const tail = Math.max(0, run - 0.4)
    ctx.lineCap = 'round'
    for (const [width, colour] of [
      [0.006, `rgba(255, 210, 60, ${0.25 * fade})`],
      [0.0022, `rgba(255, 225, 90, ${0.8 * fade})`],
      [0.0008, `rgba(255, 252, 220, ${fade})`],
    ] as const) {
      ctx.strokeStyle = colour
      ctx.lineWidth = width
      ctx.beginPath()
      for (let n = 0; n <= 14; n += 1) {
        const p = at(tail + ((run - tail) * n) / 14)
        if (n === 0) ctx.moveTo(p.x, p.y)
        else ctx.lineTo(p.x, p.y)
      }
      ctx.stroke()
    }
  }
}

/** The rounds left in the magazine, at the lower left: brass for each, the spent ones only outlined. */
function drawAmmo(ctx: CanvasRenderingContext2D, h: number, s: SniperState) {
  const x0 = 12
  const y0 = h - 30
  for (let n = 0; n < MAG; n += 1) {
    const full = n < s.ammo
    ctx.beginPath()
    ctx.roundRect(x0 + n * 9, y0, 6, 18, [3, 3, 1, 1])
    if (full) {
      const brass = ctx.createLinearGradient(x0 + n * 9, 0, x0 + n * 9 + 6, 0)
      brass.addColorStop(0, '#f6d27a')
      brass.addColorStop(1, '#a8781e')
      ctx.fillStyle = brass
      ctx.fill()
    } else {
      ctx.strokeStyle = 'rgba(255, 240, 210, 0.35)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }
  if (s.weapon.phase === 'mag') {
    ctx.fillStyle = '#ffe28a'
    ctx.font = '800 13px Pelak, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'bottom'
    ctx.direction = 'rtl'
    ctx.fillText('خشاب عوض می‌شود…', x0, y0 - 6)
  }
}

/** The game for the shell: sniper.ts's game, the city drawn twice (as it is, and magnified in the scope). */
/**
 * The game for the shell, in a city `width` wide (1: a phone held upright): sniper.ts's game, the city drawn twice
 * (as it is, and magnified in the scope).
 */
function sniperEngine(width: number): SoloEngine {
  let s = startState(Math.random, width)
  let finger: { x: number; y: number } | null = null
  const jitter = () => Math.random() - 0.5
  /** What the trigger does: the shot, its crack, the bullet heard on its way for as long as it flies. */
  const fire = () => {
    const result = shoot(s)
    if (result === 'empty') return
    playSound('snipe')
    const flight = flightOf(strike(s, crosshair(s)).dist)
    window.setTimeout(() => playSound('flyby', flight), 40)
    navigator.vibrate?.(20)
  }
  return {
    reset: () => {
      s = startState(Math.random, width)
      finger = null
      // On the development server only, the round for a test to look at (never in the app people get).
      if (import.meta.env.DEV) (window as unknown as { sniperRound?: SniperState }).sniperRound = s
    },
    frame: (dt) => {
      for (const event of step(s, dt)) {
        if (event.type === 'bolt') playSound('bolt')
        else if (event.type === 'mag-out') playSound('mag-out')
        else if (event.type === 'mag-in') playSound('mag-in')
        else if (event.type === 'impact') {
          const kind = event.impact.kind
          if (kind === 'head') {
            playSound('headshot')
            say('Headshot!')
            navigator.vibrate?.([30, 40, 60])
          } else if (kind === 'body') {
            playSound('hit')
            navigator.vibrate?.(35)
          } else if (kind === 'barrel' || kind === 'car') {
            playSound('boom')
            navigator.vibrate?.([80, 40, 160])
          } else if (kind === 'wall') {
            playSound('thunk')
            playSound('burst')
          } else if (kind === 'glass') {
            playSound('glass')
            navigator.vibrate?.(15)
          } else if (kind === 'metal') playSound('metal')
          else if (kind === 'ground') playSound('ricochet')
        }
      }
      return { over: s.over }
    },
    score: () => s.score,
    live: () => `${fa(Math.ceil(ROUND_SECONDS - s.time))} ثانیه  ${fa(s.score)} امتیاز`,
    pointer: (kind, x, y, _width, height, mouse) => {
      const unit = height / WORLD_H
      // A mouse: the crosshair is where it points, and a click fires.
      if (mouse) {
        aimAt(s, x / unit, y / unit)
        if (kind === 'down') fire()
        return
      }
      // A finger: sliding moves the scope a little less than the finger; the button fires.
      if (kind === 'up') {
        finger = null
        return
      }
      if (kind === 'move' && finger) moveAim(s, ((x - finger.x) / unit) * FINGER, ((y - finger.y) / unit) * FINGER)
      finger = { x, y }
    },
    action: {
      label: 'شلیک',
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="12" cy="12" r="7.5" />
          <path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6" />
          <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      ),
      press: fire,
    },
    draw: (ctx, w, h) => {
      // The world's unit in pixels: the picture is WORLD_H units tall, however wide.
      const k = h / WORLD_H
      const headshotAge = s.time - s.headshotAt
      const shotAge = s.time - s.shotAt
      const shake =
        headshotAge < PULSE_SECONDS
          ? k * 0.018 * (1 - headshotAge / PULSE_SECONDS)
          : s.blasts.some((b) => s.time - b.at < 0.3 && b.r > 0.02)
            ? k * 0.02
            : shotAge < KICK_SHAKE_SECONDS
              ? k * 0.006
              : 0
      ctx.save()
      ctx.translate(jitter() * shake, jitter() * shake)
      ctx.save()
      ctx.scale(k, k)
      drawWorld(ctx, s)
      ctx.restore()

      // The scope, always up to the eye; it dips and comes back up while the bolt is worked or a magazine changed.
      const pulse = headshotAge < PULSE_SECONDS ? Math.sin((headshotAge / PULSE_SECONDS) * Math.PI) : 0
      const held = crosshair(s)
      const aim = { x: held.x, y: held.y + scopeDip(s) }
      const cx = aim.x * k
      const cy = aim.y * k
      const r = LENS * k * (1 + pulse * 0.08)
      {
        ctx.fillStyle = 'rgba(4, 6, 14, 0.58)'
        ctx.beginPath()
        ctx.rect(-w, -h, w * 3, h * 3)
        ctx.arc(cx, cy, r, 0, Math.PI * 2, true)
        ctx.fill()
        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.clip()
        ctx.translate(cx, cy)
        ctx.scale(k * ZOOM, k * ZOOM)
        ctx.translate(-aim.x, -aim.y)
        drawWorld(ctx, s)
        ctx.restore()
        if (pulse > 0) {
          ctx.fillStyle = `rgba(200, 20, 30, ${0.2 * pulse})`
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.fill()
        }
        drawReticle(ctx, cx, cy, r, null)
        // The rangefinder: how far off the thing under the crosshair is.
        const range = rangeAt(s, aim)
        ctx.fillStyle = 'rgba(255, 80, 60, 0.95)'
        ctx.font = `800 ${Math.round(k * 0.032)}px Pelak, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.direction = 'rtl'
        ctx.fillText(range ? `${fa(range)} متر` : '—', cx, cy + r * 0.72)
        if (pulse > 0) {
          ctx.beginPath()
          ctx.arc(cx, cy, r + 10, 0, Math.PI * 2)
          ctx.lineWidth = 10 * pulse + 2
          ctx.strokeStyle = `rgba(230, 30, 40, ${0.7 * pulse})`
          ctx.stroke()
        }
      }
      ctx.restore()
      drawAmmo(ctx, h, s)

      // The words: points over the figure, and "headshot!" or "boom!" across the top.
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.direction = 'rtl'
      for (const word of s.words) {
        const age = s.time - word.at
        const fade = Math.max(0, Math.min(1, (1.4 - age) * 2.5))
        if (word.big) {
          const pop = 1 + Math.max(0, 1 - age / 0.15) * 0.7
          const size = Math.round(k * 0.12 * pop)
          ctx.save()
          ctx.globalAlpha = fade
          ctx.translate(w / 2, h * 0.14)
          ctx.rotate(-0.06)
          ctx.font = `900 ${size}px Pelak, sans-serif`
          ctx.lineWidth = Math.max(4, size * 0.12)
          ctx.strokeStyle = '#fffaf0'
          ctx.strokeText(word.text, 0, 0)
          const red = ctx.createLinearGradient(0, -size / 2, 0, size / 2)
          const blast = word.text.startsWith('انفجار')
          red.addColorStop(0, blast ? '#ffb347' : '#ff5a4a')
          red.addColorStop(1, blast ? '#d4500f' : '#a50d14')
          ctx.fillStyle = red
          ctx.fillText(word.text, 0, 0)
          ctx.restore()
          continue
        }
        const wx = word.x * k
        const wy = (word.y - age * 0.03) * k
        const inLens = Math.hypot(wx - cx, wy - cy) < r
        const x = inLens ? cx + (wx - cx) * ZOOM : wx
        const y = inLens ? cy + (wy - cy) * ZOOM : wy
        ctx.globalAlpha = fade
        ctx.direction = 'ltr'
        ctx.font = `900 ${Math.round(k * (inLens ? 0.06 : 0.04))}px Pelak, sans-serif`
        ctx.lineWidth = 4
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)'
        ctx.strokeText(word.text, x, y)
        ctx.fillStyle = '#ffe28a'
        ctx.fillText(word.text, x, y)
        ctx.globalAlpha = 1
      }
    },
  }
}

/**
 * The sniper (product owner, 2026-11-25): one player, a minute a round. A finger slides the scope over a city with
 * depth and "fire" shoots: a tracer, a drop over a long way, a headshot that bursts the head and is called out, walls
 * that keep their holes, windows that shatter, barrels and a car that blow up; the bolt between shots and a new
 * magazine every seven (sniper.ts is the game). The most points are kept on the member's account.
 */
/** A computer's wide screen (product owner, 2026-11-25): there the game is played held sideways, the city wide. */
const wideScreen = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 900px) and (min-aspect-ratio: 4/3)').matches
/** The picture's shape, width over height: 16 by 9 on a wide screen, 9 by 16 (a phone held upright) otherwise. */
const WIDE = 16 / 9

export default function SniperPage() {
  const [wide] = useState(wideScreen)
  const [engine] = useState(() => sniperEngine(wide ? WORLD_H * WIDE : 1))
  return (
    <SoloGame
      game="sniper"
      title="تک‌تیرانداز"
      engine={engine}
      format={(points) => `${fa(points)} امتیاز`}
      intro={{
        heading: 'آدمک‌ها را با دوربین بزن',
      }}
      overHeading={() => 'وقت تمام شد!'}
      label="شهر در غروب از دوربین تک‌تیرانداز، با ساختمان‌هایی نزدیک و دور؛ آدمک‌ها روی بام‌ها، بالکن‌ها و خیابان"
      aspect={wide ? WIDE : 1 / WORLD_H}
      controls="touch"
      className="sniper"
    />
  )
}
