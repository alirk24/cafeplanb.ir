import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  BALL_RADIUS,
  GOAL_DEPTH,
  GOAL_HALF,
  HALF_LENGTH,
  HALF_WIDTH,
  LEAST_SHOT,
  MOST_PASSES,
  MOST_SHOT,
  MOST_STEPS,
  PIECES,
  PIECE_RADIUS,
  STEP,
  clampShot,
  kickOff,
  startShot,
  stepWorld,
  stopped,
  worldOf,
  type Body,
  type Lineup,
  type Spot,
} from '../../../shared/soccer.js'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { SocialMessage, SoccerGame as SoccerState } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, teamOf, TEAM_SHADES, useOnChange, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

/** The walls' thickness drawn round the pitch (pitch units); the picture's half width and half height. */
const MARGIN = 0.07
const VIEW_HALF_W = HALF_WIDTH + MARGIN
const VIEW_HALF_H = HALF_LENGTH + GOAL_DEPTH + MARGIN
/** How far back from a piece a finger must pull for the hardest shot (pitch units). */
const PULL_FULL = 0.85
/** A finger within this of a piece's middle has picked it (pitch units). */
const PICK_REACH = PIECE_RADIUS * 1.9
const STEP_MS = STEP * 1000
/** How long the ball stays in the net, and "goal!" on the screen, before the kick-off (milliseconds). */
const GOAL_SHOW_MS = 1900
/** Sounds of knocks no closer together than this (milliseconds), so a pile-up does not crackle. */
const KNOCK_GAP_MS = 35
/** How long the ball takes to slide to its spot ahead of a piece that took a pass (milliseconds). */
const SETTLE_MS = 320

/** Where the supporters stand in each stand, across from the goal outwards (pitch units, either side). */
const FAN_COLUMNS = [0.45, 0.522, 0.594, 0.666, 0.738, 0.81, 0.882]
const SKINS = ['#f1c7a1', '#d9a47a', '#a8714a', '#7a4a2e', '#f5d6b8']
const HAIRS = ['#1b1410', '#4a2c17', '#8a5a2b', '#d9b45a', '#a9a9a9', '#2b1a12']

type Shade = { light: string; mid: string; dark: string }

/**
 * One supporter, seen from the pitch, at (`x`, `y`) on the canvas (`s` pixels a pitch unit), the head at that point:
 * a shirt in their side's colours (a white collar, some with a stripe), a face with eyes and a mouth, hair of their
 * own or their side's cap; some wear a scarf, some carry a small flag. Cheering (`since` seconds into it), their
 * arms go up and their mouths open, the scarves come off their necks to be swung over their heads, and the flags wave.
 */
