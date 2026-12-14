import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { CHECKERS, apply, continuing, handKey, mine, pips, turns, type Move, type Position, type Side } from '../../../shared/backgammon.js'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { BackgammonGame as BackgammonState, SocialMessage } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

// —— The board's layout, in units (a point is 1 wide). Each player sees their own home at the bottom right. ——

const FRAME = 0.4
const LEFT = FRAME
const BAR = 6.4
const RIGHT = 7.4
const RIGHT_END = 13.4
const TRAY = 13.7
const TRAY_END = 15
const BOARD_W = 15.4
const BOARD_H = 12.4
const TOP = FRAME
const BOTTOM = BOARD_H - FRAME
const POINT_DEPTH = 5
const R = 0.47
/** Checkers shown in a stack before the rest are told by a number on the top one. */
const STACK_SHOWN = 5
const SLAB = 0.3
const DIE = 1.05

/** How long each part is played (seconds): a throw tumbling, the first throw of a game, a checker moved. */
const ROLL_SECONDS = 0.9
const OPENING_SECONDS = 1.9
const THEIR_MOVE_SECONDS = 0.45
const MY_MOVE_SECONDS = 0.26
const NOTE_MS = 1600

const COLOURS = {
  c: { face: '#f6efe1', edge: '#cbbd9f', ring: '#e2d6bd', text: '#3a2d1f' },
  o: { face: '#2b2522', edge: '#120f0d', ring: '#433a35', text: '#f6efe1' },
}

type Spot = { x: number; y: number }
type Anim =
  | { kind: 'roll'; mine: boolean; dice: [number, number]; board: Position; passed: boolean; dur: number }
  | { kind: 'opening'; mine: number; theirs: number; board: Position; starterIsMe: boolean; dur: number }
  | { kind: 'move'; side: Side; before: Position; after: Position; move: Move; dur: number }

/** Where point `i` (the board's own numbering) is drawn for the player on `me`: its column's middle and which row. */
function column(i: number, me: Side) {
  const d = me === 'c' ? i : 23 - i
  if (d < 6) return { x: RIGHT_END - (d + 0.5), bottom: true }
  if (d < 12) return { x: BAR - (d - 6 + 0.5), bottom: true }
  if (d < 18) return { x: LEFT + (d - 12 + 0.5), bottom: false }
  return { x: RIGHT + (d - 18 + 0.5), bottom: false }
}

/** The middle of the `k`th checker (from the edge) on point `i`. */
function onPoint(i: number, k: number, me: Side): Spot {
  const { x, bottom } = column(i, me)
  const step = Math.min(k, STACK_SHOWN - 1) * R * 2
  return { x, y: bottom ? BOTTOM - R - step : TOP + R + step }
}

/** The `k`th checker of `side` on the bar: mine below the middle, the other's above. */
function onBar(side: Side, k: number, me: Side): Spot {
  const middle = BOARD_H / 2
  const step = (Math.min(k, 3) + 0.5) * R * 2 + 0.15
  return { x: (BAR + RIGHT) / 2, y: side === me ? middle + step - R : middle - step + R }
}

/** The `k`th checker of `side` borne off, a slab in the tray: mine from the bottom, the other's from the top. */
function inTray(side: Side, k: number, me: Side): Spot {
  return { x: (TRAY + TRAY_END) / 2, y: side === me ? BOTTOM - SLAB / 2 - k * SLAB : TOP + SLAB / 2 + k * SLAB }
}

/** Where a move's checker leaves from, and lands, on the board as it was before the move. */
function ends(pos: Position, side: Side, move: Move, me: Side): { from: Spot; to: Spot } {
  const from = move.from === 'bar' ? onBar(side, pos.bar[side] - 1, me) : onPoint(move.from, mine(pos, side, move.from) - 1, me)
  const to = move.to === 'off' ? inTray(side, pos.off[side], me) : onPoint(move.to, mine(pos, side, move.to), me)
  return { from, to }
}

