import { useState, type CSSProperties } from 'react'

const PIECES = 30
const COLOURS = ['var(--sun)', 'var(--navy)', 'var(--ok)', '#f2c14e', '#9aa8c7']

/** A win's confetti: bits of colour falling over the board for a couple of seconds. Hidden with reduced motion. */
export default function Confetti() {
  // Each piece's place, spin and speed, chosen once.
  const [pieces] = useState(() =>
    Array.from({ length: PIECES }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 0.35,
      duration: 1.5 + Math.random() * 0.9,
      drift: (Math.random() - 0.5) * 70,
      turn: (Math.random() - 0.5) * 900,
      colour: COLOURS[i % COLOURS.length],
      round: i % 3 === 0,
    })),
  )
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p, i) => (
        <i
          key={i}
          className={p.round ? 'round' : ''}
          style={
            {
              left: `${p.left}%`,
              background: p.colour,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              '--drift': `${p.drift}px`,
              '--turn': `${p.turn}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}
