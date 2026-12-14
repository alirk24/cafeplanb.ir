/**
 * Sniper (product owner, 2026-11-25): one player. Small stick figures walk about a city at dusk, on its roofs, its
 * balconies and the street, each its own way. The city has depth: a near row of buildings, a middle row and a far
 * row, each further off (smaller, and further for a bullet). The player slides a sniper's scope over it and fires.
 *
 * The city is as wide as the screen shows: a phone held upright shows one block of it; a computer's wide screen
 * (product owner, 2026-11-25: shooting held sideways on a computer) shows three, every other one mirrored.
 *
 * A shot: the bullet flies (a tracer marks its path, longer to the far row), drops a little over a long way (so a
 * far shot is aimed a hair high), and strikes the first thing in its path: a head (a headshot, 3 points, more in a
 * row and further off), a body (1 point), a window (it shatters), a wall (the bullet bursts on it and leaves its
 * hole), a fuel barrel or a car's tank (it explodes, taking those near with it), the street, or nothing. After each
 * shot the bolt is worked, the scope dipping and coming back up (product owner, 2026-11-25: never off the scope);
 * seven rounds to a magazine, then a new one. The scope drifts a little with the breath. A round is a minute.
 *
 * This file is the game itself, without drawing, so it can be tested. The world is measured in units where the
 * picture is WORLD_H tall: x from 0 to the city's width, y from 0 (the top) to WORLD_H.
 */

import { HEAD_RATIO, HIP_RATIO, lookFor, type Look } from './figureArt.ts'

export type Vec = { x: number; y: number }

export const WORLD_H = 1.78
export const ROUND_SECONDS = 60
/** How many times the scope magnifies, and its radius on the screen (screen widths). */
export const ZOOM = 3.2
export const LENS = 0.3
/** A figure's height and head's radius, as seen at the nearest row (further off, smaller). */
export const FIGURE = 0.05
export const HEAD = 0.0062
/** How many figures are about at once. */
export const CROWD = 8
/** Rounds in a magazine. */
export const MAG = 7
/** The street's level, and the horizon the rows recede towards. */
export const GROUND = 1.6
export const HORIZON = 1.3

/** The bullet: its speed (metres a second), and how far it has dropped (screen widths) after 600 metres. */
const BULLET_SPEED = 1400
const DROP_AT_600 = 0.012
export const dropAt = (metres: number) => DROP_AT_600 * (metres / 600) ** 2
export const flightOf = (metres: number) => metres / BULLET_SPEED

/** The rifle between shots (seconds): watching the hit, then the bolt, or a new magazine. */
const SEE_HIT = 0.3
export const BOLT = 0.85
export const MAG_CHANGE = 2
/** How far the scope dips while the bolt is worked, and while a magazine is changed (world units). */
const BOLT_DIP = 0.06
const MAG_DIP = 0.2

const POINTS_HEAD = 3
const POINTS_BODY = 1
const DEAD_SECONDS = 4
const PANIC_SECONDS = 2.5
const PANIC_REACH = 0.35

export type LayerName = 'far' | 'mid' | 'near'
/** The rows of buildings: how much smaller each is seen (`k`), how far off (metres), and where its ground is. */
export const LAYERS: Record<LayerName, { k: number; dist: number; base: number }> = {
  far: { k: 0.55, dist: 520, base: HORIZON + (GROUND - HORIZON) * 0.25 },
  mid: { k: 0.76, dist: 300, base: HORIZON + (GROUND - HORIZON) * 0.6 },
  near: { k: 1, dist: 170, base: GROUND },
}
/** The street, in front of everything. */
export const STREET_DIST = 140

/** The buildings: where each starts and how wide, how tall (as seen), and which row it is in. */
const BUILDING_SPECS: { x: number; w: number; h: number; layer: LayerName }[] = [
  { x: 0, w: 0.12, h: 0.42, layer: 'far' },
  { x: 0.13, w: 0.1, h: 0.55, layer: 'far' },
  { x: 0.29, w: 0.12, h: 0.38, layer: 'far' },
  { x: 0.44, w: 0.09, h: 0.62, layer: 'far' },
  { x: 0.6, w: 0.13, h: 0.45, layer: 'far' },
  { x: 0.76, w: 0.1, h: 0.58, layer: 'far' },
  { x: 0.88, w: 0.12, h: 0.4, layer: 'far' },
  { x: 0.08, w: 0.17, h: 0.62, layer: 'mid' },
  { x: 0.36, w: 0.2, h: 0.82, layer: 'mid' },
  { x: 0.62, w: 0.16, h: 0.58, layer: 'mid' },
  { x: 0, w: 0.22, h: 0.6, layer: 'near' },
  { x: 0.8, w: 0.2, h: 0.7, layer: 'near' },
]
export type Building = { id: number; x: number; w: number; top: number; base: number; k: number; dist: number; layer: LayerName }
export type Walkway = { x1: number; x2: number; y: number; k: number; dist: number; layer: LayerName | 'street'; balcony: boolean }
export type Pane = { id: number; x: number; y: number; w: number; h: number; building: number }

