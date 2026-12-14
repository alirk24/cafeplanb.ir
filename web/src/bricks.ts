import type { Wall } from './holes'

/**
 * Brick walls for ball and holes (product owner, 2026-11-25), seen from above and a little from the front: the top
 * of each wall is bricks set in mortar, with the wall's face showing below it and its shadow on the grass. Walls
 * differ: each has its own way of laying the bricks (a bond) and its own clay, and every brick its own shade, the
 * odd one burnt darker. The same level always looks the same (the choices are seeded by the level and the wall).
 *
 * The walls never move, so a level's are drawn once onto a picture of their own and that picture is put on the
 * board each frame.
 */

/** The ways of laying the bricks, one per wall in turn. */
type Bond = 'running' | 'stack' | 'header' | 'basket' | 'flemish'
const BONDS: Bond[] = ['running', 'header', 'basket', 'flemish', 'stack']

/** Clays: each a base colour (hue, saturation, lightness) the bricks of one wall vary around, and its mortar. */
const CLAYS = [
  { h: 12, s: 58, l: 42, mortar: '#d9cdb8' },
  { h: 20, s: 62, l: 47, mortar: '#e2d6c0' },
  { h: 8, s: 45, l: 35, mortar: '#cfc3ad' },
  { h: 26, s: 52, l: 52, mortar: '#e6dccb' },
  { h: 4, s: 50, l: 39, mortar: '#d4c7b1' },
]