/** The board with one of `side`'s checkers lifted from where `move` starts (it is drawn on its way). */
function lifted(pos: Position, side: Side, move: Move): Position {
  const next = { points: pos.points.slice(), bar: { ...pos.bar }, off: { ...pos.off } }
  if (move.from === 'bar') next.bar[side] -= 1
  else next.points[move.from] -= side === 'c' ? 1 : -1
  return next
}

const NO_MOVES: Move[] = []

type Props = ChatGameProps<BackgammonState> & {
  /** Whether the board is on screen: hidden, it stops drawing. */
  visible: boolean
}

/**
 * Backgammon inside a chat (product owner, 2026-11-25). The server throws the dice and judges each turn
 * (shared/backgammon.js); this board shows the throw tumbling, lights the checkers that may move and, once one is
 * picked, the points it may go to, slides it there, and sends the turn when it is done (with a way back, move by
 * move, until then). The other player's throw and moves are played back the same way, one checker at a time.
 */
export default function BackgammonGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange, visible }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [animating, setAnimating] = useState(false)
  const [note, setNote] = useState('')
  // How far this board has played the game (its throws and turns). A newer throw or turn in the game is held back
  // (the result, the confetti, my controls) until it has been played: shown when the checker lands, not before.
  const [played, setPlayed] = useState(() => ({ id: game?.id ?? '', rolls: game?.rolls ?? 0, turns: game?.turns ?? 0 }))
  if (game && played.id !== game.id) {
    // A game not seen before: from its first throw, if nothing has been played yet, so that throw is shown.
    const fresh = game.turns === 0 && !!game.lastRoll?.opening
    setPlayed({ id: game.id, rolls: fresh ? 0 : game.rolls, turns: game.turns })
  }
  const behind = !!game && played.id === game.id && (game.rolls > played.rolls || game.turns > played.turns)
  const showing = animating || behind
  // The moves made so far in this throw (kept with the throw they belong to), and the checker picked to move next.
  const [done, setDone] = useState<{ key: string; moves: Move[] }>({ key: '', moves: [] })
  const [picked, setPicked] = useState<number | 'bar' | null>(null)
  const them = peerName || 'حریف'
  const me: Side = game && userId === game.opponentId ? 'o' : 'c'
  const theirSide: Side = me === 'c' ? 'o' : 'c'
  const running = game?.status === 'active'
  // The moves in hand belong to one throw of one turn: once the turn is played (the board the server sends already
  // holds those moves) they are in hand no more (shared/backgammon.js's handKey).
  const throwKey = game ? handKey(game) : ''
  const made = useMemo(() => (done.key === throwKey ? done.moves : NO_MOVES), [done, throwKey])
  const myTurn = running && game.turnUserId === userId && !showing && !busy
  const toPlay = myTurn && game.dice ? game.dice : null

  // The turns the rules allow with this throw, those that go on from the moves made, and the next moves they offer.
  const allowed = useMemo(() => (toPlay && game ? turns(game.board, me, toPlay) : []), [toPlay, game, me])
  const options = useMemo(() => continuing(allowed, made), [allowed, made])
  const next = useMemo(() => options.filter((t) => t.length > made.length).map((t) => t[made.length]), [options, made])
  const sources = useMemo(() => [...new Set(next.map((m) => m.from))], [next])
  const complete = !!toPlay && made.length > 0 && options.length > 0 && options.every((t) => t.length === made.length)
  // With only one checker that may move (one on the bar, say), it is picked already.
  const chosen = picked !== null && sources.includes(picked) ? picked : sources.length === 1 ? sources[0] : null
  const targets = useMemo(() => next.filter((m) => m.from === chosen), [next, chosen])
  const position = useMemo(() => (game ? made.reduce((pos, m) => apply(pos, me, m), game.board) : null), [game, made, me])

  const canvas = useRef<HTMLCanvasElement>(null)
  const queue = useRef<Anim[]>([])
  const current = useRef<{ anim: Anim; at: number } | null>(null)
  const latest = useRef({ game, position, me, chosen, sources, targets, made, toPlay, userId, them })
  useEffect(() => {
    latest.current = { game, position, me, chosen, sources, targets, made, toPlay, userId, them }
  })
  // Whether the drawing has something playing (it tells React when that starts and ends), and the note's timer.
  const animatingRef = useRef(false)
  const noteTimer = useRef(0)

  const enqueue = useCallback((anims: Anim[]) => {
    queue.current.push(...anims)
  }, [])

  const showNote = useCallback((text: string) => {
    setNote(text)
    window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setNote(''), NOTE_MS)
  }, [])
  useEffect(() => () => window.clearTimeout(noteTimer.current), [])

  // —— What happened since last seen (the other's throw and moves, my own throw coming back): played in order. ——
  const seen = useRef<{ id: string; rolls: number; turns: number } | null>(null)
  useLayoutEffect(() => {
    const g = game
    if (!g) return
    const before = seen.current
    seen.current = { id: g.id, rolls: g.rolls, turns: g.turns }
    if (!before || before.id !== g.id) {
      // A game not seen before: its first throw (one die each) shown if nothing has been played yet.
      if (g.turns === 0 && g.lastRoll?.opening && g.status === 'active') {
        const theirId = userId === g.challengerId ? g.opponentId : g.challengerId
        enqueue([
          { kind: 'opening', mine: g.opening[userId], theirs: g.opening[theirId], board: g.board, starterIsMe: g.turnUserId === userId, dur: OPENING_SECONDS },
        ])
      }
      return
    }
    const anims: Anim[] = []
    const rolled = g.rolls > before.rolls && g.lastRoll
    const turned = g.turns > before.turns && g.lastTurn
    const theirTurn = turned && g.lastTurn && g.lastTurn.by !== userId ? g.lastTurn : null
    if (rolled && g.lastRoll) {
      // The throw, on the board as it stood before any moves made with it.
      const board = theirTurn && g.lastRoll.by === theirTurn.by ? theirTurn.before : g.board
      anims.push({ kind: 'roll', mine: g.lastRoll.by === userId, dice: g.lastRoll.dice, board, passed: g.lastRoll.passed, dur: ROLL_SECONDS })
    }
    if (theirTurn) {
      const side: Side = theirTurn.by === g.challengerId ? 'c' : 'o'
      let pos = theirTurn.before
      for (const move of theirTurn.moves) {
        const after = apply(pos, side, move)
        anims.push({ kind: 'move', side, before: pos, after, move, dur: THEIR_MOVE_SECONDS })
        pos = after
      }
    }
    enqueue(anims)
  }, [game, userId, enqueue])

  const party = useOutcome(game?.id, showing ? null : outcomeFor(game, userId))

  // —— My moves ——

  function tap(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!toPlay || showing || !position || !game) return
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width) * BOARD_W
    const y = ((e.clientY - box.top) / box.height) * BOARD_H
    const hit = whereIs(x, y, me)
    if (hit === null) return setPicked(null)
    // A target of the picked checker: moved there (with the smaller die, if two would do, to keep the larger).
    if (chosen !== null) {
      const move = targets.filter((m) => m.to === hit).sort((a, b) => a.die - b.die)[0]
      if (move) {
        const after = apply(position, me, move)
        enqueue([{ kind: 'move', side: me, before: position, after, move, dur: MY_MOVE_SECONDS }])
        setDone({ key: throwKey, moves: [...made, move] })
        setPicked(null)
        return
      }
    }
    if (hit !== 'off' && sources.includes(hit)) {
      playSound('tap')
      setPicked(hit === chosen && sources.length > 1 ? null : hit)
    } else setPicked(null)
  }

  function undo() {
    if (!made.length || showing) return
    playSound('tap')
    setDone({ key: throwKey, moves: made.slice(0, -1) })
    setPicked(null)
  }

  async function send(body: Record<string, unknown>, fallback: string) {
    if (!game) return
    setBusy(true)
    setError('')
    onLocalChange()
    try {
      const { message } = await moveGame(peerId, 'backgammon', game.id, body)
      onGameMessage(message as SocialMessage)
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  const roll = () => send({ roll: true }, 'تاس ریخته نشد')
  const finishTurn = () => send({ moves: made.map(({ from, to, die }) => ({ from, to, die })) }, 'حرکت ثبت نشد')

  async function newGame() {
    setBusy(true)
    setError('')
    onLocalChange()
    try {
      onGameMessage((await startGame(peerId, 'backgammon')).message)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  // —— Drawing, every frame while on screen: the board, the checkers, the dice, and whatever is being played. ——

  const draw = useCallback(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    const now = latest.current
    if (!el || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const cw = el.clientWidth
    const ch = el.clientHeight
    if (el.width !== Math.round(cw * ratio) || el.height !== Math.round(ch * ratio)) {
      el.width = Math.round(cw * ratio)
      el.height = Math.round(ch * ratio)
    }
    const t = performance.now() / 1000

    // The animation being played: the next one started when the last ends, its sounds at its start and end.
    const startAnim = (anim: Anim) => {
      if (anim.kind === 'roll' || anim.kind === 'opening') {
        playSound('roll')
        setNote('')
      }
    }
    const finishAnim = (anim: Anim) => {
      if (anim.kind === 'roll' || anim.kind === 'opening') {
        playSound('land')
        if (anim.kind === 'roll' && anim.dice[0] === anim.dice[1]) playSound('six')
        if (anim.kind === 'opening') showNote(anim.starterIsMe ? 'تو شروع می‌کنی' : `${now.them} شروع می‌کند`)
        if (anim.kind === 'roll' && anim.passed) showNote(anim.mine ? 'حرکتی نداری؛ نوبت رد شد' : `${now.them} حرکتی نداشت`)
        return
      }
      const hit = anim.move.to !== 'off' && anim.before.points[anim.move.to] === (anim.side === 'c' ? -1 : 1)
      playSound(anim.move.to === 'off' ? 'bear' : 'checker', 0.9 + Math.random() * 0.2)
      if (hit) {
        playSound('clack', 1.2)
        navigator.vibrate?.(25)
      }
    }
    let cur = current.current
    if (cur && t - cur.at >= cur.anim.dur) {
      finishAnim(cur.anim)
      cur = current.current = null
    }
    if (!cur && queue.current.length) {
      const anim = queue.current.shift() as Anim
      cur = current.current = { anim, at: t }
      startAnim(anim)
      if (!animatingRef.current) {
        animatingRef.current = true
        setAnimating(true)
      }
    }
    if (!cur && !queue.current.length) {
      // All played: the board has caught up with the game.
      const g = now.game
      if (animatingRef.current) {
        animatingRef.current = false
        setAnimating(false)
      }
      if (g) setPlayed((p) => (p.id === g.id && (p.rolls !== g.rolls || p.turns !== g.turns) ? { id: g.id, rolls: g.rolls, turns: g.turns } : p))
    }
    const q = cur ? Math.min(1, (t - cur.at) / cur.anim.dur) : 1

    const me = now.me
    const g = now.game
    let board: Position | null = now.position
    let mover: { side: Side; at: Spot } | null = null
    if (cur?.anim.kind === 'move') {
      const { before, side, move } = cur.anim
      board = lifted(before, side, move)
      const { from, to } = ends(before, side, move, me)
      const ease = q < 0.5 ? 2 * q * q : 1 - (-2 * q + 2) ** 2 / 2
      mover = { side, at: { x: from.x + (to.x - from.x) * ease, y: from.y + (to.y - from.y) * ease - Math.sin(Math.PI * q) * 0.9 } }
    } else if (cur) board = cur.anim.board

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, cw, ch)
    ctx.save()
    ctx.scale(cw / BOARD_W, ch / BOARD_H)
    drawBoard(ctx)
    if (board) {
      const playing = !cur && !!now.toPlay
      // The points the picked checker may go to: a light on the point, a ring where it would land.
      if (playing) {
        for (const m of now.targets) {
          if (m.to === 'off') {
            ctx.fillStyle = `rgba(126, 227, 107, ${0.25 + 0.15 * Math.sin(t * 5)})`
            ctx.fillRect(TRAY, TOP, TRAY_END - TRAY, BOTTOM - TOP)
            continue
          }
          const { x, bottom } = column(m.to, me)
          const glow = ctx.createLinearGradient(0, bottom ? BOTTOM : TOP, 0, bottom ? BOTTOM - POINT_DEPTH : TOP + POINT_DEPTH)
          glow.addColorStop(0, 'rgba(126, 227, 107, 0.55)')
          glow.addColorStop(1, 'rgba(126, 227, 107, 0)')
          ctx.fillStyle = glow
          ctx.fillRect(x - 0.5, bottom ? BOTTOM - POINT_DEPTH : TOP, 1, POINT_DEPTH)
          const land = onPoint(m.to, mine(board, me, m.to), me)
          ctx.strokeStyle = `rgba(126, 227, 107, ${0.7 + 0.3 * Math.sin(t * 5)})`
          ctx.lineWidth = 0.08
          ctx.setLineDash([0.18, 0.12])
          ctx.beginPath()
          ctx.arc(land.x, land.y, R * 0.92, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
        }
      }
      drawCheckers(ctx, board, me)
      // The checkers that may move: a gold ring on each top one, the picked one lifted and bright.
      if (playing) {
        for (const from of now.sources) {
          const spot = from === 'bar' ? onBar(me, board.bar[me] - 1, me) : onPoint(from, mine(board, me, from) - 1, me)
          const isPicked = from === now.chosen
          ctx.strokeStyle = isPicked ? '#ffd34d' : `rgba(255, 211, 77, ${0.45 + 0.35 * Math.sin(t * 4)})`
          ctx.lineWidth = isPicked ? 0.12 : 0.07
          ctx.beginPath()
          ctx.arc(spot.x, spot.y, R + 0.04, 0, Math.PI * 2)
          ctx.stroke()
        }
      }
      if (mover) drawChecker(ctx, mover.at, mover.side, 1.12)
    }

    // The dice: tumbling while thrown, then on the thrower's half; those used dimmed.
    if (cur?.anim.kind === 'roll') {
      const a = cur.anim
      drawThrow(ctx, a.dice, a.mine, t - cur.at, a.dur)
    } else if (cur?.anim.kind === 'opening') {
      const a = cur.anim
      const since = t - cur.at
      drawTumbling(ctx, a.mine, { x: (RIGHT + RIGHT_END) / 2, y: BOARD_H / 2 }, since, 1.1, 0)
      drawTumbling(ctx, a.theirs, { x: (LEFT + BAR) / 2, y: BOARD_H / 2 }, since, 1.1, 1)
    } else if (g?.status === 'active' && g.dice) {
      const mineToPlay = g.turnUserId === now.userId
      const used = mineToPlay ? now.made.map((m) => m.die) : []
      drawDiceAt(ctx, g.dice, mineToPlay, used)
    }
    ctx.restore()
  }, [showNote])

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

  const board = game?.board
  const offOf = (side: Side) => board?.off[side] ?? 0
  const pipsOf = (side: Side) => (board ? pips(board, side) : 167)
  let status = ''
  if (note) status = note
  else if (game?.status === 'finished' && !showing) {
    const mars = (game.winKind ?? 1) >= 2 ? ' · مارس!' : ''
    status = (game.winner === userId ? 'بردی! 🏆' : 'باختی') + mars
  } else if (running && !showing && game.turnUserId !== userId) status = `نوبت ${them}`

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running && !showing)
  return (
    <div className="backgammon">
      {party && <Confetti />}
      <dl className="doz-score backgammon-score" aria-label="مهره‌های بیرون‌رفته">
        <div className={game?.turnUserId === userId ? 'leading' : ''}>
          <dt>
            <span className={`bg-dot ${me}`} aria-hidden /> تو
          </dt>
          <dd>
            <small>
              مانده {fa(pipsOf(me))}، بیرون {fa(offOf(me))} از {fa(CHECKERS)}
            </small>
          </dd>
        </div>
        <div className={game?.turnUserId === peerId ? 'leading' : ''}>
          <dt>
            <span className={`bg-dot ${theirSide}`} aria-hidden /> <bdi>{them}</bdi>
          </dt>
          <dd>
            <small>
              مانده {fa(pipsOf(theirSide))}، بیرون {fa(offOf(theirSide))} از {fa(CHECKERS)}
            </small>
          </dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className="backgammon-stage">
        <canvas
          ref={canvas}
          className="backgammon-canvas"
          role="img"
          aria-label="صفحهٔ تخته نرد؛ خانهٔ تو پایین سمت راست است. مهره‌ای را لمس کن، بعد خانه‌ای را که روشن شده"
          onPointerDown={tap}
        />
        {/* The board's own buttons, on the board, where no message box can cover them. */}
        {myTurn && !game.dice && (
          <button type="button" className="btn btn-primary bg-roll" onClick={roll}>
            🎲 تاس بریز
          </button>
        )}
        {myTurn && game.dice && (made.length > 0 || complete) && (
          <div className="bg-actions">
            {made.length > 0 && (
              <button type="button" className="btn btn-ghost bg-undo" onClick={undo} aria-label="برگرداندن آخرین حرکت">
                ↶
              </button>
            )}
            {complete && (
              <button type="button" className="btn btn-primary" onClick={finishTurn}>
                تأیید
              </button>
            )}
          </div>
        )}
        {!running && !showing && newGameReady && (
          <button type="button" className="btn btn-primary bg-start" disabled={busy} onClick={newGame}>
            {game ? 'بازی جدید' : 'شروع بازی'}
          </button>
        )}
        {status && (
          <p className="bg-status" role="status">
            {status}
          </p>
        )}
      </div>
    </div>
  )
}

/** What a tap at (x, y) on the board is on: a point (the board's numbering), the bar, the tray ('off'), or nothing. */
function whereIs(x: number, y: number, me: Side): number | 'bar' | 'off' | null {
  if (x >= TRAY - 0.15 && x <= TRAY_END + 0.2) return 'off'
  if (x >= BAR && x <= RIGHT) return 'bar'
  const bottom = y > BOARD_H / 2
  let d: number
  if (x >= RIGHT && x < RIGHT_END) d = bottom ? Math.floor(RIGHT_END - x) : 18 + Math.floor(x - RIGHT)
  else if (x >= LEFT && x < BAR) d = bottom ? 6 + Math.floor(BAR - x) : 12 + Math.floor(x - LEFT)
  else return null
  return me === 'c' ? d : 23 - d
}

// —— The pieces of the picture ——

/** The same "random" numbers each time, so the wood's grain stays put. */
const GRAIN = (() => {
  let s = 7
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  return Array.from({ length: 46 }, () => ({ y: rand() * BOARD_H, bend: rand() * 0.25, w: 0.015 + rand() * 0.03, a: 0.08 + rand() * 0.12 }))
})()

function drawBoard(ctx: CanvasRenderingContext2D) {
  // The walnut frame, with its grain.
  const wood = ctx.createLinearGradient(0, 0, BOARD_W, BOARD_H)
  wood.addColorStop(0, '#6b3d1e')
  wood.addColorStop(0.5, '#5a3218')
  wood.addColorStop(1, '#4a2812')
  ctx.fillStyle = wood
  ctx.beginPath()
  ctx.roundRect(0, 0, BOARD_W, BOARD_H, 0.45)
  ctx.fill()
  for (const line of GRAIN) {
    ctx.strokeStyle = `rgba(30, 14, 4, ${line.a})`
    ctx.lineWidth = line.w
    ctx.beginPath()
    ctx.moveTo(0, line.y)
    ctx.bezierCurveTo(BOARD_W * 0.3, line.y + line.bend, BOARD_W * 0.7, line.y - line.bend, BOARD_W, line.y + line.bend * 0.5)
    ctx.stroke()
  }
  // The two halves' fields, the bar between them, and the tray.
  for (const [x0, x1] of [
    [LEFT, BAR],
    [RIGHT, RIGHT_END],
  ]) {
    const felt = ctx.createLinearGradient(0, TOP, 0, BOTTOM)
    felt.addColorStop(0, '#e8d3a6')
    felt.addColorStop(0.5, '#f0dfba')
    felt.addColorStop(1, '#e3cc9c')
    ctx.fillStyle = felt
    ctx.fillRect(x0, TOP, x1 - x0, BOTTOM - TOP)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)'
    ctx.lineWidth = 0.05
    ctx.strokeRect(x0, TOP, x1 - x0, BOTTOM - TOP)
  }
  ctx.fillStyle = 'rgba(20, 8, 2, 0.35)'
  ctx.fillRect(TRAY, TOP, TRAY_END - TRAY, BOTTOM - TOP)
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)'
  ctx.lineWidth = 0.05
  ctx.strokeRect(TRAY, TOP, TRAY_END - TRAY, BOTTOM - TOP)
  // The points: long triangles, red and dark in turn, each with a soft edge.
  for (let k = 0; k < 24; k += 1) {
    const bottom = k < 12
    const d = k
    const x = d < 6 ? RIGHT_END - (d + 0.5) : d < 12 ? BAR - (d - 6 + 0.5) : d < 18 ? LEFT + (d - 12 + 0.5) : RIGHT + (d - 18 + 0.5)
    const base = bottom ? BOTTOM : TOP
    const tip = bottom ? BOTTOM - POINT_DEPTH : TOP + POINT_DEPTH
    const red = k % 2 === 0
    const fill = ctx.createLinearGradient(0, base, 0, tip)
    fill.addColorStop(0, red ? '#a83a2f' : '#2f3b52')
    fill.addColorStop(1, red ? '#c4553f' : '#46546f')
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.moveTo(x - 0.47, base)
    ctx.lineTo(x, tip)
    ctx.lineTo(x + 0.47, base)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)'
    ctx.lineWidth = 0.03
    ctx.stroke()
  }
  // The bar's hinge, in brass.
  ctx.fillStyle = '#b8924a'
  for (const y of [BOARD_H * 0.25, BOARD_H * 0.75]) {
    ctx.fillRect((BAR + RIGHT) / 2 - 0.12, y - 0.4, 0.24, 0.8)
  }
}