/** Balconies on the block's near and middle buildings (by their place in BUILDING_SPECS). */
const BALCONY_SPECS = [
  { building: 10, x1: 0.03, x2: 0.19, y: 1.3 },
  { building: 11, x1: 0.82, x2: 0.97, y: 1.18 },
  { building: 8, x1: 0.38, x2: 0.54, y: 1.0 },
  { building: 7, x1: 0.1, x2: 0.23, y: 1.2 },
  { building: 9, x1: 0.64, x2: 0.76, y: 1.25 },
]
/** Fuel barrels on some of the block's roofs and on its street; one car parked on its street. */
const BARREL_SPECS: { building: number | 'street'; x: number }[] = [
  { building: 10, x: 0.16 },
  { building: 8, x: 0.42 },
  { building: 2, x: 0.33 },
  { building: 'street', x: 0.3 },
  { building: 11, x: 0.86 },
]
export const BARREL_W = 0.016
export const BARREL_H = 0.024
/** A car: its size, and where its tank is from its back end. */
export const CAR = { w: 0.13, h: 0.045, tank: { from: 0.005, w: 0.018, h: 0.012 } }

/** The city as wide as `width`: its buildings, balconies, walkways (the street last), windows, barrels and cars. */
export function makeCity(width = 1) {
  const buildings: Building[] = []
  const balconies: { building: number; x1: number; x2: number; y: number; k: number; dist: number; layer: LayerName }[] = []
  const barrels: { building: number | 'street'; x: number }[] = []
  const cars: { x: number; flip: boolean }[] = []
  for (let block = 0; block < Math.ceil(width); block += 1) {
    // Every other block mirrored, so the city does not repeat itself exactly.
    const mirror = block % 2 === 1
    const at = (x: number, w = 0) => block + (mirror ? 1 - x - w : x)
    const first = buildings.length
    BUILDING_SPECS.forEach((b) => {
      const x = at(b.x, b.w)
      if (x >= width) return
      const row = LAYERS[b.layer]
      buildings.push({ id: buildings.length, x, w: Math.min(b.w, width - x), top: row.base - b.h, base: row.base, k: row.k, dist: row.dist, layer: b.layer })
    })
    const index = (spec: number) => buildings.findIndex((b, i) => i >= first && b.x === at(BUILDING_SPECS[spec].x, BUILDING_SPECS[spec].w))
    for (const b of BALCONY_SPECS) {
      const building = index(b.building)
      if (building < 0) continue
      const x1 = at(b.x2)
      const x2 = at(b.x1)
      balconies.push({ building, x1: Math.min(x1, x2), x2: Math.min(Math.max(x1, x2), width), y: b.y, k: buildings[building].k, dist: buildings[building].dist, layer: buildings[building].layer })
    }
    for (const b of BARREL_SPECS) {
      const x = at(b.x)
      if (x >= width - 0.02) continue
      if (b.building === 'street') barrels.push({ building: 'street', x })
      else if (index(b.building) >= 0) barrels.push({ building: index(b.building), x })
    }
    const carX = at(0.5, CAR.w)
    if (carX + CAR.w < width) cars.push({ x: carX, flip: mirror })
  }
  const walkways: Walkway[] = [
    ...buildings.map((b) => ({ x1: b.x + 0.012 * b.k, x2: b.x + b.w - 0.012 * b.k, y: b.top, k: b.k, dist: b.dist, layer: b.layer, balcony: false })),
    ...balconies.map((b) => ({ x1: b.x1 + 0.01, x2: b.x2 - 0.01, y: b.y, k: b.k, dist: b.dist, layer: b.layer, balcony: true })),
    { x1: 0.02, x2: width - 0.02, y: GROUND, k: 1, dist: STREET_DIST, layer: 'street', balcony: false },
  ]
  const windows: Pane[] = []
  for (const b of buildings) {
    for (let y = b.top + 0.025 * b.k; y < b.base - 0.05 * b.k; y += 0.042 * b.k) {
      for (let x = b.x + 0.014 * b.k; x < b.x + b.w - 0.02 * b.k; x += 0.03 * b.k) {
        windows.push({ id: windows.length, x, y, w: WINDOW_W * b.k, h: WINDOW_H * b.k, building: b.id })
      }
    }
  }
  const barrelSpots = barrels.map((b) => {
    const way = b.building === 'street' ? walkways.length - 1 : b.building
    return { x: b.x, way }
  })
  return {
    width,
    buildings,
    balconies,
    walkways,
    windows,
    barrelSpots,
    cars,
    firstBalcony: buildings.length,
    street: walkways.length - 1,
    crowd: Math.round(CROWD * Math.max(1, width * 0.75)),
  }
}
export type City = ReturnType<typeof makeCity>

