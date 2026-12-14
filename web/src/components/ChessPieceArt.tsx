import type { ChessPiece } from '../types'

/**
 * A chess piece, drawn here (not a letter from the phone's font, which on some phones is a coloured emoji and on
 * older ones is missing): a plain silhouette on a stand, ivory with a dark edge for white and dark with a light
 * edge for black, so each shows on both the light and the dark squares.
 */
export default function ChessPieceArt({ piece, className = '' }: { piece: ChessPiece; className?: string }) {
  const white = piece === piece.toUpperCase()
  const kind = piece.toLowerCase()
  const fill = white ? '#fdf8ee' : '#2b2522'
  const edge = white ? '#2a2118' : '#0d0b0a'
  // The lines drawn on a piece (a bishop's cut, a knight's eye): the other tone.
  const mark = white ? '#2a2118' : '#e9dfc9'
  return (
    <svg className={`chess-piece ${white ? 'white' : 'black'} ${className}`} viewBox="0 0 40 40" aria-hidden>
      <g fill={fill} stroke={edge} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
        {kind === 'p' && (
          <>
            <path d="M14.5 30.5c0-5.5 3.3-6.5 3.6-12h3.8c.3 5.5 3.6 6.5 3.6 12z" />
            <path d="M15.2 18.5h9.6" />
            <circle cx="20" cy="12.8" r="4.7" />
          </>
        )}
        {kind === 'r' && (
          <>
            <path d="M11.5 7.5h4.2v3h2.6v-3h3.4v3h2.6v-3h4.2v7.2l-2.5 2.3v9l2.5 4.5h-17l2.5-4.5v-9l-2.5-2.3z" />
            <path d="M14 17h12M14 26h12" stroke={mark} strokeWidth="1.1" opacity="0.55" />
          </>
        )}
        {kind === 'n' && (
          <>
            <path d="M12.5 30.5c.3-6.5 3.7-9 6-12.5l-4.7 2.3c-1.3.6-2.6.3-3.3-.8-.6-1-.4-2.1.4-3l5.3-6.3.7-4.7 3.6 3.2c6.4 1.3 9.5 6.3 9.5 13.3v8.5z" />
            <circle cx="17.6" cy="12.3" r="0.9" fill={mark} stroke="none" />
            <path d="M24.5 13c2 2.5 2.8 5.5 2.8 9" fill="none" stroke={mark} strokeWidth="1.1" opacity="0.5" />
          </>
        )}
        {kind === 'b' && (
          <>
            <path d="M20 7.2c4.3 3.8 6.3 7.3 6.3 10.6 0 2.8-1.6 4.8-3.3 5.9l2.2 6.8H14.8l2.2-6.8c-1.7-1.1-3.3-3.1-3.3-5.9 0-3.3 2-6.8 6.3-10.6z" />
            <circle cx="20" cy="5.4" r="1.9" />
            <path d="M20 12.5v6.5M17.2 15.7h5.6" fill="none" stroke={mark} strokeWidth="1.3" />
          </>
        )}
        {kind === 'q' && (
          <>
            <path d="M9.5 13.5l4.3 8.8 2.3-11.3 3.9 10.5 3.9-10.5 2.3 11.3 4.3-8.8-2.7 17h-15.6z" />
            <circle cx="9.5" cy="12.2" r="1.8" />
            <circle cx="16" cy="9.5" r="1.8" />
            <circle cx="24" cy="9.5" r="1.8" />
            <circle cx="30.5" cy="12.2" r="1.8" />
            <circle cx="20" cy="8" r="1.8" />
            <path d="M13.2 26.5h13.6" fill="none" stroke={mark} strokeWidth="1.1" opacity="0.55" />
          </>
        )}
        {kind === 'k' && (
          <>
            <path d="M18.9 3.5h2.2v2.6h2.7v2.2h-2.7v3.2h-2.2V8.3h-2.7V6.1h2.7z" />
            <path d="M11.5 17.5c0-3.6 3.4-6 8.5-6s8.5 2.4 8.5 6c0 4.3-2.7 7-3.8 13h-9.4c-1.1-6-3.8-8.7-3.8-13z" />
            <path d="M20 12v18" fill="none" stroke={mark} strokeWidth="1.1" opacity="0.45" />
            <path d="M13.2 26.5h13.6" fill="none" stroke={mark} strokeWidth="1.1" opacity="0.55" />
          </>
        )}
        {/* The stand every piece is on. */}
        <path d="M10.5 30.5h19l1.5 5h-22z" />
      </g>
    </svg>
  )
}
