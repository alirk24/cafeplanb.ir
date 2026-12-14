import type { ReactNode } from 'react'
import { BackButton } from './RoundButton'

type Props = {
  /** The picture at the capsule's right end: who the game is with, or the game's own picture. */
  picture: ReactNode
  /** The capsule's first line (a name) and the small line under it. */
  name: string
  line?: ReactNode
  /** The chat with them, as a button at the capsule's left end, with how many messages wait there; none for the computer. */
  chat?: { label: string; onClick: () => void; unread?: number }
  back: { label: string; to?: string; onClick?: () => void }
}

/**
 * The bar at the top of every game (product owner, 2026-11-29), built as the chat page's is: a capsule in the
 * middle, as wide as what it holds, with the picture of whoever the game is with at its right end (the computer
 * too; in a one-player game, the game itself), their name over a small line, and the chat with them at its left
 * end where the chat page has its games button; back at the far left.
 */
export default function GameBar({ picture, name, line, chat, back }: Props) {
  return (
    <header className="game-bar">
      {/* Room the size of a round button, so the capsule stands in the middle with back on the other side. */}
      <span className="round-btn-spacer" aria-hidden />
      <div className={`game-bar-capsule${chat ? ' with-chat' : ''}`}>
        <span className="game-bar-picture">{picture}</span>
        <strong>{name}</strong>
        {line && <small>{line}</small>}
        {chat && (
          // The chat, looking as the chat page's games button does; ringed in the accent while messages wait, with
          // how many on it (product owner, 2026-11-29).
          <button type="button" className={`doz-chip game-bar-chat${chat.unread ? ' has-news' : ''}`} aria-label={chat.label} onClick={chat.onClick}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path
                d="M12 4.4c4.5 0 8.1 2.95 8.1 6.6s-3.6 6.6-8.1 6.6c-.95 0-1.86-.13-2.7-.38L5.2 19.2l1.05-3.5C4.85 14.5 3.9 12.85 3.9 11c0-3.65 3.6-6.6 8.1-6.6z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {(chat.unread ?? 0) > 0 && (
              <span className="game-page-badge" aria-hidden>
                {Math.min(chat.unread ?? 0, 99).toLocaleString('fa-IR')}
              </span>
            )}
          </button>
        )}
      </div>
      <BackButton label={back.label} to={back.to} onClick={back.onClick} />
    </header>
  )
}