function drawCheckers(ctx: CanvasRenderingContext2D, pos: Position, me: Side) {
  for (let i = 0; i < 24; i += 1) {
    const n = Math.abs(pos.points[i])
    if (!n) continue
    const side: Side = pos.points[i] > 0 ? 'c' : 'o'
    for (let k = 0; k < Math.min(n, STACK_SHOWN); k += 1) drawChecker(ctx, onPoint(i, k, me), side)
    if (n > STACK_SHOWN) label(ctx, onPoint(i, STACK_SHOWN - 1, me), n, side)
  }
  for (const side of ['c', 'o'] as const) {
    const onTheBar = pos.bar[side]
    for (let k = 0; k < Math.min(onTheBar, 4); k += 1) drawChecker(ctx, onBar(side, k, me), side)
    if (onTheBar > 4) label(ctx, onBar(side, 3, me), onTheBar, side)
    for (let k = 0; k < pos.off[side]; k += 1) {
      const spot = inTray(side, k, me)
      const slab = ctx.createLinearGradient(spot.x - 0.6, 0, spot.x + 0.6, 0)
      slab.addColorStop(0, COLOURS[side].edge)
      slab.addColorStop(0.5, COLOURS[side].face)
      slab.addColorStop(1, COLOURS[side].edge)
      ctx.fillStyle = slab
      ctx.beginPath()
      ctx.roundRect(spot.x - 0.55, spot.y - SLAB / 2 + 0.02, 1.1, SLAB - 0.04, 0.06)
      ctx.fill()
    }
  }
}