function drawFan(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, team: Shade, n: number, cheering: boolean, since: number) {
  const u = s / 1000
  const head = 21 * u
  const shoulder = 26 * u
  const top = y + head * 0.7
  const look = n % 5
  const style = n % 4 // 0 short hair, 1 long hair, 2 none, 3 their side's cap
  const scarf = n % 3 === 0
  const flag = n % 5 === 1
  const wave = Math.sin(since * 12 + n)

  // Arms up first, behind the body: from the shoulders to above the head, hands at the ends.
  if (cheering) {
    ctx.strokeStyle = team.dark
    ctx.lineWidth = 11 * u
    ctx.lineCap = 'round'
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(x + side * shoulder * 0.75, top + 8 * u)
      ctx.lineTo(x + side * shoulder * 1.35, y - head * 1.7 + (side > 0 ? wave : -wave) * 3 * u)
      ctx.stroke()
    }
    ctx.lineCap = 'butt'
    ctx.fillStyle = SKINS[n % SKINS.length]
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.arc(x + side * shoulder * 1.35, y - head * 1.7 + (side > 0 ? wave : -wave) * 3 * u, 6 * u, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // The shirt: lit from the left, a white collar, every other one with a stripe down it.
  const shirt = ctx.createLinearGradient(x - shoulder, 0, x + shoulder, 0)
  shirt.addColorStop(0, team.light)
  shirt.addColorStop(0.55, team.mid)
  shirt.addColorStop(1, team.dark)
  ctx.fillStyle = shirt
  ctx.beginPath()
  ctx.roundRect(x - shoulder, top, shoulder * 2, 48 * u, [18 * u, 18 * u, 4 * u, 4 * u])
  ctx.fill()
  if (n % 2 === 0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
    ctx.fillRect(x - 4 * u, top + 9 * u, 8 * u, 39 * u)
  }
  ctx.fillStyle = '#fffaf0'
  ctx.beginPath()
  ctx.moveTo(x - 9 * u, top + 1 * u)
  ctx.lineTo(x, top + 10 * u)
  ctx.lineTo(x + 9 * u, top + 1 * u)
  ctx.closePath()
  ctx.fill()

  // A scarf round the neck while they stand still: their side's colours in bands.
  if (scarf && !cheering) {
    for (let k = 0; k < 4; k += 1) {
      ctx.fillStyle = k % 2 ? '#fffaf0' : team.mid
      ctx.fillRect(x - shoulder * 0.85 + k * shoulder * 0.425, top - 1 * u, shoulder * 0.425, 8 * u)
    }
  }

  // The head: the face, its shading, the eyes, and the mouth, open in a shout while cheering.
  const skin = SKINS[(n * 7) % SKINS.length]
  ctx.fillStyle = skin
  ctx.beginPath()
  ctx.arc(x, y, head, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)'
  ctx.beginPath()
  ctx.arc(x + head * 0.25, y + head * 0.1, head * 0.85, -0.6, Math.PI * 0.55)
  ctx.fill()
  ctx.fillStyle = '#1b1410'
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(x + side * head * 0.36, y - head * 0.05, Math.max(0.7, 2.6 * u), 0, Math.PI * 2)
    ctx.fill()
  }
  if (cheering) {
    ctx.fillStyle = '#7a1d1d'
    ctx.beginPath()
    ctx.ellipse(x, y + head * 0.45, head * 0.28, head * 0.24 + Math.abs(wave) * head * 0.08, 0, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.strokeStyle = 'rgba(80, 30, 20, 0.7)'
    ctx.lineWidth = Math.max(0.6, 2 * u)
    ctx.beginPath()
    ctx.arc(x, y + head * 0.22, head * 0.3, 0.35, Math.PI - 0.35)
    ctx.stroke()
  }

  // The hair, or their side's cap.
  const hair = HAIRS[(n * 3 + look) % HAIRS.length]
  if (style === 0 || style === 1) {
    ctx.fillStyle = hair
    ctx.beginPath()
    ctx.arc(x, y - head * 0.1, head * 1.04, Math.PI * 1.02, Math.PI * 1.98)
    ctx.closePath()
    ctx.fill()
    if (style === 1) {
      ctx.fillRect(x - head * 1.04, y - head * 0.3, head * 0.32, head * 1.25)
      ctx.fillRect(x + head * 0.72, y - head * 0.3, head * 0.32, head * 1.25)
    }
  } else if (style === 3) {
    ctx.fillStyle = team.mid
    ctx.beginPath()
    ctx.arc(x, y - head * 0.15, head * 1.02, Math.PI, Math.PI * 2)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = team.dark
    ctx.fillRect(x - head * 1.25, y - head * 0.2, head * 2.5, head * 0.28)
    ctx.fillStyle = '#fffaf0'
    ctx.beginPath()
    ctx.arc(x, y - head * 1.12, head * 0.18, 0, Math.PI * 2)
    ctx.fill()
  }

  // Cheering, the scarf goes up over the head, held at both ends and swung.
  if (scarf && cheering) {
    const lift = y - head * 2.05 + wave * 3 * u
    for (let k = 0; k < 6; k += 1) {
      ctx.fillStyle = k % 2 ? '#fffaf0' : team.mid
      ctx.fillRect(x - shoulder * 1.35 + k * shoulder * 0.45, lift + Math.sin(k + since * 10) * 1.5 * u, shoulder * 0.45, 9 * u)
    }
  }
  // A small flag on a stick: held low beside them while they stand, waved high while they cheer.
  if (flag) {
    const hand = cheering ? { x: x + shoulder * 1.35, y: y - head * 1.7 } : { x: x + shoulder * 0.9, y: top + 30 * u }
    const height = cheering ? 46 * u : 34 * u
    ctx.strokeStyle = '#5a3a1c'
    ctx.lineWidth = Math.max(0.8, 3 * u)
    ctx.beginPath()
    ctx.moveTo(hand.x, hand.y)
    ctx.lineTo(hand.x + 4 * u, hand.y - height)
    ctx.stroke()
    const flutter = cheering ? wave * 5 * u : 1.5 * u
    ctx.fillStyle = team.mid
    ctx.beginPath()
    ctx.moveTo(hand.x + 4 * u, hand.y - height)
    ctx.quadraticCurveTo(hand.x + 18 * u, hand.y - height - 4 * u + flutter, hand.x + 32 * u, hand.y - height + flutter)
    ctx.lineTo(hand.x + 30 * u, hand.y - height + 20 * u + flutter)
    ctx.quadraticCurveTo(hand.x + 17 * u, hand.y - height + 16 * u + flutter, hand.x + 4 * u, hand.y - height + 20 * u)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#fffaf0'
    ctx.fillRect(hand.x + 5 * u, hand.y - height + 8 * u + flutter * 0.5, 25 * u, 4 * u)
  }
}

/** A shot being played out on the board, step by step as the server played it (shared/soccer.js). */
type Replay = {
  /** Which shot of the game it is (`shots` once it is counted). */
  n: number
  world: Body[]
  steps: number
  /** The ball's turn as it rolls (radians), for its pattern. */
  spin: number
  /** Time not yet stepped through (milliseconds), and when the last frame was. */
  owed: number
  last: number
  /** When it came to rest or went in (null while moving), and who scored. */
  endedAt: number | null
  scorer: string | null
  knockedAt: number
}

/** A pull being made: which of my pieces (0 to 4), and where the finger is now (pitch units). */
type Aim = { piece: number; pointer: Spot }

/**
 * Football with discs inside a chat (product owner, 2026-11-25): five pieces each and a ball; in turn, each player
 * pulls one of their pieces back and lets go, like a catapult, and it shoots off the way it was pulled from. Two
 * goals win. The server plays each shot out (shared/soccer.js) and that is the game; this board plays the same shot
 * out again, step by step with the same physics, as the animation, with a knock for every touch, the net shaking
 * and a whistle and the crowd for a goal. Each player sees their own goal at the bottom.
 */
export default function SoccerGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<SoccerState>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [moving, setMoving] = useState(false)
  const [goalFlash, setGoalFlash] = useState<{ n: number; mine: boolean } | null>(null)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId && !moving
  // The second player's view is turned half a circle, so each sees their own goal at the bottom.
  const turn = game && userId === game.opponentId ? -1 : 1

  const canvas = useRef<HTMLCanvasElement>(null)
  const replay = useRef<Replay | null>(null)
  const aim = useRef<Aim | null>(null)
  const latest = useRef(game)
  useEffect(() => {
    latest.current = game
  })

  /** Where everything stands now, as the board shows it when no shot is moving. */
  const lineupNow = useCallback((): Lineup => {
    if (game) return { pieces: game.pieces, ball: game.ball }
    return kickOff(userId, peerId)
  }, [game, userId, peerId])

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
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const s = w / (VIEW_HALF_W * 2)
    const X = (x: number) => w / 2 + x * turn * s
    const Y = (y: number) => h / 2 + y * turn * s
    const css = getComputedStyle(el)
    const sun = css.getPropertyValue('--sun').trim() || '#e85a2a'
    const now = performance.now()
    const challengerId = game?.challengerId ?? userId
    const opponentId = game?.opponentId ?? peerId
    const rect = (x1: number, y1: number, x2: number, y2: number) => {
      const a = [X(x1), X(x2)].sort((p, q) => p - q)
      const b = [Y(y1), Y(y2)].sort((p, q) => p - q)
      return [a[0], b[0], a[1] - a[0], b[1] - b[0]] as const
    }

    // The ground round the pitch, then the grass, mown in stripes across it.
    ctx.fillStyle = '#2d6a2a'
    ctx.beginPath()
    ctx.roundRect(0, 0, w, h, 16)
    ctx.fill()
    const bands = 12
    for (let k = 0; k < bands; k += 1) {
      const y1 = -HALF_LENGTH + (k * HALF_LENGTH * 2) / bands
      ctx.fillStyle = k % 2 ? '#4f9a3f' : '#5aa848'
      ctx.fillRect(...rect(-HALF_WIDTH, y1, HALF_WIDTH, y1 + (HALF_LENGTH * 2) / bands))
    }

    const flash = replay.current?.scorer ? replay.current : null

    // The stands either side of each goal (product owner, 2026-11-29): two rows of supporters in the colours of the
    // side whose goal they stand behind (the starter's, blue, at y > 0). After a goal the scorers' supporters jump
    // with their arms up, some waving a scarf, while the goal is shown; the others stand still.
    const cheerEnd = flash && flash.endedAt !== null ? (flash.scorer === challengerId ? 1 : -1) : 0
    const since = flash && flash.endedAt !== null ? (now - flash.endedAt) / 1000 : 0
    const inner = GOAL_HALF + 0.08
    const outer = HALF_WIDTH + MARGIN - 0.012
    for (const end of [-1, 1]) {
      const line = end * HALF_LENGTH
      const team = TEAM_SHADES[end === 1 ? 'blue' : 'red']
      const back = line + end * (GOAL_DEPTH + MARGIN - 0.008)
      for (const side of [-1, 1]) {
        // The stand: dark concrete, a row of seat backs in their side's colour behind each row of supporters.
        ctx.fillStyle = '#13261a'
        ctx.fillRect(...rect(side * inner, line + end * 0.03, side * outer, back))
        for (const depth of [0.105, 0.2]) {
          ctx.fillStyle = team.dark
          ctx.globalAlpha = 0.55
          ctx.fillRect(...rect(side * inner, line + end * (depth - 0.012), side * outer, line + end * (depth + 0.012)))
          ctx.globalAlpha = 1
        }
        // A banner along the front of the stand: their side's colour and white, in blocks.
        const blocks = 9
        for (let k = 0; k < blocks; k += 1) {
          const x1 = side * (inner + ((outer - inner) * k) / blocks)
          const x2 = side * (inner + ((outer - inner) * (k + 1)) / blocks)
          ctx.fillStyle = k % 2 ? '#fffaf0' : team.mid
          ctx.fillRect(...rect(x1, line + end * 0.012, x2, line + end * 0.03))
        }
      }
      const cheering = cheerEnd === end
      // The row further from the pitch first, so the nearer one stands in front of it.
      for (const [row, depth] of [
        [1, 0.17],
        [0, 0.08],
      ] as const) {
        for (const side of [-1, 1]) {
          FAN_COLUMNS.forEach((column, k) => {
            const n = (end + 2) * 100 + (side + 2) * 30 + row * 10 + k
            const x = side * (column + row * 0.036)
            const jump = cheering ? Math.abs(Math.sin(since * 9 + (n % 7))) * 0.035 : 0
            drawFan(ctx, X(x), Y(line + end * depth) - jump * s, s, team, n, cheering, since)
          })
        }
      }
      // Paper thrown up over the stand of the side that scored, coming down in their colours and white.
      if (cheering) {
        for (let k = 0; k < 26; k += 1) {
          const side = k % 2 ? 1 : -1
          const x = side * (inner + ((k * 0.137) % 1) * (outer - inner))
          const fall = ((since * 0.55 + (k * 0.071) % 1) % 1) * 0.36
          const yy = line + end * (0.26 - fall)
          ctx.save()
          ctx.translate(X(x), Y(yy))
          ctx.rotate(since * 6 + k)
          ctx.fillStyle = k % 3 === 0 ? '#fffaf0' : k % 3 === 1 ? team.light : '#ffd34d'
          ctx.fillRect(-0.007 * s, -0.004 * s, 0.014 * s, 0.008 * s)
          ctx.restore()
        }
      }
    }

    // The two goals: a net behind each end line, shaking after a goal in it, and white posts.
    for (const end of [-1, 1]) {
      const line = end * HALF_LENGTH
      const back = end * (HALF_LENGTH + GOAL_DEPTH)
      ctx.fillStyle = 'rgba(15, 40, 15, 0.45)'
      ctx.fillRect(...rect(-GOAL_HALF, line, GOAL_HALF, back))
      // The goal the ball went into: the top one is scored by the challenger.
      const shaking = flash && flash.endedAt && (end === -1) === (flash.scorer === challengerId)
      const wobble = shaking ? Math.sin((now - (flash.endedAt ?? 0)) / 40) * 0.012 * Math.max(0, 1 - (now - (flash.endedAt ?? 0)) / 900) : 0
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = -GOAL_HALF; x <= GOAL_HALF + 1e-9; x += 0.06) {
        ctx.moveTo(X(x + wobble), Y(line))
        ctx.lineTo(X(x - wobble), Y(back))
      }
      for (let d = 0; d <= GOAL_DEPTH + 1e-9; d += 0.05) {
        const y = line + end * d
        ctx.moveTo(X(-GOAL_HALF), Y(y + wobble))
        ctx.lineTo(X(GOAL_HALF), Y(y + wobble))
      }
      ctx.stroke()
      ctx.strokeStyle = '#fffaf0'
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(X(-GOAL_HALF), Y(line))
      ctx.lineTo(X(-GOAL_HALF), Y(back))
      ctx.lineTo(X(GOAL_HALF), Y(back))
      ctx.lineTo(X(GOAL_HALF), Y(line))
      ctx.stroke()
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(X(side * GOAL_HALF), Y(line), 0.028 * s, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
      }
    }

    const r0 = replay.current
    // The markings: the touchlines, halfway, the centre circle and spot, each end's boxes, the corners.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)'
    ctx.lineWidth = 2
    ctx.strokeRect(...rect(-HALF_WIDTH, -HALF_LENGTH, HALF_WIDTH, HALF_LENGTH))
    ctx.beginPath()
    ctx.moveTo(X(-HALF_WIDTH), Y(0))
    ctx.lineTo(X(HALF_WIDTH), Y(0))
    ctx.moveTo(X(0.32), Y(0))
    ctx.arc(X(0), Y(0), 0.32 * s, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.beginPath()
    ctx.arc(X(0), Y(0), 0.025 * s, 0, Math.PI * 2)
    ctx.fill()
    for (const end of [-1, 1]) {
      const line = end * HALF_LENGTH
      ctx.strokeRect(...rect(-0.62, line, 0.62, line - end * 0.5))
      ctx.strokeRect(...rect(-0.4, line, 0.4, line - end * 0.2))
      ctx.beginPath()
      ctx.arc(X(0), Y(line - end * 0.36), 0.02 * s, 0, Math.PI * 2)
      ctx.fill()
      for (const side of [-1, 1]) {
        ctx.beginPath()
        const cx = X(side * HALF_WIDTH)
        const cy = Y(line)
        // A quarter circle inside the pitch, from along the goal line to along the touchline.
        const along = Math.atan2(0, Math.sign(X(0) - cx))
        const across = Math.atan2(Math.sign(Y(0) - cy), 0)
        let sweep = across - along
        if (sweep > Math.PI) sweep -= Math.PI * 2
        if (sweep < -Math.PI) sweep += Math.PI * 2
        ctx.arc(cx, cy, 0.08 * s, along, along + sweep, sweep < 0)
        ctx.stroke()
      }
    }
    // A flag on each corner: a white pole standing up from it and a flag flying in over the pitch (outwards it
    // would be cut off at the board's edge), stirring while the ball moves.
    for (const end of [-1, 1]) {
      for (const side of [-1, 1]) {
        const cx = X(side * HALF_WIDTH)
        const cy = Y(end * HALF_LENGTH)
        const out = -Math.sign(cx - X(0))
        const pole = 0.15 * s
        const stir = r0 ? Math.sin(now / 140 + side + end * 2) * 0.012 * s : 0
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
        ctx.beginPath()
        ctx.ellipse(cx + 0.01 * s, cy + 0.004 * s, 0.022 * s, 0.009 * s, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = '#fffaf0'
        ctx.lineWidth = Math.max(1.5, 0.011 * s)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(cx, cy)
        ctx.lineTo(cx, cy - pole)
        ctx.stroke()
        ctx.lineCap = 'butt'
        ctx.fillStyle = sun
        ctx.beginPath()
        ctx.moveTo(cx, cy - pole)
        ctx.quadraticCurveTo(cx + out * 0.045 * s, cy - pole + stir, cx + out * 0.085 * s, cy - pole + 0.03 * s + stir)
        ctx.lineTo(cx, cy - pole + 0.058 * s)
        ctx.closePath()
        ctx.fill()
        ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
        ctx.beginPath()
        ctx.moveTo(cx, cy - pole)
        ctx.quadraticCurveTo(cx + out * 0.045 * s, cy - pole + stir, cx + out * 0.085 * s, cy - pole + 0.03 * s + stir)
        ctx.lineTo(cx, cy - pole + 0.022 * s)
        ctx.closePath()
        ctx.fill()
      }
    }

    // Where everything is: the shot being played out, or the game as it stands.
    const r = replay.current
    const lineup = lineupNow()
    const bodies = r
      ? r.world
      : worldOf(lineup, game ? challengerId : userId, game ? opponentId : peerId)
    const firstMine = !game || userId === challengerId ? 0 : PIECES
    const pulling = aim.current

    // The pieces: the starter's (the first five) in blue, the other's in red; on my turn mine are ringed, the one
    // pulled glows.
    bodies.slice(0, PIECES * 2).forEach((b, i) => {
      const mine = i >= firstMine && i < firstMine + PIECES
      const shade = TEAM_SHADES[i < PIECES ? 'blue' : 'red']
      const x = X(b.x)
      const y = Y(b.y)
      const rad = PIECE_RADIUS * s
      ctx.beginPath()
      ctx.arc(x + 2, y + 3, rad, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
      ctx.fill()
      const body = ctx.createRadialGradient(x - rad * 0.35, y - rad * 0.4, rad * 0.1, x, y, rad)
      body.addColorStop(0, shade.light)
      body.addColorStop(0.6, shade.mid)
      body.addColorStop(1, shade.dark)
      ctx.beginPath()
      ctx.arc(x, y, rad, 0, Math.PI * 2)
      ctx.fillStyle = body
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, rad * 0.66, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
      ctx.lineWidth = Math.max(1.2, rad * 0.1)
      ctx.stroke()
      // A star in the middle of each.
      ctx.beginPath()
      for (let k = 0; k < 10; k += 1) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5
        const reach = (k % 2 ? 0.16 : 0.38) * rad
        if (k) ctx.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach)
        else ctx.moveTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach)
      }
      ctx.closePath()
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.fill()
      const picked = pulling && mine && i - firstMine === pulling.piece
      if (mine && (picked || (myTurn && !r))) {
        ctx.beginPath()
        ctx.arc(x, y, rad + (picked ? 5 : 3), 0, Math.PI * 2)
        ctx.strokeStyle = picked ? '#fffaf0' : 'rgba(255, 250, 240, 0.65)'
        ctx.lineWidth = picked ? 3 : 1.6
        ctx.setLineDash(picked ? [] : [4, 4])
        ctx.stroke()
        ctx.setLineDash([])
      }
    })

    // The ball: a shadow, a white ball with dark patches that roll with it, a faint trail when fast. Sliding to its
    // spot ahead of the piece that took a pass, it is drawn on its way there.
    const ball = { ...bodies[PIECES * 2] }
    const sliding = !r && settle.current
    if (sliding) {
      const q = Math.min(1, (now - sliding.at) / SETTLE_MS)
      const ease = 1 - (1 - q) ** 3
      ball.x = sliding.from.x + (sliding.to.x - sliding.from.x) * ease
      ball.y = sliding.from.y + (sliding.to.y - sliding.from.y) * ease
    }
    const bx = X(ball.x)
    const by = Y(ball.y)
    const br = BALL_RADIUS * s
    const speed = Math.hypot(ball.vx, ball.vy)
    if (speed > 1) {
      for (let k = 1; k <= 4; k += 1) {
        ctx.beginPath()
        ctx.arc(X(ball.x - ball.vx * 0.018 * k), Y(ball.y - ball.vy * 0.018 * k), br * (1 - k * 0.12), 0, Math.PI * 2)
        ctx.fillStyle = `rgba(255, 255, 255, ${0.16 * (5 - k) * Math.min(1, speed - 1) * 0.5})`
        ctx.fill()
      }
    }
    ctx.beginPath()
    ctx.arc(bx + 1.5, by + 2.5, br, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
    ctx.fill()
    ctx.save()
    ctx.beginPath()
    ctx.arc(bx, by, br, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.clip()
    const spin = r?.spin ?? 0
    ctx.fillStyle = '#1d2433'
    const patch = (cx: number, cy: number, size: number) => {
      ctx.beginPath()
      for (let k = 0; k < 5; k += 1) {
        const a = spin + (k * 2 * Math.PI) / 5
        if (k) ctx.lineTo(cx + Math.cos(a) * size, cy + Math.sin(a) * size)
        else ctx.moveTo(cx + Math.cos(a) * size, cy + Math.sin(a) * size)
      }
      ctx.closePath()
      ctx.fill()
    }
    const roll = Math.sin(spin) * br * 0.3
    patch(bx + roll, by - roll * 0.5, br * 0.34)
    for (let k = 0; k < 5; k += 1) {
      const a = spin * 0.6 + (k * 2 * Math.PI) / 5
      patch(bx + roll + Math.cos(a) * br * 0.95, by - roll * 0.5 + Math.sin(a) * br * 0.95, br * 0.3)
    }
    const shine = ctx.createRadialGradient(bx - br * 0.4, by - br * 0.45, br * 0.1, bx, by, br)
    shine.addColorStop(0, 'rgba(255, 255, 255, 0.7)')
    shine.addColorStop(0.5, 'rgba(255, 255, 255, 0)')
    shine.addColorStop(1, 'rgba(0, 0, 0, 0.3)')
    ctx.fillStyle = shine
    ctx.fillRect(bx - br, by - br, br * 2, br * 2)
    ctx.restore()

    // A pull being made: the pull back to the finger, the way the piece will go (longer the harder), and a ring
    // round the piece filling with the strength.
    if (pulling) {
      const from = bodies[firstMine + pulling.piece]
      const pull = { x: from.x - pulling.pointer.x, y: from.y - pulling.pointer.y }
      const length = Math.hypot(pull.x, pull.y)
      const power = Math.min(1, length / PULL_FULL)
      if (length > 0.01) {
        const dx = pull.x / length
        const dy = pull.y / length
        const colour = power < 0.5 ? '#fffaf0' : power < 0.85 ? '#f2c14e' : sun
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(X(from.x), Y(from.y))
        ctx.lineTo(X(pulling.pointer.x), Y(pulling.pointer.y))
        ctx.stroke()
        const reach = PIECE_RADIUS + 0.2 + power * 0.9
        const tipX = from.x + dx * reach
        const tipY = from.y + dy * reach
        ctx.strokeStyle = colour
        ctx.lineWidth = 3
        ctx.setLineDash([7, 6])
        ctx.beginPath()
        ctx.moveTo(X(from.x + dx * (PIECE_RADIUS + 0.03)), Y(from.y + dy * (PIECE_RADIUS + 0.03)))
        ctx.lineTo(X(tipX), Y(tipY))
        ctx.stroke()
        ctx.setLineDash([])
        // The arrow's head.
        const head = 0.07
        ctx.fillStyle = colour
        ctx.beginPath()
        ctx.moveTo(X(tipX + dx * head), Y(tipY + dy * head))
        ctx.lineTo(X(tipX - dy * head * 0.7), Y(tipY + dx * head * 0.7))
        ctx.lineTo(X(tipX + dy * head * 0.7), Y(tipY - dx * head * 0.7))
        ctx.closePath()
        ctx.fill()
        ctx.beginPath()
        ctx.arc(X(from.x), Y(from.y), PIECE_RADIUS * s + 9, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2)
        ctx.strokeStyle = colour
        ctx.lineWidth = 4
        ctx.stroke()
      }
    }
  }, [game, userId, peerId, turn, myTurn, lineupNow])

  // —— The frame loop: running only while a shot moves, a pull is made, or a goal shows ——

  // The ball sliding to its spot ahead of the piece that took a pass, once the shot has been played out.
  const settle = useRef<{ from: Spot; to: Spot; at: number } | null>(null)
  const looping = useRef(false)
  const frame = useRef<(now: number) => void>(() => undefined)
  const kick = useCallback(() => {
    if (looping.current) return
    looping.current = true
    requestAnimationFrame((now) => frame.current(now))
  }, [])

  useEffect(() => {
    frame.current = (now: number) => {
      const r = replay.current
      if (r && r.endedAt === null) {
        r.owed += Math.min(100, now - r.last)
        r.last = now
        const g = latest.current
        while (r.owed >= STEP_MS && r.endedAt === null) {
          r.owed -= STEP_MS
          const { hits, goal, trapped } = stepWorld(r.world)
          // A pass taken: the ball stops dead at the receiver's feet, with a soft touch.
          if (trapped !== null) playSound('tap', 0.8)
          r.steps += 1
          const ball = r.world[PIECES * 2]
          r.spin += (Math.hypot(ball.vx, ball.vy) * STEP) / BALL_RADIUS / 3
          for (const hit of hits) {
            if (now - r.knockedAt < KNOCK_GAP_MS || hit.power < 0.08) continue
            r.knockedAt = now
            if (hit.kind === 'wall') playSound('bump', Math.min(1.2, hit.power * 0.4))
            else playSound('clack', Math.min(2, 0.4 + hit.power * (hit.kind === 'post' ? 1 : 0.5)))
          }
          if (goal && g) {
            r.scorer = goal === 'top' ? g.challengerId : g.opponentId
            r.endedAt = now
            playSound('whistle')
            playSound('cheer')
            navigator.vibrate?.(r.scorer === userId ? [40, 60, 40] : 120)
            setGoalFlash({ n: r.n, mine: r.scorer === userId })
          } else if (stopped(r.world) || r.steps >= MOST_STEPS) {
            r.endedAt = now
          }
        }
      }
      // Done with a shot once it has ended, its goal has been seen, and the server has counted it.
      if (r && r.endedAt !== null && now - r.endedAt > (r.scorer ? GOAL_SHOW_MS : 120) && (latest.current?.shots ?? 0) >= r.n) {
        const kickOffAfter = r.scorer && latest.current?.status === 'active'
        // A pass that kept the turn: the ball slides from where the shot left it to its spot ahead of the receiver.
        const placed = latest.current?.lastShot?.n === r.n ? latest.current.lastShot.placed : null
        const ball = r.world[PIECES * 2]
        if (placed) settle.current = { from: { x: ball.x, y: ball.y }, to: placed, at: now }
        replay.current = null
        setMoving(false)
        setGoalFlash(null)
        if (kickOffAfter) playSound('whistle', 0.6)
      }
      if (settle.current && now - settle.current.at > SETTLE_MS) settle.current = null
      draw()
      if (replay.current || aim.current || settle.current) requestAnimationFrame((t) => frame.current(t))
      else looping.current = false
    }
  }, [draw, userId])

  // Drawn again whenever the game or the window changes.
  useEffect(() => {
    draw()
    const redraw = () => draw()
    window.addEventListener('resize', redraw)
    return () => window.removeEventListener('resize', redraw)
  }, [draw])

  /** Plays a shot out on the board: piece `piece` (0 to 9) from `start` at `shot`. */
  const play = useCallback(
    (n: number, start: Lineup, piece: number, shot: Spot) => {
      const g = latest.current
      if (!g) return
      // Started as the server starts it (shared/soccer.js), so a pass is taken at the same step here as there.
      const world = startShot(worldOf(start, g.challengerId, g.opponentId), piece, shot)
      replay.current = { n, world, steps: 0, spin: 0, owed: 0, last: performance.now(), endedAt: null, scorer: null, knockedAt: 0 }
      setMoving(true)
      kick()
    },
    [kick],
  )

  // The other player's shot (or mine, if this board did not send it): played out as it comes in.
  useOnChange(`${game?.id ?? ''}:${game?.shots ?? 0}`, (before) => {
    const g = latest.current
    if (!g?.lastShot || g.lastShot.n !== g.shots) return
    if (replay.current?.n === g.shots) return
    // A new game, or a board opened just now: drawn as it stands.
    if (!before.startsWith(`${g.id}:`)) return
    playSound('kick')
    play(g.shots, g.lastShot.start, g.lastShot.piece, g.lastShot.shot)
  })

  const party = useOutcome(game?.id, moving ? null : outcomeFor(game, userId))

  // —— Pulling and letting go ——

  const pointAt = (e: ReactPointerEvent<HTMLCanvasElement>): Spot => {
    const box = e.currentTarget.getBoundingClientRect()
    const s = box.width / (VIEW_HALF_W * 2)
    return { x: (e.clientX - box.left - box.width / 2) / (s * turn), y: (e.clientY - box.top - box.height / 2) / (s * turn) }
  }

  function down(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!myTurn || busy || replay.current || !game) return
    const at = pointAt(e)
    const mine = game.pieces[userId] ?? []
    let best = -1
    let nearest = PICK_REACH
    mine.forEach((p, i) => {
      const d = Math.hypot(p.x - at.x, p.y - at.y)
      if (d < nearest) {
        nearest = d
        best = i
      }
    })
    if (best < 0) return
    try {
      // Kept on the board while the finger pulls past its edge.
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A pointer the browser no longer knows (lifted already): the pull still works inside the board.
    }
    aim.current = { piece: best, pointer: at }
    playSound('tap')
    kick()
  }

  function move(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!aim.current) return
    aim.current = { ...aim.current, pointer: pointAt(e) }
  }

  async function up() {
    const pulled = aim.current
    aim.current = null
    draw()
    if (!pulled || !game) return
    const from = game.pieces[userId][pulled.piece]
    const pull = { x: from.x - pulled.pointer.x, y: from.y - pulled.pointer.y }
    const length = Math.hypot(pull.x, pull.y)
    const power = Math.min(1, length / PULL_FULL)
    if (power * MOST_SHOT < LEAST_SHOT * 1.3) return
    const shot = clampShot((pull.x / length) * power * MOST_SHOT, (pull.y / length) * power * MOST_SHOT)
    const index = (userId === game.challengerId ? 0 : PIECES) + pulled.piece
    // Played out at once from where everything stands: the server's answer is the same shot, worked out the same way.
    playSound('kick')
    navigator.vibrate?.(15)
    play(game.shots + 1, { pieces: game.pieces, ball: game.ball }, index, shot)
    await send(() => moveGame(peerId, 'soccer', game.id, { piece: pulled.piece, x: shot.x, y: shot.y }), true)
  }

  async function send(work: () => Promise<{ message: SocialMessage }>, shooting = false) {
    if (busy) return
    setBusy(true)
    setError('')
    onLocalChange()
    try {
      onGameMessage((await work()).message)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
      // The shot was refused: it never happened.
      if (shooting) {
        replay.current = null
        setMoving(false)
        draw()
      }
    } finally {
      setBusy(false)
    }
  }

  const mineGoals = game?.score[userId] ?? 0
  const theirGoals = game?.score[peerId] ?? 0
  let status = 'بازی را شروع کن؛ هر که دو گل بزند می‌برد'
  if (moving) status = goalFlash ? (goalFlash.mine ? 'گل زدی!' : `${them} گل زد`) : 'توپ در حرکت است…'
  else if (game?.status === 'finished') status = game.winner === userId ? 'بردی! 🏆' : 'باختی'
  else if (running) {
    // A pass (product owner, 2026-11-29): the same player shoots again, up to MOST_PASSES in a row.
    const passed = game.lastShot?.pass && game.lastShot.by === game.turnUserId ? game.lastShot.passes ?? 1 : 0
    const count = passed ? ` (${fa(passed)} از ${fa(MOST_PASSES)})` : ''
    if (myTurn) status = passed ? `پاس دادی${count}؛ دوباره بزن` : 'نوبت تو: مهره‌ات را به عقب بکش و رها کن'
    else status = passed ? `${them} پاس داد${count}؛ دوباره می‌زند` : `در انتظار ${them}`
  }

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running && !moving)
  return (
    <div className="soccer">
      {party && <Confetti />}
      <dl className="doz-score" aria-label="گل‌ها">
        <div className={mineGoals > theirGoals ? 'leading' : ''}>
          <dt>
            <span className={`ladders-dot ${teamOf(game, userId, userId)}`} aria-hidden /> تو
          </dt>
          <dd>{fa(mineGoals)}</dd>
        </div>
        <div className={theirGoals > mineGoals ? 'leading' : ''}>
          <dt>
            <span className={`ladders-dot ${teamOf(game, peerId, userId)}`} aria-hidden /> <bdi>{them}</bdi>
          </dt>
          <dd>{fa(theirGoals)}</dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className="soccer-stage" style={{ aspectRatio: String(VIEW_HALF_W / VIEW_HALF_H) }}>
        <canvas
          ref={canvas}
          className={`soccer-canvas${myTurn ? ' my-turn' : ''}`}
          role="img"
          aria-label={`زمین فوتبال از بالا؛ مهره‌های ${teamOf(game, userId, userId) === 'blue' ? 'آبی' : 'قرمز'} مال تو هستند و دروازهٔ تو پایین است`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => {
            aim.current = null
            draw()
          }}
        />
        {goalFlash && (
          <span key={goalFlash.n} className={`soccer-goal${goalFlash.mine ? ' mine' : ''}`} aria-live="assertive">
            گل!
          </span>
        )}
        {/* On the pitch itself, not under it: below the pitch a phone's message box could cover it. */}
        {!running && !moving && newGameReady && (
          <button type="button" className="btn btn-primary soccer-start" disabled={busy} onClick={() => send(() => startGame(peerId, 'soccer'))}>
            {game ? 'بازی جدید' : 'شروع بازی'}
          </button>
        )}
      </div>

      <p className="ttt-status" role="status">
        {status}
      </p>
    </div>
  )
}
