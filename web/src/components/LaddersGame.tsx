import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { rollLadders, startLadders } from '../api'
import { playSound } from '../sound'
import type { LaddersGame as LaddersState, LaddersRoll, SocialMessage, User } from '../types'
import Confetti from './Confetti'
import { outcomeFor, teamOf, useNewGameReady, useOutcome, type Team } from './useGameRequest'

// The board is the server's: the same jumps as `LADDERS_JUMPS` there. Here they are only drawn.
const SIDE = 10
const LAST_SQUARE = SIDE * SIDE
const LADDERS: [number, number][] = [
  [4, 14],
  [9, 31],
  [20, 38],
  [28, 84],
  [40, 59],
  [51, 67],
  [63, 81],
  [71, 91],
]
const SNAKES: [number, number][] = [
  [17, 7],
  [54, 34],
  [62, 19],
  [64, 60],
  [87, 24],
  [93, 73],
  [95, 75],
  [99, 78],
]
const LADDER_FEET = new Set(LADDERS.map(([from]) => from))
const SNAKE_HEADS = new Set(SNAKES.map(([from]) => from))

/** How a roll is played out on the board (milliseconds): the die tumbling, each square walked, a ladder or snake. */
const ROLL_MS = 800
const FACE_MS = 75
const SETTLE_MS = 250
const STEP_MS = 190
const JUMP_MS = 750
/** After a six of mine has been played out, the pause before the die is thrown again by itself (milliseconds). */
const AGAIN_MS = 500

/** Which of the die's nine spots (a 3 x 3 grid, row by row) each face shows. */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
}

/**
 * Where a square's centre is, in percent of the board. Square 1 is bottom-left; each row runs the other way
 * from the one under it, as on a real board.
 */
function centreOf(square: number) {
  const row = Math.floor((square - 1) / SIDE)
  const along = (square - 1) % SIDE
  const col = row % 2 === 0 ? along : SIDE - 1 - along
  const step = 100 / SIDE
  return { x: col * step + step / 2, y: (SIDE - 1 - row) * step + step / 2 }
}

const fa = (n: number) => n.toLocaleString('fa-IR')

/** A face of the die other than `face`, so each change while it tumbles shows. */
const otherFace = (face: number) => ((face + Math.floor(Math.random() * 5)) % 6) + 1

/** A roll being played out: the face the die shows, and where the piece that moved is so far. */
type Showing = { roll: LaddersRoll; stage: 'rolling' | 'walking' | 'jumping'; face: number; at: number; six: boolean }

/** The die: a rounded square with its spots, in the colour of whoever threw it; tumbling while `rolling`. */
function Die({ face, rolling, team }: { face: number; rolling: boolean; team: Team }) {
  return (
    <span className={`ladders-die ${team}${rolling ? ' rolling' : ''}`} role="img" aria-label={`تاس: ${fa(face)}`}>
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} className={PIPS[face]?.includes(i) ? 'on' : ''} />
      ))}
    </span>
  )
}

type Props = {
  peerId: string
  peerName?: string
  user: User
  /** The conversation's latest snakes-and-ladders game, from the chat page. */
  game: LaddersState | null
  /** Hands a game message the server returned to the chat page, which owns the message list. */
  onGameMessage: (message: SocialMessage) => void
  /** Tells the chat page a move is on its way, so a thread read that started before it is dropped. */
  onLocalChange: () => void
}

/**
 * Snakes and ladders inside a chat. Everything that decides the game happens on the server (the die included);
 * this draws the board and the two pieces where the server says they are, and asks for a roll. Each roll seen
 * while the board is open is played out, mine as the other player's: the die tumbles and lands, the piece walks
 * square by square, then climbs its ladder or slides down its snake, each with its sound. Rolls that come in
 * while one is being played out wait their turn, so none is cut short. A six has its own sound and word, and
 * after one of mine has been played out the die is thrown again by itself.
 */
