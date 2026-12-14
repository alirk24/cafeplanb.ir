import type { ReactNode } from 'react'
import type { GameKind, SoloGameKind } from '../types'

export type ArtKind = GameKind | SoloGameKind

/**
 * Each game's picture (product owner, 2026-11-29): a small scene in full colour, drawn here, that fills its card
 * on the games page edge to edge with the game's name laid over its foot. The same picture, cut to its middle,
 * is the game's small square wherever one is shown (a game waiting for my move, the game picked). Every scene is
 * 200 by 112 with what matters in the middle, so either cut keeps it.
 *
 * They are drawn to look lit rather than flat: things round are shaded and catch the light, they stand on soft
 * shadows, what is far is blurred, what burns glows, and every scene darkens a little towards its corners.
 */
export default function GameArt({ kind }: { kind: ArtKind }) {
  return (
    <svg className="game-art" viewBox="0 0 200 112" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        {/* The shade on anything round: clear where the light falls (up and to the left), dark round the far edge. */}
        <radialGradient id="ga-shade" cx="0.36" cy="0.3" r="0.78">
          <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="0.38" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.72" stopColor="#000" stopOpacity="0.2" />
          <stop offset="1" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
        {/* A flat thing lit from above: lighter at its top, darker at its foot. */}
        <linearGradient id="ga-lit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.35" />
        </linearGradient>
        {/* The corners of every scene, a little darker than its middle. */}
        <radialGradient id="ga-vignette" cx="0.5" cy="0.42" r="0.8">
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.5" />
        </radialGradient>
        <filter id="ga-soft" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <filter id="ga-far" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
        <filter id="ga-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      {SCENES[kind]}
      <rect width="200" height="112" fill="url(#ga-vignette)" />
    </svg>
  )
}

/** A ball: its colour, shaded round, a bright spot where the light strikes it, a faint edge of light below, a soft shadow. */
function Orb({ x, y, r, fill, shadow = true }: { x: number; y: number; r: number; fill: string; shadow?: boolean }) {
  return (
    <g>
      {shadow && <ellipse cx={x + r * 0.18} cy={y + r * 0.98} rx={r * 0.98} ry={r * 0.3} fill="#000" opacity="0.42" filter="url(#ga-soft)" />}
      <circle cx={x} cy={y} r={r} fill={fill} />
      <circle cx={x} cy={y} r={r} fill="url(#ga-shade)" />
      <path d={`M${x + r * 0.2} ${y + r * 0.9}A${r * 0.92} ${r * 0.92} 0 00${x + r * 0.9} ${y + r * 0.2}`} fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth={r * 0.09} strokeLinecap="round" />
      <ellipse cx={x - r * 0.36} cy={y - r * 0.44} rx={r * 0.3} ry={r * 0.17} fill="#fff" opacity="0.85" transform={`rotate(-32 ${x - r * 0.36} ${y - r * 0.44})`} />
    </g>
  )
}

/** A playing piece seen from above and a little to one side: a disc with a thick edge, a groove on its face, lit. */
function Disc({ x, y, r, fill, edge }: { x: number; y: number; r: number; fill: string; edge: string }) {
  const depth = r * 0.34
  return (
    <g>
      <ellipse cx={x + r * 0.15} cy={y + depth + r * 0.5} rx={r * 1.05} ry={r * 0.5} fill="#000" opacity="0.4" filter="url(#ga-soft)" />
      <path d={`M${x - r} ${y}v${depth}a${r} ${r * 0.62} 0 00${r * 2} 0v${-depth}z`} fill={edge} />
      <ellipse cx={x} cy={y} rx={r} ry={r * 0.62} fill={fill} />
      <ellipse cx={x} cy={y} rx={r} ry={r * 0.62} fill="url(#ga-shade)" />
      <ellipse cx={x} cy={y} rx={r * 0.62} ry={r * 0.38} fill="none" stroke="#000" strokeOpacity="0.22" strokeWidth={r * 0.1} />
      <ellipse cx={x} cy={y - r * 0.02} rx={r * 0.62} ry={r * 0.38} fill="none" stroke="#fff" strokeOpacity="0.3" strokeWidth={r * 0.05} />
    </g>
  )
}

/** A die, turned a little: ivory, its far sides in shade, its spots sunk in. */
function Die({ x, y, size, turn, spots }: { x: number; y: number; size: number; turn: number; spots: [number, number][] }) {
  const h = size / 2
  const round = size * 0.22
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <rect x={-h + 2} y={-h + 5} width={size} height={size} rx={round} fill="#000" opacity="0.45" filter="url(#ga-soft)" />
      <rect x={-h} y={-h + size * 0.12} width={size} height={size} rx={round} fill="#b9ac93" />
      <rect x={-h} y={-h} width={size} height={size} rx={round} fill="#fffdf6" />
      <rect x={-h} y={-h} width={size} height={size} rx={round} fill="url(#ga-lit)" opacity="0.5" />
      {spots.map(([px, py], k) => (
        <g key={k}>
          <circle cx={px * size * 0.27} cy={py * size * 0.27} r={size * 0.1} fill="#16161b" />
          <circle cx={px * size * 0.27 + size * 0.02} cy={py * size * 0.27 + size * 0.025} r={size * 0.05} fill="#fff" opacity="0.18" />
        </g>
      ))}
    </g>
  )
}

const FIVE: [number, number][] = [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]]
const THREE: [number, number][] = [[-1, -1], [0, 0], [1, 1]]
const SIX: [number, number][] = [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]

/** A board of squares in two colours, `n` by `n`, its top left at (x, y). */
function Squares({ x, y, size, n, light, dark }: { x: number; y: number; size: number; n: number; light: string; dark: string }) {
  return (
    <g>
      {Array.from({ length: n * n }, (_, i) => {
        const row = Math.floor(i / n)
        const col = i % n
        return <rect key={i} x={x + col * size} y={y + row * size} width={size + 0.3} height={size + 0.3} fill={(row + col) % 2 ? dark : light} />
      })}
    </g>
  )
}

/** Lights out of focus in the distance: soft discs. */
function Bokeh({ spots, fill = '#fff' }: { spots: [number, number, number, number][]; fill?: string }) {
  return (
    <g filter="url(#ga-far)">
      {spots.map(([x, y, r, o], k) => (
        <circle key={k} cx={x} cy={y} r={r} fill={fill} opacity={o} />
      ))}
    </g>
  )
}

/** One of the two towers of the tower battle: stone in its side's colour, lit on one face, its banner out. */
function Tower({ x, y, face, side, banner, dir }: { x: number; y: number; face: string; side: string; banner: string; dir: 1 | -1 }) {
  return (
    <g>
      <rect x={x + 3} y={y} width="26" height={96 - y} fill="#000" opacity="0.35" filter="url(#ga-soft)" />
      <rect x={x} y={y} width="30" height={96 - y} fill={face} />
      <rect x={dir > 0 ? x + 20 : x} y={y} width="10" height={96 - y} fill={side} opacity="0.75" />
      <path d={`M${x - 4} ${y}v-11h8v5h6v-5h10v5h6v-5h8v11z`} fill={face} />
      <path d={`M${x - 4} ${y}v-11h8v5h6v-5h10v5h6v-5h8v11z`} fill="url(#ga-lit)" />
      <path d={`M${x + 2} ${y + 12}h8M${x + 14} ${y + 22}h8M${x + 4} ${y + 32}h8`} stroke="#000" strokeOpacity="0.25" strokeWidth="1.5" />
      <path d={`M${x + 11} 96V${y + 30}a4 4 0 018 0V96z`} fill="#0d0718" />
      <rect x={x + 12} y={y + 8} width="6" height="9" rx="3" fill="#ffe08a" />
      <path d={`M${x + 15} ${y - 11}V${y - 28}`} stroke="#f4ecff" strokeWidth="1.8" />
      <path d={`M${x + 15} ${y - 28}l${14 * dir} 4.5l${-14 * dir} 4.5z`} fill={banner} />
    </g>
  )
}