export const WINDOW_W = 0.014
export const WINDOW_H = 0.02
/** The city a phone held upright shows (one block); its parts, for the tests and the defaults. */
export const PORTRAIT = makeCity(1)
export const BUILDINGS = PORTRAIT.buildings
export const BALCONIES = PORTRAIT.balconies
export const WALKWAYS = PORTRAIT.walkways
export const WINDOWS = PORTRAIT.windows

export type Figure = {
  id: number
  x: number
  way: number
  dir: 1 | -1
  mode: 'walk' | 'stand' | 'run'
  left: number
  speed: number
  stride: number
  dead: { kind: 'head' | 'body' | 'blast'; at: number; fall: 1 | -1 } | null
  /** How this one looks (figureArt.ts): height, build, skin, clothes, hair. */
  look?: Look
}

/** A person's look when none was given (the tests' figures): of middle height and build. */
const PLAIN: Look = lookFor(1)
const lookOf = (f: Figure) => f.look ?? { ...PLAIN, height: 1, head: 1, build: 1 }

export type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  size: number
  kind: 'blood' | 'dust' | 'mist' | 'glass' | 'spark' | 'fire' | 'smoke' | 'debris'
}
export type Splat = { x: number; y: number; r: number }
export type Word = { text: string; x: number; y: number; at: number; big: boolean }

/** What a shot strikes, and where. */
export type Impact = {
  kind: 'head' | 'body' | 'glass' | 'wall' | 'ground' | 'air' | 'barrel' | 'car' | 'metal'
  point: Vec
  dist: number
  figure?: number
  window?: number
  barrel?: number
  car?: number
  /** How much smaller things are seen that far off (a wall's hole is drawn that size). */
  k: number
}

/** A bullet in flight: from the muzzle, curving through the aim to where it strikes. */
export type Bullet = { from: Vec; aim: Vec; impact: Impact; firedAt: number; landAt: number; done: boolean }

/** The rifle: ready, a shot on its way, the bolt being worked, or a magazine being changed. */
export type Weapon = { phase: 'ready' | 'firing' | 'bolt' | 'mag'; at: number; until: number }

/** An explosion (or a round bursting on a wall): where, when, how big (for the flash and the shock ring). */
export type Blast = { x: number; y: number; at: number; r: number }

export type SniperState = {
  /** The city this round is played in (one block upright, three on a wide screen). */
  city: City
  time: number
  score: number
  shots: number
  headshots: number
  streak: number
  aim: Vec
  kick: number
  ammo: number
  weapon: Weapon
  bullets: Bullet[]
  figures: Figure[]
  nextId: number
  nextIn: number
  particles: Particle[]
  splats: Splat[]
  /** Bullet holes in the walls (with how far off), and the windows shot out (by id: where the bullet went in). */
  holes: (Vec & { k: number })[]
  broken: Record<number, Vec>
  barrels: { id: number; x: number; y: number; k: number; dist: number; layer: LayerName | 'street'; blown: boolean }[]
  /** Each of the city's cars: whether it has blown up (it then burns), and when. */
  cars: { blown: boolean; at: number }[]
  blasts: Blast[]
  /** Scorch marks left by explosions, on their row. */
  scorches: (Splat & { layer: LayerName | 'street' })[]
  words: Word[]
  headshotAt: number
  shotAt: number
  over: boolean
}

/** What happened in a step, for the sounds: a bullet striking, the bolt worked, the magazine out and in, ready again. */
export type SniperEvent =
  | { type: 'impact'; impact: Impact; points: number }
  | { type: 'bolt' }
  | { type: 'mag-out' }
  | { type: 'mag-in' }
  | { type: 'ready' }

const between = (rand: () => number, a: number, b: number) => a + (b - a) * rand()

