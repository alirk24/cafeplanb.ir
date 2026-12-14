import { useEffect, useRef, useState } from 'react'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { DotsGame as DotsState } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, useGameRequest, useOnChange, useOutcome, type ChatGameProps, teamOf, useNewGameReady } from './useGameRequest'

// The board is the server's (games.js): 4 x 4 boxes on 5 x 5 dots. Lines are numbered with the horizontal ones
// first, row by row (5 rows of 4), then the vertical ones (4 rows of 5).
const BOXES = 4
const DOTS = BOXES + 1
const H_LINES = DOTS * BOXES
/** Drawing units: the dots sit GAP apart, with MARGIN around them. */
const GAP = 20
const MARGIN = 6
const SIZE = MARGIN * 2 + GAP * BOXES

/** Where line `n` runs, in drawing units. */
function lineEnds(n: number) {
  if (n < H_LINES) {
    const row = Math.floor(n / BOXES)
    const col = n % BOXES
    return { x1: MARGIN + col * GAP, y1: MARGIN + row * GAP, x2: MARGIN + (col + 1) * GAP, y2: MARGIN + row * GAP }
  }
  const v = n - H_LINES
  const row = Math.floor(v / DOTS)
  const col = v % DOTS
  return { x1: MARGIN + col * GAP, y1: MARGIN + row * GAP, x2: MARGIN + col * GAP, y2: MARGIN + (row + 1) * GAP }
}

/** How long after a line's stroke a box it closed chimes (milliseconds). */
const BOX_CHIME_MS = 160

/**
 * Dots and boxes inside a chat. A tap between two dots draws that line; closing a box makes it mine and gives
 * me another turn. Whoever holds more boxes when every line is drawn wins. Each new line is drawn out with a pen
 * stroke's sound; each box closed fills in with a chime.
 */
export default function DotsGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<DotsState>) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const myTurn = running && game.turnUserId === userId
  const mine = game?.boxes.filter((o) => o === userId).length ?? 0
  const theirs = game?.boxes.filter((o) => o === peerId).length ?? 0
  const lines = game?.lines ?? Array<string | null>(H_LINES * 2).fill(null)

  let status = 'بازی را شروع کن؛ اولین خط با توست'
  if (game?.status === 'finished') status = game.winner === 'draw' ? 'مساوی شد' : game.winner === userId ? 'بردی!' : 'باختی'
  else if (running) status = myTurn ? 'نوبت تو: بین دو نقطه خط بکش' : `در انتظار ${them}`

  // A line or box in its drawer's colour: the one who started the game blue, the other red.
  const owner = (id: string | null) => (id ? teamOf(game, id, userId) : '')

  // The lines drawn since the board last changed, drawn out; and their sounds.
  const [fresh, setFresh] = useState<Set<number>>(() => new Set())
  const linesBefore = useRef(lines)
  const boxesBefore = useRef(game?.boxes.filter(Boolean).length ?? 0)
  const drawn = lines.filter(Boolean).length
  useOnChange(`${game?.id ?? ''}:${drawn}`, (before) => {
    const sameGame = before.startsWith(`${game?.id}:`)
    const added = new Set<number>()
    if (sameGame) lines.forEach((o, n) => o && !linesBefore.current[n] && added.add(n))
    setFresh(added)
    if (!added.size) return
    playSound('line', 0.9 + Math.random() * 0.2)
    const closed = (game?.boxes.filter(Boolean).length ?? 0) - boxesBefore.current
    for (let i = 0; i < closed; i += 1) window.setTimeout(() => playSound('box', 1 + i * 0.12), BOX_CHIME_MS * (i + 1))
  })
  useEffect(() => {
    linesBefore.current = lines
    boxesBefore.current = game?.boxes.filter(Boolean).length ?? 0
  })
  const party = useOutcome(game?.id, outcomeFor(game, userId))

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running)
  return (
    <div className="dots">
      {party && <Confetti />}
      <dl className="doz-score" aria-label="خانه‌ها">
        <div className={mine > theirs ? 'leading' : ''}>
          <dt>تو</dt>
          <dd>{fa(mine)}</dd>
        </div>
        <div className={theirs > mine ? 'leading' : ''}>
          <dt>
            <bdi>{them}</bdi>
          </dt>
          <dd>{fa(theirs)}</dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      <svg className={`dots-board${myTurn ? ' my-turn' : ''}`} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label="صفحهٔ نقطه‌ها و خانه‌ها">
        {(game?.boxes ?? []).map((o, i) =>
          o ? (
            <rect
              key={`b${i}`}
              className={`dots-box ${owner(o)}`}
              x={MARGIN + (i % BOXES) * GAP + 1.5}
              y={MARGIN + Math.floor(i / BOXES) * GAP + 1.5}
              width={GAP - 3}
              height={GAP - 3}
              rx={2}
            />
          ) : null,
        )}
        {lines.map((o, n) => {
          const e = lineEnds(n)
          const free = !o && myTurn && !busy
          return (
            <g key={n}>
              <line
                {...e}
                className={`dots-line ${o ? owner(o) : 'free'}${fresh.has(n) && o ? ' fresh' : ''}`}
                // Measured as one, so the stroke can be drawn out from end to end.
                pathLength={fresh.has(n) && o ? 1 : undefined}
              />
              {/* A wide invisible stroke over each free line, so a finger can hit it. */}
              {free && (
                <line
                  {...e}
                  className="dots-hit"
                  role="button"
                  aria-label={`خط ${fa(n + 1)}`}
                  onClick={() => {
                    if (!game) return
                    playSound('tap')
                    ask(() => moveGame(peerId, 'dots', game.id, { line: n }))
                  }}
                />
              )}
            </g>
          )
        })}
        {Array.from({ length: DOTS * DOTS }, (_, i) => (
          <circle key={`d${i}`} className="dots-dot" cx={MARGIN + (i % DOTS) * GAP} cy={MARGIN + Math.floor(i / DOTS) * GAP} r={1.6} />
        ))}
      </svg>

      <p className="ttt-status" role="status">
        {status}
      </p>
      {!running && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy} onClick={() => ask(() => startGame(peerId, 'dots'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}
