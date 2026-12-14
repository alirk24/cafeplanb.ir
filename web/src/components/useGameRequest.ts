import { useEffect, useRef, useState } from 'react'
import { playSound } from '../sound'
import type { SocialMessage } from '../types'

/**
 * Sending a start or a move for one of the chat's games: one at a time, the chat page told first (so a thread
 * read already under way does not overwrite the answer), the answer handed back, any refusal shown.
 */
export function useGameRequest(onGameMessage: (message: SocialMessage) => void, onLocalChange: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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

  return { busy, error, ask }
}

/** The props every chat game takes from the chat page. */
export type ChatGameProps<G> = {
  peerId: string
  peerName?: string
  userId: string
  /** The conversation's latest game of this kind, from the chat page. */
  game: G | null
  /** Hands a game message the server returned to the chat page, which owns the message list. */
  onGameMessage: (message: SocialMessage) => void
  /** Tells the chat page a move is on its way, so a thread read that started before it is dropped. */
  onLocalChange: () => void
}

export const fa = (n: number) => n.toLocaleString('fa-IR')

/**
 * Calls `onChange` with the value before, each time `key` changes while the board is on screen; not for the value
 * it had when the board opened, so opening a board never replays what happened before.
 */
export function useOnChange(key: string, onChange: (before: string) => void) {
  const before = useRef(key)
  const handler = useRef(onChange)
  useEffect(() => {
    handler.current = onChange
  })
  useEffect(() => {
    if (before.current === key) return
    const was = before.current
    before.current = key
    handler.current(was)
  }, [key])
}

/** How a game ended for me, or null while it is being played (or before any). */
export type Outcome = 'win' | 'lose' | 'draw' | null

/** How long the confetti of a win stays (milliseconds); the longest piece falls for about this long. */
const PARTY_MS = 2600

/**
 * The end of a game seen on screen: its sound (a fanfare, a sad fall, two flat notes) and, for a win, whether the
 * confetti is falling. Only an ending watched as it happens; a board opened on a game already over stays quiet.
 * `gameId` tells one game from the next; a game whose ending is still being played out passes null until it is.
 */
export function useOutcome(gameId: string | undefined, outcome: Outcome) {
  const [party, setParty] = useState(false)
  useOnChange(`${gameId ?? ''}:${outcome ?? ''}`, (before) => {
    if (!outcome || before !== `${gameId ?? ''}:`) return
    playSound(outcome)
    if (outcome !== 'win') return
    setParty(true)
    window.setTimeout(() => setParty(false), PARTY_MS)
  })
  return party
}

/** How a game with a winner id (or 'draw') ended for `userId`. */
export const outcomeFor = (game: { status: string; winner: string | null } | null, userId: string): Outcome =>
  game?.status !== 'finished' || !game.winner ? null : game.winner === 'draw' ? 'draw' : game.winner === userId ? 'win' : 'lose'

export type Team = 'blue' | 'red'

/**
 * A player's colour (product owner, 2026-11-25): in every game the one who started it is blue and the other red,
 * the same on both phones. Before a game exists, `me` would start it, so I am blue.
 */
export const teamOf = (game: { challengerId: string } | null | undefined, id: string, me: string): Team =>
  (game ? id === game.challengerId : id === me) ? 'blue' : 'red'

/** The two colours as drawn on a canvas: light, middle and dark, for a piece's shading. */
export const TEAM_SHADES: Record<Team, { light: string; mid: string; dark: string }> = {
  blue: { light: '#b9cbf5', mid: '#3557a8', dark: '#1f3672' },
  red: { light: '#ffb3ad', mid: '#c8323a', dark: '#7d1418' },
}

/** How long after a game's result shows the button for the next game appears (milliseconds). */
export const NEW_GAME_DELAY_MS = 3000

/**
 * Whether the button for a new game may show yet (product owner, 2026-11-29). After an ending watched here it waits
 * a few seconds, so the last move and the result are seen before the button covers the board; when there is no
 * game yet, or the board opened on one already over, it shows at once. `ended` is whether the game is over and its
 * last move played out on screen.
 */
export function useNewGameReady(gameId: string | null | undefined, ended: boolean) {
  const key = ended ? (gameId ?? '') : null
  // Over already when the board opened: nothing was just announced, so no wait.
  const [ready, setReady] = useState<string | null>(key)
  useEffect(() => {
    if (key === null || ready === key) return
    const t = window.setTimeout(() => setReady(key), NEW_GAME_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [key, ready])
  return key === null || ready === key
}