export default function LaddersGame({ peerId, peerName, user, game, onGameMessage, onLocalChange }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showing, setShowing] = useState<Showing | null>(null)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === user.id
  const last = game?.lastRoll ?? null

  // Each new roll, played out in turn: the board as it was when opened is drawn as it is. Rolls that come in while
  // one is being played out wait in `queue`. Run before the screen is painted, so a piece is never seen on its new
  // square before it has walked there.
  const rollKey = game ? `${game.id}:${last?.at ?? ''}` : ''
  const seenKey = useRef<string | null>(null)
  const latest = useRef({ last, game, myTurn })
  const queue = useRef<LaddersRoll[]>([])
  const playingOut = useRef(false)
  const timers = useRef<number[]>([])
  // The rolls waiting, as drawn (the queue's copy, so a change draws the board again).
  const [waiting, setWaiting] = useState<LaddersRoll[]>([])
  const playNextRef = useRef<() => void>(() => undefined)
  const againRef = useRef<() => void>(() => undefined)
  useLayoutEffect(() => {
    latest.current = { last, game, myTurn }
  })
  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer)
    },
    [],
  )

  /** Plays the next roll waiting, if none is being played: the die, the walk, any ladder or snake. */
  const playNext = useCallback(() => {
    if (playingOut.current) return
    const roll = queue.current.shift()
    setWaiting([...queue.current])
    if (!roll) {
      setShowing(null)
      return
    }
    playingOut.current = true
    const at = (ms: number, work: () => void) => timers.current.push(window.setTimeout(work, ms))
    const six = roll.value === 6
    let face = otherFace(roll.value)
    setShowing({ roll, stage: 'rolling', face, at: roll.from, six: false })
    playSound('roll')
    for (let t = FACE_MS; t < ROLL_MS; t += FACE_MS) {
      at(t, () => {
        face = otherFace(face)
        setShowing((s) => s && { ...s, face })
      })
    }
    at(ROLL_MS, () => {
      setShowing((s) => s && { ...s, face: roll.value, stage: 'walking', six })
      playSound(six ? 'six' : 'land')
      if (six) navigator.vibrate?.([20, 40, 20])
    })
    let time = ROLL_MS + SETTLE_MS + (six ? SETTLE_MS : 0)
    const steps = roll.landed - roll.from
    for (let i = 1; i <= steps; i += 1) {
      at(time, () => {
        setShowing((s) => s && { ...s, at: roll.from + i })
        playSound('step', 1 + i * 0.07)
      })
      time += STEP_MS
    }
    // Too many to fit before the last square: the piece stays, with a flat note.
    if (steps === 0) at(time, () => playSound('draw'))
    if (roll.via) {
      time += SETTLE_MS
      at(time, () => {
        setShowing((s) => s && { ...s, at: roll.to, stage: 'jumping' })
        playSound(roll.via === 'ladder' ? 'ladder' : 'snake')
      })
      time += JUMP_MS
    }
    at(time + SETTLE_MS, () => {
      playingOut.current = false
      if (queue.current.length) {
        playNextRef.current()
        return
      }
      setShowing(null)
      // A six of mine, played out, with the game still on and the turn still mine: the die again, by itself.
      const now = latest.current
      if (six && roll.userId === user.id && now.myTurn && now.last?.at === roll.at) at(AGAIN_MS, () => againRef.current())
    })
  }, [user.id])
  useLayoutEffect(() => {
    playNextRef.current = playNext
  })

  useLayoutEffect(() => {
    const before = seenKey.current
    seenKey.current = rollKey
    const roll = latest.current.last
    // Opened just now, or the thread still loading: drawn as it is.
    if (before === null || before === '' || before === rollKey || !roll) return
    queue.current.push(roll)
    // Drawn again now, so a piece whose roll is waiting stays where it was.
    setWaiting([...queue.current])
    playNextRef.current()
  }, [rollKey])

  // The win or loss, once the last roll has been played out.
  const party = useOutcome(game?.id, showing || waiting.length ? null : outcomeFor(game, user.id))

  async function ask(work: () => Promise<{ message: SocialMessage }>) {
    if (busy) return
    setBusy(true)
    setError('')
    onLocalChange()
    try {
      onGameMessage((await work()).message)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  // Where each piece is drawn: the one being moved where its walk has got to; one with a roll still waiting where it
  // was before that roll; else where the server says.
  const placeOf = (id: string) => {
    if (showing && showing.roll.userId === id) return showing.at
    const pending = waiting.find((r) => r.userId === id)
    return pending ? pending.from : (game?.positions[id] ?? 0)
  }
  const rollNow = () => {
    if (game) ask(() => rollLadders(peerId, game.id))
  }
  useEffect(() => {
    againRef.current = rollNow
  })
  const mine = placeOf(user.id)
  const theirs = placeOf(peerId)
  const roller = showing?.roll.userId ?? last?.userId
  const iRolled = roller === user.id

  let status = 'برای شروع، بازی را آغاز کن'
  if (showing) {
    if (showing.stage === 'rolling') status = iRolled ? 'تاس انداختی…' : `${them} تاس انداخت…`
    else if (showing.six) status = iRolled ? 'شش آوردی! 🎲 دوباره می‌اندازی' : `${them} شش آورد! دوباره می‌اندازد`
    else status = iRolled ? `${fa(showing.roll.value)} آوردی` : `${them} ${fa(showing.roll.value)} آورد`
  } else if (game?.status === 'finished') status = game.winner === user.id ? 'بردی! 🏆' : 'باختی'
  else if (running) status = myTurn ? 'نوبت تو: تاس بنداز' : `در انتظار ${them}`

  // What the last roll did, in words: who rolled what, and any ladder or snake it met. Shown once played out.
  let lastLine = ''
  if (last && !showing) {
    lastLine = `${last.userId === user.id ? 'تو' : them} ${fa(last.value)} آورد`
    if (last.landed === last.from) lastLine += ' و جا نبود'
    else if (last.via === 'ladder') lastLine += `؛ نردبان از ${fa(last.landed)} به ${fa(last.to)} 🪜`
    else if (last.via === 'snake') lastLine += `؛ مار از ${fa(last.landed)} به ${fa(last.to)} 🐍`
    if (running && last.value === 6) lastLine += ' و دوباره می‌اندازد'
  }

  // The one who started the game plays blue, the other red (the same on both phones).
  const myTeam = teamOf(game, user.id, user.id)
  const theirTeam = teamOf(game, peerId, user.id)
  const piece = (square: number, who: 'me' | 'them', shared: boolean) => {
    if (square < 1) return null
    const centre = centreOf(square)
    const moving = showing && showing.stage !== 'rolling' && iRolled === (who === 'me') ? ` ${showing.stage}` : ''
    return (
      <span
        className={`ladders-piece ${who} ${who === 'me' ? myTeam : theirTeam}${shared ? ' shared' : ''}${moving}`}
        style={{ left: `${centre.x}%`, top: `${centre.y}%` }}
        role="img"
        aria-label={who === 'me' ? `مهرهٔ تو در خانهٔ ${fa(square)}` : `مهرهٔ ${them} در خانهٔ ${fa(square)}`}
      >
        {/* Made again on each square, so the piece hops at every step. */}
        <i key={square} />
      </span>
    )
  }

  // The button for the next game: a few seconds after a result watched here (the last roll played out first).
  const newGameReady = useNewGameReady(game?.id, !running && !showing)
  return (
    <div className="ladders">
      {party && <Confetti />}
      <dl className="doz-score ladders-places" aria-label="جای مهره‌ها">
        <div className={mine > theirs ? 'leading' : ''}>
          <dt>
            <span className={`ladders-dot ${myTeam}`} aria-hidden /> تو
          </dt>
          <dd>{mine ? fa(mine) : 'شروع'}</dd>
        </div>
        <div className={theirs > mine ? 'leading' : ''}>
          <dt>
            <span className={`ladders-dot ${theirTeam}`} aria-hidden /> <bdi>{them}</bdi>
          </dt>
          <dd>{theirs ? fa(theirs) : 'شروع'}</dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <div className="ladders-board" dir="ltr">
        {Array.from({ length: LAST_SQUARE }, (_, i) => {
          // Rows are laid out from the top, so the top-left cell of the grid is square 100 or 91.
          const row = SIDE - 1 - Math.floor(i / SIDE)
          const col = i % SIDE
          const square = row * SIDE + (row % 2 === 0 ? col : SIDE - 1 - col) + 1
          // The last square, each ladder's foot and each snake's head are tinted.
          const kind = square === LAST_SQUARE ? ' goal' : LADDER_FEET.has(square) ? ' up' : SNAKE_HEADS.has(square) ? ' down' : ''
          return (
            <span key={square} className={`ladders-cell${(row + col) % 2 ? ' alt' : ''}${kind}`}>
              {square === LAST_SQUARE ? '🏁' : fa(square)}
            </span>
          )
        })}
        <svg className="ladders-lines" viewBox="0 0 100 100" aria-hidden>
          {LADDERS.map(([from, to]) => {
            const a = centreOf(from)
            const b = centreOf(to)
            // Two rails a little apart, and rungs across them about every three units.
            const length = Math.hypot(b.x - a.x, b.y - a.y)
            const px = (-(b.y - a.y) / length) * 1.5
            const py = ((b.x - a.x) / length) * 1.5
            const rungs = Math.max(2, Math.floor(length / 3.2))
            return (
              <g key={`l${from}`} className="ladders-ladder">
                <line x1={a.x + px} y1={a.y + py} x2={b.x + px} y2={b.y + py} className="rail" />
                <line x1={a.x - px} y1={a.y - py} x2={b.x - px} y2={b.y - py} className="rail" />
                {Array.from({ length: rungs }, (_, k) => {
                  const f = (k + 0.5) / rungs
                  const cx = a.x + (b.x - a.x) * f
                  const cy = a.y + (b.y - a.y) * f
                  return <line key={k} x1={cx + px} y1={cy + py} x2={cx - px} y2={cy - py} className="rung" />
                })}
              </g>
            )
          })}
          {SNAKES.map(([from, to]) => {
            const a = centreOf(from)
            const b = centreOf(to)
            // A gentle S: two bends, one to each side of the straight line between head and tail.
            const dx = b.x - a.x
            const dy = b.y - a.y
            const bend = 0.22
            const c1 = { x: a.x + dx / 3 - dy * bend, y: a.y + dy / 3 + dx * bend }
            const c2 = { x: a.x + (2 * dx) / 3 + dy * bend, y: a.y + (2 * dy) / 3 - dx * bend }
            const body = `M${a.x} ${a.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`
            // The head faces away from its body: the eyes sit across that way, the tongue out in front.
            const away = Math.atan2(a.y - c1.y, a.x - c1.x)
            const fx = Math.cos(away)
            const fy = Math.sin(away)
            const sx = -fy * 0.95
            const sy = fx * 0.95
            return (
              <g key={`s${from}`} className="ladders-snake">
                <path d={body} className="outline" />
                <path d={body} className="body" />
                <path d={body} className="spots" />
                <path d={`M${a.x + fx * 2} ${a.y + fy * 2} l${fx * 1.7} ${fy * 1.7}`} className="tongue" />
                <circle cx={a.x} cy={a.y} r="2.3" className="head" />
                {[1, -1].map((side) => (
                  <g key={side}>
                    <circle cx={a.x + sx * side + fx * 0.6} cy={a.y + sy * side + fy * 0.6} r="0.65" className="eye" />
                    <circle cx={a.x + sx * side + fx * 0.8} cy={a.y + sy * side + fy * 0.8} r="0.3" className="pupil" />
                  </g>
                ))}
              </g>
            )
          })}
        </svg>
        {piece(theirs, 'them', theirs === mine)}
        {piece(mine, 'me', theirs === mine)}
        {showing?.six && (
          <span key={showing.roll.at} className="ladders-six" aria-hidden>
            شش! 🎲
          </span>
        )}
      </div>

      <p className="ttt-status ladders-status" role="status">
        {status}
      </p>
      {lastLine && <p className="ladders-last">{lastLine}</p>}

      <div className="ladders-actions">
        <Die face={showing?.face ?? last?.value ?? 6} rolling={showing?.stage === 'rolling'} team={roller && !iRolled ? theirTeam : myTeam} />
        {running ? (
          <button
            type="button"
            className="btn btn-primary ladders-roll"
            disabled={!myTurn || busy || Boolean(showing) || waiting.length > 0}
            onClick={() => {
              playSound('tap')
              rollNow()
            }}
          >
            تاس بنداز
          </button>
        ) : (
          newGameReady && (
            <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startLadders(peerId))}>
              {game ? 'بازی جدید' : 'شروع مارپله'}
            </button>
          )
        )}
      </div>
    </div>
  )
}