function newFigure(city: City, id: number, rand: () => number, way = Math.floor(rand() * city.walkways.length)): Figure {
  const w = city.walkways[way]
  return {
    id,
    x: between(rand, w.x1, w.x2),
    way,
    dir: rand() < 0.5 ? 1 : -1,
    mode: w.balcony ? 'stand' : 'walk',
    left: between(rand, 1.5, 4),
    speed: between(rand, 0.025, 0.05) * w.k,
    stride: rand() * Math.PI * 2,
    dead: null,
    look: lookFor(Math.floor(rand() * 1e6)),
  }
}

const emptyBalcony = (city: City, figures: Figure[]) =>
  city.balconies.map((_, i) => city.firstBalcony + i).find((way) => !figures.some((f) => !f.dead && f.way === way))

/** A new round, in a city `width` wide (1: a phone held upright). */
export function startState(rand: () => number = Math.random, width = 1): SniperState {
  const city = width === 1 ? PORTRAIT : makeCity(width)
  // Someone out on the first balconies, and on the street; the rest anywhere.
  const balconyCount = Math.min(3 * Math.ceil(width), city.balconies.length)
  const figures = Array.from({ length: city.crowd }, (_, i) =>
    newFigure(city, i, rand, i < balconyCount ? city.firstBalcony + i : i === balconyCount ? city.street : undefined),
  )
  return {
    city,
    time: 0,
    score: 0,
    shots: 0,
    headshots: 0,
    streak: 0,
    aim: { x: width / 2, y: 1.1 },
    kick: 0,
    ammo: MAG,
    weapon: { phase: 'ready', at: 0, until: 0 },
    bullets: [],
    figures,
    nextId: city.crowd,
    nextIn: 0,
    particles: [],
    splats: [],
    holes: [],
    broken: {},
    barrels: city.barrelSpots.map((b, id) => {
      const w = city.walkways[b.way]
      return { id, x: b.x, y: w.y, k: w.k, dist: w.dist, layer: w.layer, blown: false }
    }),
    cars: city.cars.map(() => ({ blown: false, at: 0 })),
    blasts: [],
    scorches: [],
    words: [],
    headshotAt: -10,
    shotAt: -10,
    over: false,
  }
}

/** The scope's drift with the shooter's breath at `time`: a slow, uneven loop a few thousandths across. */
export function sway(time: number): Vec {
  return {
    x: Math.sin(time * 0.9) * 0.0032 + Math.sin(time * 2.3 + 1) * 0.0014,
    y: Math.sin(time * 1.7) * 0.0026 + Math.sin(time * 0.6 + 2) * 0.0012,
  }
}

/** Where the crosshair is: the aim, drifting with the breath and lifted by the last shot's kick. */
export const crosshair = (s: SniperState): Vec => {
  const drift = sway(s.time)
  return { x: s.aim.x + drift.x, y: s.aim.y + drift.y - s.kick }
}

/**
 * How far the scope has dipped now (world units): working the bolt it dips a little and comes back; changing the
 * magazine, further and for longer. The shooter never comes off it.
 */
export function scopeDip(s: SniperState) {
  const { phase, at } = s.weapon
  if (phase === 'bolt') return Math.sin(Math.min(1, (s.time - at) / BOLT) * Math.PI) * BOLT_DIP
  if (phase === 'mag') {
    const q = Math.min(1, (s.time - at) / MAG_CHANGE)
    return (q < 0.15 ? q / 0.15 : q > 0.85 ? (1 - q) / 0.15 : 1) * MAG_DIP
  }
  return 0
}

/**
 * Where a figure's parts are, sized for how far off it is and how tall it is: its feet, head's middle, neck and hip,
 * the head's radius, and its height. `city` is the round's (the upright one, if not given).
 */
export function bodyOf(f: Figure, city: City = PORTRAIT) {
  const w = city.walkways[f.way]
  const k = w.k
  const look = lookOf(f)
  const size = FIGURE * k * look.height
  const r = size * HEAD_RATIO * look.head
  const feet = { x: f.x, y: w.y }
  const head = { x: f.x, y: feet.y - size + r }
  return { k, size, r, build: look.build, feet, head, neck: { x: f.x, y: head.y + r }, hip: { x: f.x, y: feet.y - size * HIP_RATIO } }
}

function toSegment(p: Vec, a: Vec, b: Vec) {
  const ex = b.x - a.x
  const ey = b.y - a.y
  const len = ex * ex + ey * ey
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / len)) : 0
  return Math.hypot(p.x - (a.x + ex * t), p.y - (a.y + ey * t))
}