const SCENES: Record<ArtKind, ReactNode> = {
  // Doz: thick glowing marks standing off a dark board, the grid lit like tubes.
  doz: (
    <g>
      <radialGradient id="ga-doz" cx="0.5" cy="0.4" r="0.85">
        <stop offset="0" stopColor="#6a3fd6" />
        <stop offset="1" stopColor="#140b3a" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-doz)" />
      <Bokeh spots={[[24, 20, 16, 0.18], [182, 30, 20, 0.14], [160, 100, 14, 0.16]]} fill="#b48cff" />
      <g strokeLinecap="round" fill="none">
        <path d="M82 4v104M120 4v104M38 38h126M38 76h126" stroke="#9d7bff" strokeWidth="9" opacity="0.45" filter="url(#ga-soft)" />
        <path d="M82 4v104M120 4v104M38 38h126M38 76h126" stroke="#2a1a66" strokeWidth="5.5" />
        <path d="M82 4v104M120 4v104M38 38h126M38 76h126" stroke="#d9ccff" strokeWidth="2" />
      </g>
      {/* Each mark: its glow, its thick side below, its face, a line of light along the face. */}
      {[[61, 20], [61, 57], [141, 95]].map(([x, y]) => (
        <g key={`${x}${y}`} strokeLinecap="round" fill="none">
          <path d={`M${x - 11} ${y - 10}l22 20M${x + 11} ${y - 10}l-22 20`} stroke="#ff7a1a" strokeWidth="14" opacity="0.55" filter="url(#ga-glow)" />
          <path d={`M${x - 11} ${y - 7}l22 20M${x + 11} ${y - 7}l-22 20`} stroke="#a33c00" strokeWidth="8.5" />
          <path d={`M${x - 11} ${y - 10}l22 20M${x + 11} ${y - 10}l-22 20`} stroke="#ff8f3d" strokeWidth="8.5" />
          <path d={`M${x - 10} ${y - 11}l20 18`} stroke="#ffe0bf" strokeWidth="2" opacity="0.9" />
        </g>
      ))}
      {[[101, 57, 12.5], [141, 20, 11.5]].map(([x, y, r]) => (
        <g key={`${x}${y}`} fill="none">
          <circle cx={x} cy={y} r={r} stroke="#22d3ff" strokeWidth="13" opacity="0.5" filter="url(#ga-glow)" />
          <circle cx={x} cy={y + 3} r={r} stroke="#0a6c8c" strokeWidth="8" />
          <circle cx={x} cy={y} r={r} stroke="#4fe0ff" strokeWidth="8" />
          <path d={`M${x - r * 0.9} ${y - r * 0.55}A${r} ${r} 0 01${x + r * 0.3} ${y - r * 1.02}`} stroke="#e3fbff" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      ))}
    </g>
  ),

  // Four in a row: the blue frame standing on a table, lit from above, discs in it and one falling in.
  connect4: (
    <g>
      <radialGradient id="ga-c4" cx="0.5" cy="0.2" r="0.95">
        <stop offset="0" stopColor="#2b59c9" />
        <stop offset="1" stopColor="#060f2b" />
      </radialGradient>
      <linearGradient id="ga-c4b" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5b93ff" />
        <stop offset="1" stopColor="#1b47c4" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-c4)" />
      <Bokeh spots={[[22, 30, 14, 0.2], [180, 22, 18, 0.16], [12, 88, 10, 0.14], [188, 84, 12, 0.14]]} fill="#8fb4ff" />
      <path d="M100 -10L60 30h80z" fill="#fff" opacity="0.08" />
      <rect x="27" y="27" width="146" height="100" rx="13" fill="#0b1f63" />
      <rect x="30" y="22" width="140" height="100" rx="12" fill="url(#ga-c4b)" />
      <rect x="34" y="25" width="132" height="5" rx="2.5" fill="#fff" opacity="0.4" />
      {[0, 1, 2, 3].map((row) =>
        [0, 1, 2, 3, 4, 5].map((col) => {
          const x = 46.5 + col * 21.4
          const y = 45 + row * 21.5
          const red = (row === 3 && [0, 2, 3].includes(col)) || (row === 2 && col === 2) || (row === 1 && col === 3)
          const yellow = (row === 3 && [1, 4, 5].includes(col)) || (row === 2 && [1, 3].includes(col))
          return (
            <g key={`${row}${col}`}>
              <circle cx={x} cy={y} r="9.3" fill="#12338f" />
              <circle cx={x} cy={y + 1.2} r="8.4" fill="#050d2a" />
              {(red || yellow) && (
                <>
                  <Orb x={x} y={y + 0.6} r={8} fill={red ? '#ff3b3b' : '#ffcf1f'} shadow={false} />
                  <circle cx={x} cy={y + 0.6} r="4.6" fill="none" stroke="#000" strokeOpacity="0.16" strokeWidth="1.2" />
                </>
              )}
            </g>
          )
        }),
      )}
      <circle cx="110.5" cy="12" r="15" fill="#ff5a3d" opacity="0.5" filter="url(#ga-glow)" />
      <Orb x={110.5} y={12} r={9.2} fill="#ff3b3b" shadow={false} />
    </g>
  ),

  // Rock, paper, scissors: the three, each on its own shining ball, in a burst of light.
  rps: (
    <g>
      <radialGradient id="ga-rps" cx="0.5" cy="0.45" r="0.85">
        <stop offset="0" stopColor="#ff7ab0" />
        <stop offset="0.55" stopColor="#b632c9" />
        <stop offset="1" stopColor="#3b0f73" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-rps)" />
      <g fill="#fff" opacity="0.1">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((k) => (
          <path key={k} d="M100 52L92 -60h16z" transform={`rotate(${k * 45} 100 52)`} />
        ))}
      </g>
      <Bokeh spots={[[18, 18, 9, 0.3], [184, 24, 12, 0.25], [176, 96, 8, 0.25]]} />
      <Orb x={47} y={62} r={27} fill="#ff9d2e" />
      <Orb x={153} y={62} r={27} fill="#4cd964" />
      <Orb x={100} y={46} r={31} fill="#22b8ff" />
      {/* The rock. */}
      <g>
        <path d="M31 69l5-15 13-6 12 7 3 13-9 9H39z" fill="#3a3644" />
        <path d="M31 66l5-15 13-6 12 7 3 13-9 9H39z" fill="#8a8496" />
        <path d="M36 51l13-6 12 7-12 8z" fill="#b9b3c6" />
        <path d="M49 60l12-8 3 13-9 9z" fill="#5f5a6c" />
        <path d="M36 51l13 9 12-8M49 60l-3 14" stroke="#3a3644" strokeWidth="1.2" fill="none" opacity="0.6" />
      </g>
      {/* The paper. */}
      <g>
        <path d="M87 27h20l9 9v32H87z" fill="#0b4f73" opacity="0.5" transform="translate(1.5 2.5)" />
        <path d="M86 25h20l9 9v32H86z" fill="#fff" />
        <path d="M86 25h20l9 9v32H86z" fill="url(#ga-lit)" opacity="0.35" />
        <path d="M106 25v9h9z" fill="#c4e3f5" />
        <path d="M92 41h13M92 48h18M92 55h18M92 62h12" stroke="#7fb1cf" strokeWidth="2.2" strokeLinecap="round" />
      </g>
      {/* The scissors. */}
      <g>
        <path d="M151 64l15-25 4 2.5-12 25z" fill="#dfe6ec" stroke="#5d6b78" strokeWidth="1" strokeLinejoin="round" />
        <path d="M155 64l-15-25-4 2.5 12 25z" fill="#fff" stroke="#5d6b78" strokeWidth="1" strokeLinejoin="round" />
        <circle cx="153" cy="57" r="1.8" fill="#5d6b78" />
        <circle cx="144" cy="74.4" r="6.8" fill="none" stroke="#8f1512" strokeWidth="5" />
        <circle cx="162" cy="74.4" r="6.8" fill="none" stroke="#8f1512" strokeWidth="5" />
        <circle cx="144" cy="73" r="6.8" fill="none" stroke="#ff453a" strokeWidth="4.6" />
        <circle cx="162" cy="73" r="6.8" fill="none" stroke="#ff453a" strokeWidth="4.6" />
      </g>
    </g>
  ),

  // Dots and boxes: bright pegs on a dark table, lines of light between them, two boxes lit up.
  dots: (
    <g>
      <radialGradient id="ga-dots" cx="0.5" cy="0.45" r="0.85">
        <stop offset="0" stopColor="#16788a" />
        <stop offset="1" stopColor="#04151f" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-dots)" />
      <rect x="70" y="26" width="30" height="30" fill="#ff8a3d" opacity="0.7" filter="url(#ga-glow)" />
      <rect x="100" y="56" width="30" height="30" fill="#35c9ff" opacity="0.7" filter="url(#ga-glow)" />
      <rect x="70" y="26" width="30" height="30" fill="#ff9a4d" />
      <rect x="70" y="26" width="30" height="30" fill="url(#ga-lit)" opacity="0.6" />
      <rect x="100" y="56" width="30" height="30" fill="#2fbff5" />
      <rect x="100" y="56" width="30" height="30" fill="url(#ga-lit)" opacity="0.6" />
      <g strokeLinecap="round" fill="none">
        <g stroke="#ff8a3d" strokeWidth="10" opacity="0.6" filter="url(#ga-soft)">
          <path d="M70 26h30v30H70zM40 56h30M100 56v-30h30" />
        </g>
        <g stroke="#35c9ff" strokeWidth="10" opacity="0.6" filter="url(#ga-soft)">
          <path d="M100 56h30v30h-30zM130 56h30M70 86v-30M130 86h30" />
        </g>
        <path d="M70 26h30v30H70zM40 56h30M100 56v-30h30" stroke="#ffc494" strokeWidth="4.5" />
        <path d="M100 56h30v30h-30zM130 56h30M70 86v-30M130 86h30" stroke="#b5efff" strokeWidth="4.5" />
      </g>
      {[26, 56, 86].map((y) => [40, 70, 100, 130, 160].map((x) => <Orb key={`${x}${y}`} x={x} y={y} r={5.6} fill="#f4f7fb" shadow={false} />))}
    </g>
  ),

  // Snakes and ladders: the board in the sun, a wooden ladder leaning up it, a fat snake winding down, the die.
  ladders: (
    <g>
      <rect width="200" height="112" fill="#f0a52c" />
      <g transform="translate(0 -6) skewX(-8)">
        <Squares x={14} y={0} size={25} n={8} light="#ffe596" dark="#f7b23f" />
      </g>
      <rect width="200" height="112" fill="url(#ga-lit)" opacity="0.5" />
      {/* The ladder: its shadow, its dark side, its face, a line of light. */}
      <g strokeLinecap="round" fill="none">
        <g stroke="#5a2f08" opacity="0.4" filter="url(#ga-soft)" transform="translate(5 4)">
          <path d="M44 108L84 8M68 112l40-100" strokeWidth="7" />
        </g>
        <path d="M52 89.6h23M60 69.6h23M68 49.6h23M76 29.6h23" stroke="#6b3a12" strokeWidth="6" />
        <path d="M52 88h23M60 68h23M68 48h23M76 28h23" stroke="#c98538" strokeWidth="5" />
        <path d="M44 108L84 8M68 112l40-100" stroke="#6b3a12" strokeWidth="8" />
        <path d="M44 108L84 8M68 112l40-100" stroke="#b8732b" strokeWidth="5.5" />
        <path d="M43 106L82 9M67 110l39-97" stroke="#f1c27c" strokeWidth="1.4" />
      </g>
      {/* The snake. */}
      <g fill="none" strokeLinecap="round">
        <path d="M180 20c-30 4-8 28-34 34s-4 30-30 38" stroke="#0a3d20" strokeWidth="17" opacity="0.4" filter="url(#ga-soft)" />
        <path d="M176 15c-30 4-8 28-34 34s-4 30-30 38" stroke="#0f6b36" strokeWidth="15" />
        <path d="M176 13c-30 4-8 28-34 34s-4 30-30 38" stroke="#2fbf62" strokeWidth="10" />
        <path d="M175 10c-28 4-9 26-33 33s-5 29-28 37" stroke="#9ff0b5" strokeWidth="2.4" opacity="0.85" />
        <path d="M176 15c-30 4-8 28-34 34s-4 30-30 38" stroke="#ffe066" strokeWidth="5" strokeDasharray="1 13" />
      </g>
      <ellipse cx="180" cy="14" rx="12.5" ry="10" fill="#0f6b36" />
      <ellipse cx="180" cy="12.5" rx="11" ry="8.3" fill="#2fbf62" />
      <ellipse cx="177" cy="9" rx="5" ry="2.2" fill="#9ff0b5" opacity="0.7" />
      <circle cx="184" cy="10.5" r="3" fill="#fff" />
      <circle cx="184.8" cy="10.5" r="1.5" fill="#111" />
      <path d="M191 16l8 3-6 1 5 4" stroke="#ff3b30" strokeWidth="2" fill="none" strokeLinecap="round" />
      <Die x={150} y={84} size={32} turn={-14} spots={FIVE} />
    </g>
  ),

  // Sumo: two heavy wrestlers crashing in the ring under the lamps, dust flying.
  sumo: (
    <g>
      <radialGradient id="ga-sumo" cx="0.5" cy="0.45" r="0.8">
        <stop offset="0" stopColor="#ff5a3a" />
        <stop offset="1" stopColor="#4a0b0b" />
      </radialGradient>
      <radialGradient id="ga-sand" cx="0.5" cy="0.4" r="0.7">
        <stop offset="0" stopColor="#ffe9b8" />
        <stop offset="1" stopColor="#d9a95a" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-sumo)" />
      <Bokeh spots={[[20, 14, 12, 0.3], [180, 14, 12, 0.3], [100, 4, 16, 0.25]]} fill="#ffd9a0" />
      <ellipse cx="100" cy="68" rx="88" ry="46" fill="#000" opacity="0.45" filter="url(#ga-soft)" />
      <ellipse cx="100" cy="65" rx="84" ry="44" fill="#9a6a2c" />
      <ellipse cx="100" cy="60" rx="84" ry="44" fill="url(#ga-sand)" />
      <ellipse cx="100" cy="60" rx="70" ry="35" fill="none" stroke="#b9853a" strokeWidth="5" />
      <ellipse cx="100" cy="59" rx="70" ry="35" fill="none" stroke="#fff3d6" strokeWidth="1.5" opacity="0.8" />
      {/* Dust kicked up where they meet. */}
      <g fill="#fff6dc" opacity="0.75" filter="url(#ga-soft)">
        <circle cx="100" cy="82" r="8" />
        <circle cx="88" cy="85" r="5" />
        <circle cx="113" cy="85" r="5.5" />
      </g>
      <Orb x={76} y={56} r={26} fill="#3478f6" />
      <Orb x={125} y={56} r={26} fill="#ff3b30" />
      {/* Their belts and top-knots. */}
      <path d="M52 64q24 13 47 2" fill="none" stroke="#0b2a6b" strokeWidth="6" strokeLinecap="round" />
      <path d="M102 66q23 11 47-2" fill="none" stroke="#6b0f0b" strokeWidth="6" strokeLinecap="round" />
      <ellipse cx="76" cy="32" rx="8" ry="5" fill="#15151b" />
      <ellipse cx="125" cy="32" rx="8" ry="5" fill="#15151b" />
      <ellipse cx="74" cy="30.5" rx="3.5" ry="1.5" fill="#fff" opacity="0.3" />
      <ellipse cx="123" cy="30.5" rx="3.5" ry="1.5" fill="#fff" opacity="0.3" />
      <g stroke="#15151b" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d="M80 46l9 3M84 54q5 4 9 0" />
        <path d="M121 46l-9 3M117 54q-5 4-9 0" />
      </g>
      <g stroke="#fff" strokeLinecap="round" opacity="0.95">
        <path d="M100.5 26V13M92 30l-7-10M109 30l7-10" strokeWidth="3.4" />
      </g>
    </g>
  ),

  // Football: a night match, the floodlights in the mist, the goal, and the ball close up on the grass.
  soccer: (
    <g>
      <linearGradient id="ga-soc" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#071a36" />
        <stop offset="0.5" stopColor="#12406b" />
        <stop offset="0.52" stopColor="#1c7a3a" />
        <stop offset="1" stopColor="#0f4d24" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-soc)" />
      {/* The stands, out of focus, and the lamps over them. */}
      <g filter="url(#ga-soft)">
        <rect x="-4" y="30" width="208" height="28" fill="#1b2f55" />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((k) => (
          <circle key={k} cx={8 + k * 14.5} cy={38 + (k % 3) * 5} r="2.2" fill={['#ffd166', '#ff6b6b', '#8ecbff'][k % 3]} opacity="0.8" />
        ))}
      </g>
      <Bokeh spots={[[36, 12, 16, 0.75], [164, 10, 16, 0.75], [100, 6, 10, 0.5]]} />
      <path d="M36 12L-10 112h110z" fill="#fff" opacity="0.07" />
      <path d="M164 10l50 102H96z" fill="#fff" opacity="0.07" />
      {[0, 1, 2, 3, 4].map((k) => (
        <path key={k} d={`M${k * 46 - 14} 112l16-54h23l-16 54z`} fill="#2a9a4c" opacity="0.55" />
      ))}
      <g stroke="#fff" fill="none" strokeLinejoin="round">
        <path d="M22 60V24h72v36" strokeWidth="3.4" />
        <path d="M30 60V30M40 60V30M50 60V30M60 60V30M70 60V30M80 60V30M88 60V30M22 34h72M22 44h72M22 54h72" strokeWidth="0.9" opacity="0.55" />
      </g>
      <ellipse cx="142" cy="103" rx="34" ry="8" fill="#000" opacity="0.5" filter="url(#ga-soft)" />
      <circle cx="138" cy="70" r="32" fill="#f7f7f5" />
      <g fill="#131519">
        <path d="M138 55l12 9-4.5 14h-15l-4.5-14z" />
        <path d="M116 46l9-8 10 3.5-3 10-10 3.5zM161 48l-11-10-9 3.5 3.5 10 10 3.5zM107 77l6-10 10 4.5 1 11-8 7zM169 79l-6-11-10 4.5-1 11 8 7zM127 99l4.5-10h14l4.5 10-11.5 3.5z" />
      </g>
      <circle cx="138" cy="70" r="32" fill="url(#ga-shade)" />
      <ellipse cx="126" cy="54" rx="9" ry="5" fill="#fff" opacity="0.8" transform="rotate(-32 126 54)" />
      <g stroke="#3ecf6a" strokeWidth="2" strokeLinecap="round">
        <path d="M104 106l-3-8M110 108l-1-9M168 107l3-8M174 108l1-7" />
      </g>
    </g>
  ),

  // Billiards: the cloth under the table lamp, the balls close up and shining, the cue across them.
  pool: (
    <g>
      <radialGradient id="ga-pool" cx="0.45" cy="0.3" r="0.9">
        <stop offset="0" stopColor="#2fc27c" />
        <stop offset="0.6" stopColor="#0f6a43" />
        <stop offset="1" stopColor="#042416" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-pool)" />
      <g filter="url(#ga-far)">
        <circle cx="178" cy="16" r="10" fill="#ff453a" opacity="0.7" />
        <circle cx="150" cy="8" r="9" fill="#bf5af2" opacity="0.6" />
        <circle cx="16" cy="16" r="9" fill="#ff9f0a" opacity="0.6" />
      </g>
      <path d="M-12 100L96 32" stroke="#000" strokeWidth="10" strokeLinecap="round" opacity="0.4" filter="url(#ga-soft)" />
      <path d="M-12 92L92 26" stroke="#7a4a1c" strokeWidth="8" strokeLinecap="round" />
      <path d="M-12 91L92 25" stroke="#e8c08a" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M-12 89.5L90 24.5" stroke="#fff3da" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
      <path d="M76 35.5l16-10" stroke="#f4f1ea" strokeWidth="6.5" strokeLinecap="round" />
      <path d="M88 28l4-2.5" stroke="#3aa0d8" strokeWidth="6.5" strokeLinecap="round" />
      <Orb x={64} y={74} r={25} fill="#111216" />
      <circle cx="58" cy="67" r="9.5" fill="#fff" />
      <path d="M55.3 64.3a2.7 2.7 0 115.4 0c0 1.7-1.4 2.1-1.4 2.7a3.2 3.2 0 11-2.6 0c0-.6-1.4-1-1.4-2.7z" fill="none" stroke="#111216" strokeWidth="2" />
      <clipPath id="ga-pool-ball">
        <circle cx="166" cy="76" r="24" />
      </clipPath>
      <ellipse cx="170" cy="99" rx="23" ry="7" fill="#000" opacity="0.42" filter="url(#ga-soft)" />
      <circle cx="166" cy="76" r="24" fill="#f7f4ec" />
      <rect x="138" y="63" width="56" height="26" fill="#2563eb" clipPath="url(#ga-pool-ball)" />
      <circle cx="160" cy="74" r="8" fill="#fff" />
      <path d="M157 70.5q3-2.5 5 0t-5 7h6" fill="none" stroke="#111216" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="166" cy="76" r="24" fill="url(#ga-shade)" />
      <ellipse cx="157" cy="64" rx="7" ry="4" fill="#fff" opacity="0.85" transform="rotate(-32 157 64)" />
      <Orb x={117} y={52} r={28} fill="#ffc21a" />
      <circle cx="110" cy="45" r="10" fill="#fff" />
      <path d="M107.5 40.5l3.5-2v13" fill="none" stroke="#111216" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),

  // The tower battle: two stone towers at sunset, banners out, the sun in a scope's sight.
  battle: (
    <g>
      <linearGradient id="ga-bat" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1d1650" />
        <stop offset="0.5" stopColor="#c8436a" />
        <stop offset="0.78" stopColor="#ff9a4a" />
        <stop offset="1" stopColor="#ffd98a" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-bat)" />
      <circle cx="100" cy="70" r="40" fill="#ffe7a8" opacity="0.6" filter="url(#ga-glow)" />
      <circle cx="100" cy="72" r="22" fill="#fff3c9" />
      <g fill="#fff" opacity="0.35" filter="url(#ga-soft)">
        <ellipse cx="40" cy="22" rx="26" ry="5" />
        <ellipse cx="156" cy="32" rx="30" ry="4.5" />
        <ellipse cx="110" cy="14" rx="18" ry="3.5" />
      </g>
      <path d="M0 112V86q30-18 62-6t60 4 78-10v38z" fill="#4a2148" />
      <path d="M0 112V98q40-14 80-4t120-8v26z" fill="#1f0f26" />
      <Tower x={18} y={44} face="#3478f6" side="#1c3f96" banner="#9cc0ff" dir={1} />
      <Tower x={152} y={38} face="#ff453a" side="#96201a" banner="#ffb0aa" dir={-1} />
      <g stroke="#fff" fill="none" strokeLinecap="round">
        <circle cx="100" cy="60" r="21" strokeWidth="6" opacity="0.25" filter="url(#ga-soft)" />
        <circle cx="100" cy="60" r="21" strokeWidth="2.8" />
        <path d="M100 31v15M100 74v15M71 60h15M114 60h15" strokeWidth="2.6" />
      </g>
      <circle cx="100" cy="60" r="3.2" fill="#ff3b30" />
    </g>
  ),

  // Tanks: dusk over broken ground, one tank firing across, the shell's trail, the blast where it lands.
  tanks: (
    <g>
      <linearGradient id="ga-tank" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#121a44" />
        <stop offset="0.55" stopColor="#a8456a" />
        <stop offset="1" stopColor="#ffab52" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-tank)" />
      <g fill="#fff" opacity="0.8">
        <circle cx="24" cy="12" r="0.9" />
        <circle cx="70" cy="8" r="1.1" />
        <circle cx="120" cy="14" r="0.8" />
        <circle cx="186" cy="10" r="1" />
      </g>
      <circle cx="164" cy="20" r="16" fill="#fff0b8" opacity="0.4" filter="url(#ga-glow)" />
      <circle cx="164" cy="20" r="9" fill="#fff3c4" />
      <path d="M0 112V70q30-16 60-6t50-2 40 6 50-8v52z" fill="#5b3558" opacity="0.6" />
      <path d="M0 112V80q24-12 46-4t38 2 30 12 40-14 46 4v32z" fill="#6f4a2a" />
      <path d="M0 80q24-12 46-4t38 2 30 12 40-14 46 4" fill="none" stroke="#c98a4a" strokeWidth="2" opacity="0.7" />
      <path d="M0 112V94q30-8 60 0t70 2 70-6v22z" fill="#3a2516" />
      {/* The blast, and its smoke. */}
      <circle cx="140" cy="62" r="24" fill="#ff7a1a" opacity="0.75" filter="url(#ga-glow)" />
      <g fill="#3a2a2a" opacity="0.55" filter="url(#ga-soft)">
        <circle cx="128" cy="40" r="9" />
        <circle cx="146" cy="32" r="11" />
        <circle cx="158" cy="44" r="7" />
      </g>
      <path d="M126 76l5-20 6 10 9-17 1 18 13-7-9 14 12 6h-42l8-7z" fill="#ff9f0a" />
      <path d="M130 76l4-11 4 7 6-10 1 11 7-3-5 8z" fill="#fff2a8" />
      <path d="M62 34q34-34 64 22" fill="none" stroke="#fff" strokeWidth="5" opacity="0.3" filter="url(#ga-soft)" />
      <path d="M62 34q34-34 64 22" fill="none" stroke="#fff6d6" strokeWidth="2.2" strokeDasharray="3 5" strokeLinecap="round" />
      {/* The tank firing: tracks, hull, turret, gun, and the flash at its muzzle. */}
      <g>
        <ellipse cx="38" cy="80" rx="26" ry="5" fill="#000" opacity="0.45" filter="url(#ga-soft)" />
        <rect x="14" y="64" width="46" height="15" rx="7.5" fill="#141f12" />
        {[23, 33, 43, 52].map((x) => (
          <g key={x}>
            <circle cx={x} cy="71.5" r="4.2" fill="#5d6b58" />
            <circle cx={x} cy="71.5" r="1.6" fill="#141f12" />
          </g>
        ))}
        <path d="M18 64l6-12h26l6 12z" fill="#3d8c33" />
        <path d="M18 64l6-12h26l6 12z" fill="url(#ga-lit)" />
        <rect x="27" y="42" width="19" height="12" rx="5" fill="#57b049" />
        <rect x="27" y="42" width="19" height="12" rx="5" fill="url(#ga-lit)" />
        <path d="M43 46l21-13" stroke="#1f5a19" strokeWidth="6.5" strokeLinecap="round" />
        <path d="M43 45l21-13" stroke="#57b049" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="67" cy="30" r="9" fill="#ffd34d" opacity="0.8" filter="url(#ga-soft)" />
        <circle cx="66.5" cy="30.5" r="3.5" fill="#fff" />
      </g>
      {/* The other tank, further off. */}
      <g>
        <rect x="158" y="62" width="34" height="11" rx="5.5" fill="#2b1414" />
        <path d="M162 62l4-9h18l4 9z" fill="#c8453d" />
        <path d="M162 62l4-9h18l4 9z" fill="url(#ga-lit)" />
        <rect x="168" y="46" width="13" height="9" rx="4" fill="#e2675f" />
        <path d="M170 49l-16-9" stroke="#8f2a25" strokeWidth="4.5" strokeLinecap="round" />
      </g>
    </g>
  ),

  // Backgammon: the board close up, the points inlaid, checkers stacked with thick edges, two dice thrown.
  backgammon: (
    <g>
      <linearGradient id="ga-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f6e2b5" />
        <stop offset="1" stopColor="#d9b877" />
      </linearGradient>
      <linearGradient id="ga-bgw" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#4a2812" />
        <stop offset="0.5" stopColor="#8a5327" />
        <stop offset="1" stopColor="#4a2812" />
      </linearGradient>
      <rect width="200" height="112" fill="#4a2812" />
      <rect x="8" y="-6" width="184" height="124" fill="url(#ga-bg)" />
      {[0, 1, 2, 3].map((k) => (
        <g key={k}>
          <path d={`M${13 + k * 20} -6l9.5 54 9.5-54z`} fill={k % 2 ? '#26334d' : '#b8322c'} />
          <path d={`M${13 + k * 20} 118l9.5-54 9.5 54z`} fill={k % 2 ? '#b8322c' : '#26334d'} />
          <path d={`M${108 + k * 20} -6l9.5 54 9.5-54z`} fill={k % 2 ? '#26334d' : '#b8322c'} />
          <path d={`M${108 + k * 20} 118l9.5-54 9.5 54z`} fill={k % 2 ? '#b8322c' : '#26334d'} />
        </g>
      ))}
      <rect x="8" y="-6" width="184" height="124" fill="url(#ga-lit)" opacity="0.35" />
      <rect x="93" y="-6" width="14" height="124" fill="url(#ga-bgw)" />
      <rect x="97" y="20" width="6" height="18" rx="2" fill="#d9a441" />
      <rect x="97" y="74" width="6" height="18" rx="2" fill="#d9a441" />
      <rect x="-4" y="-6" width="12" height="124" fill="url(#ga-bgw)" />
      <rect x="192" y="-6" width="12" height="124" fill="url(#ga-bgw)" />
      <Disc x={22.5} y={98} r={10.5} fill="#fbf4e4" edge="#b9a988" />
      <Disc x={22.5} y={86} r={10.5} fill="#fbf4e4" edge="#b9a988" />
      <Disc x={22.5} y={74} r={10.5} fill="#fbf4e4" edge="#b9a988" />
      <Disc x={62.5} y={22} r={10.5} fill="#33292a" edge="#0f0b0c" />
      <Disc x={62.5} y={10} r={10.5} fill="#33292a" edge="#0f0b0c" />
      <Disc x={177.5} y={96} r={10.5} fill="#33292a" edge="#0f0b0c" />
      <Disc x={177.5} y={84} r={10.5} fill="#33292a" edge="#0f0b0c" />
      <Disc x={177.5} y={12} r={10.5} fill="#fbf4e4" edge="#b9a988" />
      <Die x={127} y={60} size={30} turn={-12} spots={SIX} />
      <Die x={158} y={52} size={30} turn={18} spots={THREE} />
    </g>
  ),

  // Chess: a king and a knight in a shaft of light, the board running away behind them.
  chess: (
    <g>
      <radialGradient id="ga-chess" cx="0.5" cy="0.2" r="0.9">
        <stop offset="0" stopColor="#3f5fb5" />
        <stop offset="0.6" stopColor="#16224a" />
        <stop offset="1" stopColor="#070b1c" />
      </radialGradient>
      <linearGradient id="ga-ivory" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#fffdf5" />
        <stop offset="0.55" stopColor="#f1e3c3" />
        <stop offset="1" stopColor="#a58f66" />
      </linearGradient>
      <linearGradient id="ga-ebony" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#6b6384" />
        <stop offset="0.35" stopColor="#2a2438" />
        <stop offset="1" stopColor="#0a0812" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-chess)" />
      <path d="M70 -10h60l40 130H30z" fill="#fff" opacity="0.07" />
      <g transform="translate(0 76) skewX(-24)">
        <Squares x={-10} y={0} size={26} n={10} light="#eadfc6" dark="#6f5136" />
      </g>
      <rect y="76" width="200" height="36" fill="url(#ga-lit)" opacity="0.6" />
      <ellipse cx="82" cy="95" rx="34" ry="6" fill="#000" opacity="0.5" filter="url(#ga-soft)" />
      <ellipse cx="148" cy="96" rx="36" ry="6" fill="#000" opacity="0.5" filter="url(#ga-soft)" />
      {/* The king, ivory. */}
      <g fill="url(#ga-ivory)" stroke="#3a2c18" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M76 6h6v7h7v6h-7v9h-6v-9h-7v-6h7z" />
        <path d="M57 46c0-10 9-16 22-16s22 6 22 16c0 11-7 17-9 33H66c-2-16-9-22-9-33z" />
        <path d="M62 78h34l3 7H59z" />
        <path d="M54 85h50l4 9H50z" />
      </g>
      <path d="M66 36q-5 8 2 38" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
      {/* The knight, dark, the light catching its edge. */}
      <g fill="url(#ga-ebony)" stroke="#05040a" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M122 84c1-17 9-23 15-32l-12 6c-3 1.5-7 .8-8.500-2-1.600-2.600-1-5.500 1-8l14-16 2-13 9 9c16 3.500 25 16.500 25 34v22z" />
        <path d="M124 84h48l3 6h-54z" />
        <path d="M116 90h64l4 8h-72z" />
      </g>
      <path d="M133 34l-13 15M134 24l-1 8" fill="none" stroke="#b9b0dd" strokeWidth="1.8" strokeLinecap="round" opacity="0.8" />
      <circle cx="137" cy="38" r="2.6" fill="#f4ecd6" />
      <path d="M154 40c5 6.500 7.500 14 7.500 24" fill="none" stroke="#8d84b0" strokeWidth="2" opacity="0.5" strokeLinecap="round" />
    </g>
  ),

  // Checkers: the board seen across it, thick red and blue pieces on its dark squares, one stacked and crowned.
  checkers: (
    <g>
      <rect width="200" height="112" fill="#3a1f0e" />
      <g transform="translate(8 -10) skewX(-6)">
        <Squares x={0} y={0} size={34} n={6} light="#f1dfbd" dark="#a26c43" />
      </g>
      <rect width="200" height="112" fill="url(#ga-lit)" opacity="0.45" />
      <Disc x={55} y={22} r={13.5} fill="#ff453a" edge="#8f1512" />
      <Disc x={123} y={22} r={13.5} fill="#ff453a" edge="#8f1512" />
      <Disc x={85} y={55} r={14} fill="#ff453a" edge="#8f1512" />
      <Disc x={153} y={55} r={14} fill="#3478f6" edge="#123a8f" />
      <Disc x={47} y={88} r={14.5} fill="#3478f6" edge="#123a8f" />
      <Disc x={115} y={90} r={14.5} fill="#3478f6" edge="#123a8f" />
      <Disc x={115} y={84} r={14.5} fill="#3478f6" edge="#123a8f" />
      <circle cx="115" cy="83" r="12" fill="#ffd34d" opacity="0.5" filter="url(#ga-glow)" />
      <path d="M105.5 89.300l-1.800-11 5.600 4 5.700-7.500 5.700 7.500 5.600-4-1.800 11z" fill="#8a5a00" />
      <path d="M105.5 88l-1.800-11 5.600 4 5.700-7.500 5.700 7.500 5.600-4-1.800 11z" fill="#ffd34d" />
      <path d="M106.5 86.5h17" stroke="#fff3b8" strokeWidth="1.2" strokeLinecap="round" />
    </g>
  ),

  // The slingshot battle: a sunny field, the other side's tower and its soldiers marching out, and a bomb flying at
  // them from the slingshot at the left, fuse burning.
  siege: (
    <g>
      <linearGradient id="ga-siege" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#4aa3ef" />
        <stop offset="0.7" stopColor="#bfe4ff" />
        <stop offset="1" stopColor="#fff1d6" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-siege)" />
      <circle cx="40" cy="22" r="18" fill="#fff6cf" opacity="0.6" filter="url(#ga-glow)" />
      <circle cx="40" cy="22" r="9" fill="#fff6cf" />
      <g fill="#fff" opacity="0.9">
        <path d="M70 26a7 7 0 0113-3 9 9 0 0116 3 5.5 5.5 0 010 11h-27a5.5 5.5 0 01-2-11z" />
      </g>
      <path d="M0 112V86q50-10 100 0t100 0v26z" fill="#8cc47a" />
      <path d="M0 112V94q60-6 120 0t80 0v18z" fill="#4f9a3f" />
      {/* The other side's tower at the right, its soldiers marching out at us with their spears. */}
      <g>
        <ellipse cx="172" cy="96" rx="20" ry="3" fill="#000" opacity="0.25" />
        <path d="M156 96l3-62h26l3 62z" fill="#9a9ea5" />
        <path d="M156 96l3-62h26l3 62z" fill="url(#ga-lit)" opacity="0.6" />
        <path d="M159 44h26M158 56h28M157 68h30M157 80h30" stroke="#6e747c" strokeWidth="0.8" />
        {[159, 166, 173, 180].map((x) => (
          <rect key={x} x={x} y="28" width="5" height="6" fill="#a7abb1" />
        ))}
        <rect x="159" y="38" width="26" height="4" fill="#e8433f" />
        <path d="M167 96v-9a5 5 0 0110 0v9z" fill="#3a2410" />
        <path d="M181 28v-14" stroke="#4a3220" strokeWidth="1.6" />
        <path d="M181 14l12 4-12 4z" fill="#ff453a" />
      </g>
      {[[140, 95], [124, 95], [108, 95]].map(([x, y]) => (
        <g key={x} stroke="#1a1a22" strokeWidth="1.6" strokeLinecap="round" fill="none">
          <circle cx={x} cy={y - 15} r="3" fill="#f1c7a1" stroke="none" />
          <path d={`M${x - 3.2} ${y - 16.5}a3.2 3.2 0 016.4 0z`} fill="#7e1c22" stroke="none" />
          <path d={`M${x} ${y - 12}v6M${x} ${y - 6}l-3 6M${x} ${y - 6}l3 6M${x} ${y - 10}l-4 3`} stroke="#c8323a" />
          <path d={`M${x - 6} ${y - 4}l-4-16`} stroke="#5a3412" strokeWidth="1" />
        </g>
      ))}
      {/* The bomb's arc and the bomb, its fuse burning. */}
      <path d="M24 78q50-74 100 6" fill="none" stroke="#fff" strokeWidth="2.2" strokeDasharray="3 5" strokeLinecap="round" opacity="0.9" />
      <circle cx="90" cy="40" r="12" fill="#ffb02e" opacity="0.5" filter="url(#ga-glow)" />
      <Orb x={86} y={38} r={8} fill="#2a2d35" shadow={false} />
      <path d="M90 31q4-5 8-3" stroke="#c9a36a" strokeWidth="1.6" fill="none" />
      <circle cx="98.5" cy="28" r="2.6" fill="#ffd34d" />
      {/* The slingshot at the left: its fork, the bands drawn back, a bomb in the pouch. */}
      <g strokeLinecap="round">
        <ellipse cx="22" cy="104" rx="9" ry="2" fill="#000" opacity="0.25" />
        <path d="M22 104V86" stroke="#5a3412" strokeWidth="5" />
        <path d="M22 104V86" stroke="#a8703a" strokeWidth="3.4" />
        <rect x="19.5" y="92" width="5" height="5" fill="#3478f6" />
        <path d="M22 87l6-10" stroke="#5a3412" strokeWidth="4" />
        <path d="M22 87l6-10" stroke="#a8703a" strokeWidth="2.6" />
        <path d="M28 77L12 84" stroke="#4a1f0e" strokeWidth="1.8" />
        <ellipse cx="11" cy="84" rx="5" ry="4.2" fill="#3a2410" />
        <Orb x={11} y={83.5} r={3.8} fill="#2a2d35" shadow={false} />
        <path d="M16 77L12 84" stroke="#4a1f0e" strokeWidth="1.8" />
        <path d="M22 87l-6-10" stroke="#5a3412" strokeWidth="4" />
        <path d="M22 87l-6-10" stroke="#a8703a" strokeWidth="2.6" />
      </g>
    </g>
  ),

  // Balance (one player): a full cup on a tray tipped to one side, steam rising in the café's warm light.
  balance: (
    <g>
      <radialGradient id="ga-bal" cx="0.7" cy="0.2" r="1">
        <stop offset="0" stopColor="#ffd08a" />
        <stop offset="0.5" stopColor="#f0792b" />
        <stop offset="1" stopColor="#6b2408" />
      </radialGradient>
      <linearGradient id="ga-cup" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.6" stopColor="#f3e9d6" />
        <stop offset="1" stopColor="#b7a586" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-bal)" />
      <Bokeh spots={[[22, 20, 13, 0.35], [52, 10, 8, 0.3], [178, 30, 15, 0.3], [14, 62, 9, 0.25]]} fill="#fff1c9" />
      <g transform="rotate(-9 100 76)">
        <ellipse cx="102" cy="94" rx="80" ry="13" fill="#000" opacity="0.45" filter="url(#ga-soft)" />
        <ellipse cx="100" cy="85" rx="78" ry="15" fill="#0c1430" />
        <ellipse cx="100" cy="80" rx="78" ry="15" fill="#1e2f5e" />
        <ellipse cx="100" cy="79" rx="70" ry="11.5" fill="#2f4687" />
        <path d="M34 76q66-16 132 0" fill="none" stroke="#8fa8e8" strokeWidth="1.6" opacity="0.7" />
        <ellipse cx="100" cy="80" rx="33" ry="6.5" fill="#0c1430" opacity="0.45" />
        <ellipse cx="100" cy="77.5" rx="33" ry="6.5" fill="#f6eedd" />
        <path d="M123 44c17-2 17 22-3 20" fill="none" stroke="#b7a586" strokeWidth="7" strokeLinecap="round" />
        <path d="M123 43c17-2 17 22-3 20" fill="none" stroke="#fbf5e8" strokeWidth="5" strokeLinecap="round" />
        <path d="M75 36h50l-5 37q-20 8-40 0z" fill="url(#ga-cup)" />
        <ellipse cx="100" cy="36" rx="25" ry="6.5" fill="#fffdf6" />
        <ellipse cx="100" cy="36.6" rx="21" ry="4.8" fill="#4a2410" />
        <ellipse cx="96" cy="35.5" rx="12" ry="2.2" fill="#b06a35" opacity="0.8" />
        <path d="M80 41l4 30" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" opacity="0.85" />
      </g>
      <g fill="none" stroke="#fff" strokeLinecap="round" filter="url(#ga-soft)" opacity="0.85">
        <path d="M86 26q-7-8 0-15t0-14" strokeWidth="5" />
        <path d="M104 23q-7-8 0-15t0-14" strokeWidth="5" />
      </g>
    </g>
  ),

  // The tightrope (one player): a walker with a pole high over the town at sunrise.
  tightrope: (
    <g>
      <linearGradient id="ga-rope" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#1f6fd6" />
        <stop offset="0.6" stopColor="#7cc4ff" />
        <stop offset="1" stopColor="#ffe3b0" />
      </linearGradient>
      <rect width="200" height="112" fill="url(#ga-rope)" />
      <circle cx="160" cy="26" r="34" fill="#fff6c9" opacity="0.6" filter="url(#ga-glow)" />
      <circle cx="160" cy="26" r="14" fill="#fffbe6" />
      <g fill="#fff" opacity="0.1">
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <path key={k} d="M160 26L150 -120h20z" transform={`rotate(${150 + k * 24} 160 26)`} />
        ))}
      </g>
      <g fill="#fff">
        <path d="M14 32a10 10 0 0119-4 12 12 0 0122 4 8 8 0 010 16H18a8 8 0 01-4-16z" opacity="0.95" />
        <path d="M112 58a7 7 0 0113-3 9 9 0 0116 3 5.5 5.5 0 010 11h-27a5.5 5.5 0 01-2-11z" opacity="0.7" />
      </g>
      <g filter="url(#ga-soft)" opacity="0.6">
        <path d="M0 112V98h22V86h18v14h26V92h20v20zM120 112V94h24V84h16v16h22V90h18v22z" fill="#2a5a94" />
      </g>
      <path d="M0 112v-8h30V96h20v10h30v-6h24v12zM110 112v-10h20v-8h18v12h26v-8h26v14z" fill="#16335c" />
      <g fill="#ffd98a">
        <rect x="36" y="100" width="3" height="4" />
        <rect x="44" y="104" width="3" height="4" />
        <rect x="136" y="98" width="3" height="4" />
        <rect x="160" y="104" width="3" height="4" />
      </g>
      <path d="M-4 82q104 10 208-2" fill="none" stroke="#3a2410" strokeWidth="4.5" />
      <path d="M-4 81q104 10 208-2" fill="none" stroke="#c99a5b" strokeWidth="1.5" />
      <g transform="rotate(7 100 84)">
        <g stroke="#0f1a36" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M91 85l9-23 9 23M100 62V40" />
          <path d="M100 47l-17 5M100 47l17 5" />
        </g>
        <path d="M100 62V40" stroke="#ff453a" strokeWidth="7.5" strokeLinecap="round" />
        <path d="M97.5 60V42" stroke="#ff9a92" strokeWidth="1.6" strokeLinecap="round" />
        <Orb x={100} y={28} r={10.5} fill="#ffcf9e" shadow={false} />
        <path d="M90 25q10-12 20 0" fill="#0f1a36" />
        <path d="M42 52q58-11 116 0" fill="none" stroke="#7a3410" strokeWidth="5.5" strokeLinecap="round" />
        <path d="M42 51q58-11 116 0" fill="none" stroke="#ffb14a" strokeWidth="3.2" strokeLinecap="round" />
        <Orb x={42} y={51.5} r={6} fill="#ff453a" shadow={false} />
        <Orb x={158} y={51.5} r={6} fill="#ff453a" shadow={false} />
      </g>
      <g stroke="#16335c" strokeWidth="1.6" fill="none" strokeLinecap="round">
        <path d="M60 22q4-4 8 0q4-4 8 0M84 14q3-3 6 0q3-3 6 0" />
      </g>
    </g>
  ),

  // The ball and the holes (one player): a wooden board tipped under the lamp, raised walls, dark holes, a steel ball.
  holes: (
    <g>
      <radialGradient id="ga-holes" cx="0.4" cy="0.3" r="0.95">
        <stop offset="0" stopColor="#f1bd74" />
        <stop offset="0.65" stopColor="#b9772f" />
        <stop offset="1" stopColor="#5a3210" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-holes)" />
      <g stroke="#7a4a1c" strokeOpacity="0.35" strokeWidth="1.3" fill="none">
        <path d="M0 14q60 8 200-4M0 30q70-6 200 4M0 54q80-10 200 6M0 72q60 6 200-2M0 92q90 8 200-6" />
      </g>
      {/* The walls: a shadow thrown, a dark side, a lit top. */}
      {[[-4, 40, 86, 10], [112, 64, 96, 10], [112, 16, 10, 58]].map(([x, y, w, h]) => (
        <g key={`${x}${y}`}>
          <rect x={x + 3} y={y + 5} width={w} height={h} rx="4" fill="#000" opacity="0.4" filter="url(#ga-soft)" />
          <rect x={x} y={y + 3} width={w} height={h} rx="4" fill="#7a4a1c" />
          <rect x={x} y={y} width={w} height={h} rx="4" fill="#fde9c4" />
          <rect x={x} y={y} width={w} height={h} rx="4" fill="url(#ga-lit)" opacity="0.5" />
        </g>
      ))}
      {[[38, 84, 12], [148, 96, 10], [84, 18, 10]].map(([x, y, r]) => (
        <g key={`${x}${y}`}>
          <circle cx={x} cy={y} r={r + 2.5} fill="#f6cf94" opacity="0.6" />
          <circle cx={x} cy={y} r={r + 1} fill="#4a2a0c" />
          <circle cx={x} cy={y + 2} r={r} fill="#0a0502" />
        </g>
      ))}
      <circle cx="160" cy="38" r="20" fill="#ffd34d" opacity="0.55" filter="url(#ga-glow)" />
      <circle cx="160" cy="38" r="15" fill="#4a2a0c" />
      <circle cx="160" cy="40" r="13" fill="#0a0502" />
      <circle cx="160" cy="38" r="17.5" fill="none" stroke="#ffe066" strokeWidth="2.6" strokeDasharray="5 4" />
      <path d="M160 38V6" stroke="#5a3a1c" strokeWidth="3.6" strokeLinecap="round" />
      <path d="M160 38V6" stroke="#fffaf0" strokeWidth="2" strokeLinecap="round" />
      <path d="M161 7l20 6.5-20 6.5z" fill="#ff453a" />
      <path d="M161 7l20 6.5-20 2z" fill="#ff8a82" />
      <Orb x={84} y={74} r={15} fill="#c3ccd8" />
    </g>
  ),

  // The sniper (one player): the town at night through a scope, glass glinting, the cross on a figure on a roof.
  sniper: (
    <g>
      <linearGradient id="ga-snipe" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#070b22" />
        <stop offset="0.7" stopColor="#2a2f73" />
        <stop offset="1" stopColor="#7a3a6b" />
      </linearGradient>
      <radialGradient id="ga-lens" cx="0.4" cy="0.35" r="0.8">
        <stop offset="0" stopColor="#5fa0ff" stopOpacity="0.55" />
        <stop offset="1" stopColor="#10204d" stopOpacity="0.9" />
      </radialGradient>
      <rect width="200" height="112" fill="url(#ga-snipe)" />
      <circle cx="166" cy="18" r="16" fill="#f3e9c6" opacity="0.35" filter="url(#ga-glow)" />
      <circle cx="166" cy="18" r="8" fill="#f8f0d2" />
      <g fill="#fff" opacity="0.8">
        <circle cx="26" cy="16" r="1.1" />
        <circle cx="52" cy="8" r="0.9" />
        <circle cx="140" cy="8" r="0.9" />
        <circle cx="12" cy="44" r="1" />
        <circle cx="190" cy="44" r="0.9" />
      </g>
      <g filter="url(#ga-soft)" opacity="0.7">
        <path d="M0 112V60h18V48h16v20h18V56h14v56zM134 112V52h18V42h14v18h16V50h18v62z" fill="#141a45" />
      </g>
      <path d="M0 112V72h24V56h20v22h14V64h18v48zM124 112V60h22V48h16v24h14V54h24v58z" fill="#05071a" />
      <g fill="#ffd34d">
        {[[28, 62], [36, 72], [64, 72], [150, 56], [182, 62], [130, 74], [10, 84], [190, 80]].map(([x, y]) => (
          <g key={`${x}${y}`}>
            <rect x={x - 1} y={y - 1} width="6" height="7" opacity="0.4" filter="url(#ga-soft)" />
            <rect x={x} y={y} width="4" height="5" />
          </g>
        ))}
      </g>
      {/* The scope: what it sees, then its glass and its rim. */}
      <circle cx="100" cy="56" r="43" fill="#0c1740" />
      <circle cx="100" cy="56" r="43" fill="url(#ga-lens)" />
      <path d="M66 100V80h68v20" fill="#05071a" />
      <path d="M66 80h68" stroke="#3a4a8f" strokeWidth="1.5" />
      <g stroke="#f4f1ea" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M100 60v14M100 74l-6 7M100 74l6 7M100 64l-10 6M100 64l10 5" />
      </g>
      <circle cx="100" cy="51" r="7" fill="#f4f1ea" />
      <path d="M68 34a43 43 0 0138-21" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.35" />
      <circle cx="100" cy="56" r="45" fill="none" stroke="#000" strokeWidth="12" opacity="0.5" filter="url(#ga-soft)" />
      <circle cx="100" cy="56" r="44" fill="none" stroke="#05060f" strokeWidth="10" />
      <circle cx="100" cy="56" r="48.5" fill="none" stroke="#3b4470" strokeWidth="1.5" />
      <circle cx="100" cy="56" r="39" fill="none" stroke="#7fb0ff" strokeOpacity="0.55" strokeWidth="1.2" />
      <g stroke="#ff3b30" strokeLinecap="round">
        <path d="M61 56h27M112 56h27M100 17v27M100 68v27" strokeWidth="5" opacity="0.4" filter="url(#ga-soft)" />
        <path d="M61 56h27M112 56h27M100 17v27M100 68v27" strokeWidth="1.8" />
      </g>
      <circle cx="100" cy="51" r="4" fill="#ff3b30" opacity="0.6" filter="url(#ga-soft)" />
      <circle cx="100" cy="51" r="1.9" fill="#ff3b30" />
    </g>
  ),
}