/** The same "random" numbers for the same seed: each wall's bricks come out the same every time. */
function seeded(seed: number) {
  let s = (seed * 9301 + 49297) % 233280 || 1
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

type Brick = { u: number; v: number; length: number; across: number }

/**
 * Where the bricks of a wall go, in the wall's own measure: `u` along it, `v` across it, for a wall `long` long and
 * `thick` thick (pixels). The wall is two courses wide; a brick seen from the top is about twice as long as wide.
 */
function layBricks(bond: Bond, long: number, thick: number): Brick[] {
  const course = thick / 2
  const stretcher = course * 2.1
  const bricks: Brick[] = []
  const row = (v: number, across: number, pattern: number[], offset: number) => {
    let u = -offset
    for (let k = 0; u < long; k += 1) {
      const length = pattern[k % pattern.length]
      bricks.push({ u, v, length, across })
      u += length
    }
  }
  if (bond === 'running') {
    // Each course half a brick along from the one beside it.
    row(0, course, [stretcher], 0)
    row(course, course, [stretcher], stretcher / 2)
  } else if (bond === 'stack') {
    // Bricks in straight lines both ways.
    row(0, course, [stretcher], 0)
    row(course, course, [stretcher], 0)
  } else if (bond === 'header') {
    // Every brick laid across the wall, its end showing on top.
    row(0, thick, [thick / 2.05], 0)
  } else if (bond === 'flemish') {
    // Long and short bricks taking turns along each course, the courses staggered.
    row(0, course, [stretcher, course], 0)
    row(course, course, [stretcher, course], (stretcher + course) / 2)
  } else {
    // Basket weave: squares of two bricks along the wall, then two across it, in turn.
    for (let u = 0, k = 0; u < long; u += thick, k += 1) {
      if (k % 2 === 0) {
        bricks.push({ u, v: 0, length: thick, across: course }, { u, v: course, length: thick, across: course })
      } else {
        bricks.push({ u, v: 0, length: course, across: thick }, { u: u + course, v: 0, length: course, across: thick })
      }
    }
  }
  return bricks
}

/**
 * The picture of a level's walls, `size` pixels square on the board (at `ratio` device pixels to one), to be laid
 * over the grass. Drawn in three passes (every shadow, every face, every top), so where walls meet, one wall's
 * shadow never falls on another's top.
 */
export function drawBrickWalls(walls: Wall[], level: number, size: number, ratio: number): HTMLCanvasElement {
  const picture = document.createElement('canvas')
  picture.width = Math.round(size * ratio)
  picture.height = Math.round(size * ratio)
  const ctx = picture.getContext('2d')
  if (!ctx) return picture
  ctx.scale(ratio, ratio)
  const scale = size / 2
  const at = (v: number) => (v + 1) * scale

  const placed = walls.map((wall, index) => {
    const bond = BONDS[(level + index) % BONDS.length]
    const clay = CLAYS[(level * 2 + index) % CLAYS.length]
    const x = at(wall.x1)
    const y = at(wall.y1)
    const w = (wall.x2 - wall.x1) * scale
    const h = (wall.y2 - wall.y1) * scale
    const along = w >= h
    const long = along ? w : h
    const thick = along ? h : w
    // How tall the wall's face shows below its top.
    const face = thick * 0.45
    return { index, bond, clay, x, y, w, h, along, long, thick, face }
  })

  for (const { clay, x, y, w, h, thick, face } of placed) {
    // Its shadow on the grass, soft, falling down and to the right.
    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
    ctx.shadowBlur = thick * 0.6
    ctx.shadowOffsetX = thick * 0.25
    ctx.shadowOffsetY = thick * 0.35
    ctx.fillStyle = `hsl(${clay.h} ${clay.s}% ${clay.l - 18}%)`
    ctx.beginPath()
    ctx.roundRect(x, y, w, h + face, 3)
    ctx.fill()
    ctx.restore()
  }

  for (const { index, clay, x, y, w, h, thick, face } of placed) {
    const rand = seeded(level * 101 + index * 17 + 3)
    // The face: darker bricks in courses, in the shade under the top.
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y + h, w, face)
    ctx.clip()
    ctx.fillStyle = clay.mortar
    ctx.fillRect(x, y + h, w, face)
    const faceBrick = Math.max(thick * 0.9, 8)
    for (let u = -(rand() * faceBrick); u < w; u += faceBrick) {
      ctx.fillStyle = `hsl(${clay.h + (rand() - 0.5) * 6} ${clay.s}% ${clay.l - 14 + (rand() - 0.5) * 6}%)`
      ctx.fillRect(x + u + 0.6, y + h + 0.6, faceBrick - 1.2, face - 1.2)
    }
    const shade = ctx.createLinearGradient(0, y + h, 0, y + h + face)
    shade.addColorStop(0, 'rgba(0, 0, 0, 0.35)')
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.1)')
    ctx.fillStyle = shade
    ctx.fillRect(x, y + h, w, face)
    ctx.restore()
  }

  for (const { index, bond, clay, x, y, w, h, along, long, thick } of placed) {
    const rand = seeded(level * 211 + index * 31 + 7)
    // The top: mortar, then each brick with its own shade, lit from the top left, a few specks on it.
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 2)
    ctx.clip()
    ctx.fillStyle = clay.mortar
    ctx.fillRect(x, y, w, h)
    const joint = Math.max(0.9, thick * 0.07)
    for (const brick of layBricks(bond, long, thick)) {
      const [bx, by, bw, bh] = along
        ? [x + brick.u, y + brick.v, brick.length, brick.across]
        : [x + brick.v, y + brick.u, brick.across, brick.length]
      const burnt = rand() < 0.08
      const light = clay.l + (rand() - 0.5) * 10 - (burnt ? 14 : 0)
      ctx.fillStyle = `hsl(${clay.h + (rand() - 0.5) * 8} ${clay.s + (rand() - 0.5) * 10}% ${light}%)`
      ctx.beginPath()
      ctx.roundRect(bx + joint / 2, by + joint / 2, bw - joint, bh - joint, Math.min(bw, bh) * 0.12)
      ctx.fill()
      const lit = ctx.createLinearGradient(bx, by, bx + bw, by + bh)
      lit.addColorStop(0, 'rgba(255, 235, 210, 0.22)')
      lit.addColorStop(0.5, 'rgba(255, 255, 255, 0)')
      lit.addColorStop(1, 'rgba(40, 10, 0, 0.22)')
      ctx.fillStyle = lit
      ctx.fill()
      // A few specks of grit, lighter and darker.
      for (let k = 0; k < 3; k += 1) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(255, 230, 200, 0.35)' : 'rgba(50, 15, 5, 0.35)'
        ctx.fillRect(bx + joint + rand() * (bw - joint * 2), by + joint + rand() * (bh - joint * 2), 0.9, 0.9)
      }
    }
    // The top's edge catching the light.
    ctx.strokeStyle = 'rgba(255, 240, 220, 0.35)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x + 1, y + h - 0.5)
    ctx.lineTo(x + 1, y + 0.5)
    ctx.lineTo(x + w - 1, y + 0.5)
    ctx.stroke()
    ctx.restore()
  }
  return picture
}