/** What a shot at `p` hits on figure `f`: its head, its body (trunk, legs, arms), or nothing. */
export function hitOn(f: Figure, p: Vec, city: City = PORTRAIT): 'head' | 'body' | null {
  if (f.dead) return null
  const { size, r, build, feet, head, neck, hip } = bodyOf(f, city)
  if (Math.hypot(p.x - head.x, p.y - head.y) <= r * 1.15) return 'head'
  if (toSegment(p, neck, hip) <= size * 0.075 * build) return 'body'
  const spread = size * 0.2
  const legs = [
    { x: feet.x - spread, y: feet.y },
    { x: feet.x + spread, y: feet.y },
  ]
  if (legs.some((foot) => toSegment(p, hip, foot) <= size * 0.055)) return 'body'
  const shoulder = { x: neck.x, y: neck.y + size * 0.05 }
  const hands = [
    { x: neck.x - spread * 1.1, y: hip.y - size * 0.05 },
    { x: neck.x + spread * 1.1, y: hip.y - size * 0.05 },
  ]
  if (hands.some((hand) => toSegment(p, shoulder, hand) <= size * 0.045)) return 'body'
  return null
}

const inside = (p: Vec, x: number, y: number, w: number, h: number) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h

/** Where a car's tank is: at its back end (the left, or the right for a car parked the other way). */
export const carTank = (car: { x: number; flip: boolean }) => ({ x: car.flip ? car.x + CAR.w - CAR.tank.from - CAR.tank.w : car.x + CAR.tank.from })

/**
 * What a shot at the crosshair `p` strikes: the first thing in its path, nearest first (the street, then each row of
 * buildings further off), each at the bullet's drop over its distance. Within a row, a figure or a barrel stands in
 * front of the wall behind it.
 */
export function strike(s: SniperState, p: Vec): Impact {
  const groups: { layer: LayerName | 'street'; dist: number; k: number }[] = [
    { layer: 'street', dist: STREET_DIST, k: 1 },
    ...(['near', 'mid', 'far'] as LayerName[]).map((layer) => ({ layer, dist: LAYERS[layer].dist, k: LAYERS[layer].k })),
  ]
  for (const g of groups) {
    const at = { x: p.x, y: p.y + dropAt(g.dist) }
    const base = { point: at, dist: g.dist, k: g.k }
    // Figures here: a head before a body.
    let body: Impact | null = null
    for (const f of s.figures) {
      if (s.city.walkways[f.way].layer !== g.layer) continue
      const part = hitOn(f, at, s.city)
      if (part === 'head') return { ...base, kind: 'head', figure: f.id }
      if (part === 'body' && !body) body = { ...base, kind: 'body', figure: f.id }
    }
    if (body) return body
    const barrel = s.barrels.find((b) => !b.blown && b.layer === g.layer && inside(at, b.x - (BARREL_W * b.k) / 2, b.y - BARREL_H * b.k, BARREL_W * b.k, BARREL_H * b.k))
    if (barrel) return { ...base, kind: 'barrel', barrel: barrel.id }
    if (g.layer === 'street') {
      for (const [n, car] of s.city.cars.entries()) {
        const tank = carTank(car)
        if (!s.cars[n].blown && inside(at, tank.x, GROUND - CAR.tank.h - 0.008, CAR.tank.w, CAR.tank.h)) return { ...base, kind: 'car', car: n }
        if (inside(at, car.x, GROUND - CAR.h, CAR.w, CAR.h)) return { ...base, kind: 'metal' }
      }
      if (at.y >= GROUND) return { ...base, kind: 'ground' }
      continue
    }
    const row = LAYERS[g.layer]
    for (const b of s.city.buildings) {
      if (b.layer !== g.layer || !inside(at, b.x, b.top - 0.006 * b.k, b.w, b.base - b.top + 0.006 * b.k)) continue
      const pane = s.city.windows.find((w) => w.building === b.id && inside(at, w.x, w.y, w.w, w.h))
      if (pane && !s.broken[pane.id]) return { ...base, kind: 'glass', window: pane.id }
      return { ...base, kind: 'wall' }
    }
    if (at.y >= row.base) return { ...base, kind: 'ground' }
  }
  return { kind: 'air', point: { x: p.x, y: p.y + dropAt(600) }, dist: 600, k: 0.5 }
}

/** How far off the thing under the crosshair is (metres), for the scope's rangefinder; null for the sky. */
export function rangeAt(s: SniperState, p: Vec): number | null {
  const impact = strike(s, p)
  return impact.kind === 'air' ? null : impact.dist
}