/** One checker: its shadow, its face lit from the top left, a groove ring and a raised middle. */
function drawChecker(ctx: CanvasRenderingContext2D, at: Spot, side: Side, scale = 1) {
  const c = COLOURS[side]
  const r = R * scale
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)'
  ctx.beginPath()
  ctx.arc(at.x + 0.05 * scale, at.y + 0.07 * scale, r, 0, Math.PI * 2)
  ctx.fill()
  const face = ctx.createRadialGradient(at.x - r * 0.35, at.y - r * 0.4, r * 0.1, at.x, at.y, r)
  face.addColorStop(0, side === 'c' ? '#ffffff' : '#5a4f49')
  face.addColorStop(0.55, c.face)
  face.addColorStop(1, c.edge)
  ctx.fillStyle = face
  ctx.beginPath()
  ctx.arc(at.x, at.y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = c.ring
  ctx.lineWidth = 0.045 * scale
  ctx.beginPath()
  ctx.arc(at.x, at.y, r * 0.66, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.lineWidth = 0.025 * scale
  ctx.beginPath()
  ctx.arc(at.x, at.y, r - 0.02, 0, Math.PI * 2)
  ctx.stroke()
}

/** How many stand in a stack, on its top checker. */
function label(ctx: CanvasRenderingContext2D, at: Spot, n: number, side: Side) {
  ctx.fillStyle = COLOURS[side].text
  ctx.font = `700 ${R * 1.05}px Pelak, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(fa(n), at.x, at.y + 0.03)
}

/** Where the dice rest on a half: the thrower's (mine on the right, the other's on the left). */
const diceSpots = (mine: boolean): [Spot, Spot] => {
  const cx = mine ? (RIGHT + RIGHT_END) / 2 : (LEFT + BAR) / 2
  return [
    { x: cx - 0.85, y: BOARD_H / 2 },
    { x: cx + 0.85, y: BOARD_H / 2 },
  ]
}

function drawDiceAt(ctx: CanvasRenderingContext2D, dice: [number, number], mine: boolean, used: number[]) {
  const left = used.slice()
  const doubles = dice[0] === dice[1]
  diceSpots(mine).forEach((spot, k) => {
    // A die is spent when its number has been used (a double: two uses each).
    let spent = false
    if (doubles) spent = used.length >= (k + 1) * 2
    else {
      const at = left.indexOf(dice[k])
      if (at >= 0) {
        spent = true
        left.splice(at, 1)
      }
    }
    drawDie(ctx, spot, dice[k], 0, spent ? 0.35 : 1)
  })
  if (doubles && mine) {
    // A double: its four uses as four small marks under the dice.
    const [a, b] = diceSpots(mine)
    for (let k = 0; k < 4; k += 1) {
      ctx.fillStyle = k < used.length ? 'rgba(60, 40, 20, 0.25)' : '#ffd34d'
      ctx.beginPath()
      ctx.arc((a.x + b.x) / 2 - 0.45 + k * 0.3, BOARD_H / 2 + DIE * 0.85, 0.09, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/** A throw: both dice tumbling in from the thrower's side and settling on their numbers. */
function drawThrow(ctx: CanvasRenderingContext2D, dice: [number, number], mine: boolean, since: number, dur: number) {
  diceSpots(mine).forEach((spot, k) => drawTumbling(ctx, dice[k], spot, since, dur, k))
}

/** One die thrown to `rest`: in from the side, bouncing, turning, its face changing until it lands. */
function drawTumbling(ctx: CanvasRenderingContext2D, value: number, rest: Spot, since: number, dur: number, k: number) {
  const q = Math.min(1, since / dur)
  const fall = 1 - q
  const bounce = Math.abs(Math.sin(q * Math.PI * 3)) * fall * 1.1
  const at = { x: rest.x + fall * (k ? 2.2 : -2.2) * (0.6 + 0.4 * fall), y: rest.y - bounce }
  const face = q >= 1 ? value : 1 + (Math.floor(since * 14 + k * 3) % 6)
  drawDie(ctx, at, face, fall * (k ? -5 : 6), 1)
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
}

/** A die: an ivory cube seen from above, rounded, shaded, with its spots (the one red). */
function drawDie(ctx: CanvasRenderingContext2D, at: Spot, value: number, turn: number, alpha: number) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(at.x, at.y)
  ctx.rotate(turn)
  const h = DIE / 2
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)'
  ctx.beginPath()
  ctx.roundRect(-h + 0.08, -h + 0.1, DIE, DIE, 0.2)
  ctx.fill()
  const body = ctx.createLinearGradient(-h, -h, h, h)
  body.addColorStop(0, '#fffdf6')
  body.addColorStop(1, '#e4dccb')
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.roundRect(-h, -h, DIE, DIE, 0.2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)'
  ctx.lineWidth = 0.03
  ctx.stroke()
  ctx.fillStyle = value === 1 ? '#b8302a' : '#1d1d22'
  for (const [px, py] of PIPS[value] ?? []) {
    ctx.beginPath()
    ctx.arc(px * DIE * 0.27, py * DIE * 0.27, value === 1 ? 0.13 : 0.095, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}
