import { useEffect, useState } from 'react'
import { moveGame, startGame } from '../api'
import { playSound } from '../sound'
import type { RpsChoice, RpsGame as RpsState } from '../types'
import Confetti from './Confetti'
import { fa, outcomeFor, useGameRequest, useOutcome, type ChatGameProps, useNewGameReady } from './useGameRequest'

const CHOICES: { key: RpsChoice; emoji: string; label: string }[] = [
  { key: 'rock', emoji: '✊', label: 'سنگ' },
  { key: 'paper', emoji: '✋', label: 'کاغذ' },
  { key: 'scissors', emoji: '✌️', label: 'قیچی' },
]
const emojiOf = (c: RpsChoice | undefined) => CHOICES.find((x) => x.key === c)?.emoji ?? '?'
/** One shake of the two fists before a round shows ("rock… paper… scissors!"), in milliseconds; there are three. */
const SHAKE_MS = 330
const SHAKES = 3

/**
 * Rock, paper, scissors inside a chat, best of three. Each chooses; the server keeps a choice hidden until the
 * other has chosen too, then the round shows: both fists shake three times, as when played by hand, and open on
 * the two choices.
 */
export default function RpsGame({ peerId, peerName, userId, game, onGameMessage, onLocalChange }: ChatGameProps<RpsState>) {
  const { busy, error, ask } = useGameRequest(onGameMessage, onLocalChange)
  const them = peerName || 'حریف'
  const running = game?.status === 'active'
  const iChose = Boolean(game?.chosen.includes(userId))
  const theyChose = Boolean(game?.chosen.includes(peerId))
  const played = game?.rounds.length ?? 0

  // How many of this game's rounds have been shown. A round that has come in but is not shown yet is the one
  // being revealed; the board opens with every round already played shown.
  const [shown, setShown] = useState({ gameId: game?.id, rounds: played })
  if (shown.gameId !== game?.id) setShown({ gameId: game?.id, rounds: played })
  const revealing = shown.gameId === game?.id && played > shown.rounds
  const visibleRounds = game?.rounds.slice(0, revealing ? shown.rounds : played) ?? []
  const last = revealing ? game?.rounds.at(-1) ?? null : (visibleRounds.at(-1) ?? null)

  // My choice in the round being played, to keep its button lit while the other chooses.
  const [picked, setPicked] = useState<{ gameId: string; round: number; choice: RpsChoice } | null>(null)
  const myPick = (iChose || busy) && picked && picked.gameId === game?.id && picked.round === played ? picked.choice : null

  const revealKey = revealing && game ? `${played}:${game.id}` : ''
  useEffect(() => {
    if (!revealKey) return
    const split = revealKey.indexOf(':')
    const rounds = Number(revealKey.slice(0, split))
    const gameId = revealKey.slice(split + 1)
    const timers = Array.from({ length: SHAKES }, (_, i) => window.setTimeout(() => playSound('shake'), i * SHAKE_MS))
    timers.push(
      window.setTimeout(() => {
        playSound('reveal')
        setShown({ gameId, rounds })
      }, SHAKES * SHAKE_MS),
    )
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [revealKey])

  const party = useOutcome(game?.id, revealing ? null : outcomeFor(game, userId))
  const mine = visibleRounds.filter((r) => r.winner === userId).length
  const theirs = visibleRounds.filter((r) => r.winner === peerId).length

  let status = 'بازی را شروع کن؛ سه دور، هر که دو دور ببرد'
  if (revealing) status = 'سنگ… کاغذ… قیچی!'
  else if (game?.status === 'finished') status = game.winner === userId ? 'بردی! 🏆' : 'باختی'
  else if (running) {
    if (iChose) status = `در انتظار انتخاب ${them}`
    else status = theyChose ? `${them} انتخابش را کرده؛ نوبت تو` : 'انتخاب کن'
  }

  const verdict = !last || revealing ? '…' : last.winner === 'draw' ? 'مساوی' : last.winner === userId ? 'این دور را بردی' : 'این دور را باختی'

  // The button for the next game: a few seconds after a result watched here, so the end is seen first.
  const newGameReady = useNewGameReady(game?.id, !running)
  return (
    <div className="rps">
      {party && <Confetti />}
      <dl className="doz-score" aria-label="امتیاز دورها">
        <div className={mine > theirs ? 'leading' : ''}>
          <dt>تو</dt>
          <dd>{fa(mine)}</dd>
        </div>
        <div>
          <dt>دور</dt>
          {/* The round being played; when the game is over, the last one played. */}
          <dd>{fa(running ? played + 1 : played || 1)}</dd>
        </div>
        <div className={theirs > mine ? 'leading' : ''}>
          <dt>
            <bdi>{them}</bdi>
          </dt>
          <dd>{fa(theirs)}</dd>
        </div>
      </dl>
      {error && <p className="error-text">{error}</p>}

      {/* The last round: my hand, the verdict, theirs. Laid out in its own boxes, so a name in Latin letters
          does not reorder the line. While a round is being revealed both hands are fists, shaking. */}
      {last && (
        <div className={`rps-last${revealing ? ' shaking' : ''}`} aria-label={revealing ? status : `دور قبل: ${verdict}`}>
          <span className={!revealing && last.winner === userId ? 'won' : ''}>
            تو <b aria-hidden key={`m${played}${revealing}`}>{revealing ? '✊' : emojiOf(last.picks[userId])}</b>
          </span>
          <span className="rps-verdict">{verdict}</span>
          <span className={!revealing && last.winner === peerId ? 'won' : ''}>
            <b aria-hidden key={`t${played}${revealing}`}>
              {revealing ? '✊' : emojiOf(last.picks[peerId])}
            </b>{' '}
            <bdi>{them}</bdi>
          </span>
        </div>
      )}

      <div className="rps-choices" role="group" aria-label="انتخاب">
        {CHOICES.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`rps-choice${myPick === c.key ? ' picked' : ''}`}
            aria-pressed={myPick === c.key}
            disabled={!running || iChose || busy || revealing}
            onClick={() => {
              if (!game) return
              playSound('tap')
              setPicked({ gameId: game.id, round: played, choice: c.key })
              ask(() => moveGame(peerId, 'rps', game.id, { choice: c.key }))
            }}
          >
            <span className="rps-emoji" aria-hidden>
              {c.emoji}
            </span>
            {c.label}
          </button>
        ))}
      </div>

      <p className="ttt-status" role="status">
        {status}
      </p>
      {!running && newGameReady && (
        <button type="button" className="btn btn-primary doz-new-game" disabled={busy || revealing} onClick={() => ask(() => startGame(peerId, 'rps'))}>
          {game ? 'بازی جدید' : 'شروع بازی'}
        </button>
      )}
    </div>
  )
}