/** Bits flying from a point: blood, dust, glass, sparks, fire, smoke or debris; `k` sizes them for how far off. */
function burst(s: SniperState, at: Vec, count: number, force: number, kind: Particle['kind'], rand: () => number, k = 1) {
  for (let i = 0; i < count; i += 1) {
    const angle = between(rand, 0, Math.PI * 2)
    const speed = force * k * between(rand, 0.25, 1)
    const rising = kind === 'fire' || kind === 'smoke'
    s.particles.push({
      x: at.x,
      y: at.y,
      vx: Math.cos(angle) * speed,
      vy: rising ? -Math.abs(Math.sin(angle)) * speed : Math.sin(angle) * speed - force * k * 0.35,
      life: kind === 'smoke' ? between(rand, 1.5, 2.6) : kind === 'spark' ? between(rand, 0.15, 0.35) : between(rand, 0.5, 1.1),
      size:
        k *
        (kind === 'smoke' ? 0.006 : kind === 'fire' ? 0.005 : kind === 'debris' ? between(rand, 0.0012, 0.003) : between(rand, 0.0009, kind === 'blood' ? 0.0028 : 0.0016)),
      kind,
    })
  }
}

/** Everyone near a point runs from it. */
function scare(s: SniperState, p: Vec) {
  for (const f of s.figures) {
    if (f.dead || Math.abs(f.x - p.x) > PANIC_REACH || Math.abs(s.city.walkways[f.way].y - p.y) > PANIC_REACH) continue
    f.mode = 'run'
    f.left = PANIC_SECONDS
    f.dir = f.x < p.x ? -1 : 1
  }
}

/** Extra points for a hit further off. */
const distanceBonus = (metres: number) => (metres >= LAYERS.far.dist ? 2 : metres >= LAYERS.mid.dist ? 1 : 0)

/**
 * The trigger pulled at the crosshair. Returns what the bullet will strike, or 'empty' while the rifle is not ready
 * (the bolt, a new magazine, or the round over). The bullet then flies; what it strikes happens when it gets there
 * (`step`). Changes `s` in place.
 */
export function shoot(s: SniperState): Impact['kind'] | 'empty' {
  if (s.over || s.weapon.phase !== 'ready' || s.ammo <= 0) return 'empty'
  const p = crosshair(s)
  const impact = strike(s, p)
  s.shots += 1
  s.ammo -= 1
  s.kick = 0.05
  s.shotAt = s.time
  const landAt = s.time + flightOf(impact.dist)
  s.bullets.push({ from: { x: p.x + 0.14, y: WORLD_H + 0.3 }, aim: p, impact, firedAt: s.time, landAt, done: false })
  s.weapon = { phase: 'firing', at: s.time, until: landAt + SEE_HIT }
  scare(s, p)
  return impact.kind
}

/** An explosion at `at`, `r` across: fire, smoke, debris, a flash, a scorch, and everyone in it falls. Returns the points. */
function explode(s: SniperState, at: Vec, r: number, layer: LayerName | 'street', rand: () => number) {
  const size = r / 0.07
  s.blasts.push({ x: at.x, y: at.y, at: s.time, r })
  burst(s, at, 26, 0.12, 'fire', rand, size)
  burst(s, at, 18, 0.05, 'smoke', rand, size)
  burst(s, at, 30, 0.3, 'debris', rand, size)
  burst(s, at, 24, 0.5, 'spark', rand, size)
  s.scorches.push({ x: at.x, y: at.y + r * 0.35, r: r * 0.6, layer })
  let points = 0
  for (const f of s.figures) {
    if (f.dead) continue
    const way = s.city.walkways[f.way]
    const sameRow = way.layer === layer || (layer === 'street' && way.layer === 'near') || (layer === 'near' && way.layer === 'street')
    if (!sameRow || Math.hypot(f.x - at.x, way.y - at.y) >= r) continue
    f.dead = { kind: 'blast', at: s.time, fall: f.x < at.x ? -1 : 1 }
    const body = bodyOf(f, s.city)
    burst(s, body.hip, 12, 0.12, 'blood', rand, body.k)
    points += POINTS_BODY
  }
  scare(s, at)
  s.words.push({ text: 'انفجار!', x: 0.5, y: 0.3, at: s.time, big: true })
  return points
}

