// The types of chess.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Colour = 'w' | 'b'
export type Piece = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K' | 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export type Kind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export type Promo = 'q' | 'r' | 'b' | 'n'
export type Position = {
  board: (Piece | null)[]
  turn: Colour
  castle: { K: boolean; Q: boolean; k: boolean; q: boolean }
  ep: number | null
  half: number
}
export type Move = { from: number; to: number; promo?: Promo; castle?: 'k' | 'q'; enPassant?: boolean; double?: boolean }
export type Standing = 'checkmate' | 'stalemate' | 'fifty' | 'material' | 'check' | null

export const SIZE: number
export const WORTH: Record<Kind, number>

export function start(): Position
export function colourOf(piece: Piece): Colour
export function otherColour(colour: Colour): Colour
export function kindOf(piece: Piece): Kind
export function attacked(board: (Piece | null)[], square: number, by: Colour): boolean
export function kingOf(board: (Piece | null)[], colour: Colour): number
export function inCheck(pos: Position, colour?: Colour): boolean
export function apply(pos: Position, move: Move): Position
export function taken(pos: Position, move: Move): Piece | null
export function moves(pos: Position): Move[]
export function find(allowed: Move[], from: number, to: number, promo?: Promo): Move | null
export function bare(board: (Piece | null)[]): boolean
export function standing(pos: Position, allowed?: Move[]): Standing
export function key(pos: Position): string