/** What a bullet does when it gets there. Returns the points it scored. */
function land(s: SniperState, impact: Impact, rand: () => number): number {
  const p = impact.point
  if (impact.kind === 'head' || impact.kind === 'body') {
    const f = s.figures.find((x) => x.id === impact.figure)
    // Already fallen (to a blast, or a bullet before this one): nothing more.
    if (!f || f.dead) return 0
    const body = bodyOf(f, s.city)
    f.dead = { kind: impact.kind, at: s.time, fall: p.x < f.x ? 1 : -1 }
    if (impact.kind === 'head') {
      s.streak += 1
      s.headshots += 1
      const points = POINTS_HEAD + (s.streak - 1) + distanceBonus(impact.dist)
      burst(s, body.head, 70, 0.24, 'blood', rand, body.k)
      burst(s, body.head, 7, 0.02, 'mist', rand, body.k)
      s.headshotAt = s.time
      s.words.push({ text: s.streak > 1 ? `هدشات! ×${s.streak.toLocaleString('fa-IR')}` : 'هدشات!', x: 0.5, y: 0.3, at: s.time, big: true })
      s.words.push({ text: `+${points.toLocaleString('fa-IR')}`, x: f.x, y: body.head.y - 0.02, at: s.time, big: false })
      return points
    }
    s.streak = 0
    const points = POINTS_BODY + distanceBonus(impact.dist)
    burst(s, p, 14, 0.1, 'blood', rand, body.k)
    s.words.push({ text: `+${points.toLocaleString('fa-IR')}`, x: f.x, y: body.head.y - 0.02, at: s.time, big: false })
    return points
  }
  s.streak = 0
  if (impact.kind === 'glass' && impact.window !== undefined) {
    s.broken[impact.window] = { x: p.x, y: p.y }
    burst(s, p, 22, 0.09, 'glass', rand, impact.k)
    return 0
  }
  if (impact.kind === 'wall') {
    // The round bursts on the wall: a spit of sparks, chips flying, and its hole left behind.
    if (s.holes.length < 200) s.holes.push({ x: p.x, y: p.y, k: impact.k })
    burst(s, p, 10, 0.12, 'spark', rand, impact.k)
    burst(s, p, 8, 0.06, 'debris', rand, impact.k)
    burst(s, p, 6, 0.03, 'dust', rand, impact.k)
    s.blasts.push({ x: p.x, y: p.y, at: s.time, r: 0.008 * impact.k })
    return 0
  }
  if (impact.kind === 'barrel' && impact.barrel !== undefined) {
    const barrel = s.barrels[impact.barrel]
    if (barrel.blown) return 0
    barrel.blown = true
    return explode(s, { x: barrel.x, y: barrel.y - BARREL_H * barrel.k * 0.5 }, 0.07 * barrel.k, barrel.layer, rand)
  }
  if (impact.kind === 'car' && impact.car !== undefined) {
    if (s.cars[impact.car].blown) return 0
    s.cars[impact.car] = { blown: true, at: s.time }
    return explode(s, { x: s.city.cars[impact.car].x + CAR.w / 2, y: GROUND - CAR.h * 0.6 }, 0.11, 'street', rand)
  }
  if (impact.kind === 'metal') {
    burst(s, p, 8, 0.1, 'spark', rand)
    return 0
  }
  if (impact.kind === 'ground') burst(s, p, 10, 0.06, 'dust', rand, impact.k)
  return 0
}

/** Moves the aim by (`dx`, `dy`) screen widths, kept on the screen. */
export function moveAim(s: SniperState, dx: number, dy: number) {
  s.aim = { x: Math.max(0, Math.min(s.city.width, s.aim.x + dx)), y: Math.max(0, Math.min(WORLD_H, s.aim.y + dy)) }
}

/** Puts the aim at a point (the mouse, on a computer), kept on the screen. */
export function aimAt(s: SniperState, x: number, y: number) {
  s.aim = { x: Math.max(0, Math.min(s.city.width, x)), y: Math.max(0, Math.min(WORLD_H, y)) }
}

/** One step of `dt` seconds: the clock, bullets striking, the rifle, the figures, the bits flying. */
export function step(s: SniperState, dt: number, rand: () => number = Math.random): SniperEvent[] {
  if (s.over) return []
  const events: SniperEvent[] = []
  s.time += dt
  s.kick *= Math.exp(-dt * 9)

  // Bullets getting there.
  for (const b of s.bullets) {
    if (b.done || s.time < b.landAt) continue
    b.done = true
    const points = land(s, b.impact, rand)
    s.score += points
    events.push({ type: 'impact', impact: b.impact, points })
  }
  s.bullets = s.bullets.filter((b) => !b.done || s.time - b.landAt < 0.4)

  // The rifle: after the shot has struck, the bolt (or a new magazine), the scope dipping meanwhile; then ready.
  const w = s.weapon
  if (w.phase === 'firing' && s.time >= w.until) {
    if (s.ammo > 0) {
      s.weapon = { phase: 'bolt', at: s.time, until: s.time + BOLT }
      events.push({ type: 'bolt' })
    } else {
      s.weapon = { phase: 'mag', at: s.time, until: s.time + MAG_CHANGE }
      events.push({ type: 'mag-out' })
    }
  } else if ((w.phase === 'bolt' || w.phase === 'mag') && s.time >= w.until) {
    if (w.phase === 'mag') {
      s.ammo = MAG
      events.push({ type: 'mag-in' })
    }
    s.weapon = { phase: 'ready', at: s.time, until: s.time }
    events.push({ type: 'ready' })
  }

  for (const f of s.figures) {
    if (f.dead) continue
    const way = s.city.walkways[f.way]
    f.left -= dt
    if (f.left <= 0) {
      // A new mind: on a balcony mostly leaning on the rail, elsewhere mostly walking on; now and then turning back.
      const roll = rand()
      f.mode = roll < (way.balcony ? 0.6 : 0.25) ? 'stand' : 'walk'
      if (roll > 0.8) f.dir = f.dir === 1 ? -1 : 1
      f.left = f.mode === 'stand' ? between(rand, 0.6, 2) : between(rand, 1.5, 4.5)
    }
    if (f.mode === 'stand') continue
    const speed = f.mode === 'run' ? f.speed * 3 : f.speed
    f.x += f.dir * speed * dt
    f.stride += (dt * speed * 220) / way.k
    if (f.x < way.x1 || f.x > way.x2) {
      f.x = Math.max(way.x1, Math.min(way.x2, f.x))
      f.dir = f.dir === 1 ? -1 : 1
    }
  }
  s.figures = s.figures.filter((f) => !f.dead || s.time - f.dead.at < DEAD_SECONDS)

  const living = s.figures.filter((f) => !f.dead).length
  if (living < s.city.crowd) {
    s.nextIn -= dt
    if (s.nextIn <= 0) {
      const balcony = emptyBalcony(s.city, s.figures)
      s.figures.push(newFigure(s.city, s.nextId, rand, balcony !== undefined && rand() < 0.45 ? balcony : undefined))
      s.nextId += 1
      s.nextIn = between(rand, 0.6, 1.8)
    }
  }

  // Bits flying: blood falls and stains where it lands; smoke and fire rise and spread.
  for (const p of s.particles) {
    if (p.kind === 'mist' || p.kind === 'smoke' || p.kind === 'fire') {
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= Math.exp(-dt * 1.5)
      if (p.kind !== 'mist') p.vy = p.vy * Math.exp(-dt * 0.8) - dt * 0.02
      p.size += dt * (p.kind === 'smoke' ? 0.012 : p.kind === 'fire' ? 0.006 : 0.025)
      p.life -= dt
      continue
    }
    p.vy += (p.kind === 'spark' ? 0.4 : 0.9) * dt
    p.vx *= Math.exp(-dt * 2)
    const x = p.x + p.vx * dt
    const y = p.y + p.vy * dt
    const floor = s.city.walkways.find((w2) => x >= w2.x1 - 0.012 && x <= w2.x2 + 0.012 && p.y <= w2.y && y >= w2.y)
    if (floor && p.kind === 'blood') {
      if (s.splats.length < 400) s.splats.push({ x, y: floor.y, r: p.size * between(rand, 1.2, 2.4) })
      p.life = 0
    }
    p.x = x
    p.y = y
    p.life -= dt
  }
  s.particles = s.particles.filter((p) => p.life > 0 && p.y < WORLD_H + 0.1)
  s.blasts = s.blasts.filter((b) => s.time - b.at < 0.6)
  // A burnt car keeps sending up fire and smoke.
  s.cars.forEach((car, n) => {
    if (!car.blown || rand() >= dt * 18) return
    burst(s, { x: s.city.cars[n].x + CAR.w * between(rand, 0.2, 0.8), y: GROUND - CAR.h * 0.8 }, 1, 0.03, rand() < 0.5 ? 'fire' : 'smoke', rand, 0.8)
  })
  s.words = s.words.filter((w2) => s.time - w2.at < 1.4)

  if (s.time >= ROUND_SECONDS) {
    s.time = ROUND_SECONDS
    s.over = true
  }
  return events
}
