// The types of checkers.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Side = 'c' | 'o'
export type Piece = 'c' | 'C' | 'o' | 'O'
export type Board = (Piece | null)[]
export type Turn = { from: number; path: number[]; taken: number[] }

export const SIZE: number
export const PIECES: number

export function start(): Board
export function sideOf(piece: Piece): Side
export function otherSide(side: Side): Side
export function isKing(piece: Piece): boolean
export function isDark(i: number): boolean
export function turns(board: Board, side: Side): Turn[]
export function crowns(board: Board, turn: Turn): boolean
export function apply(board: Board, turn: Turn): Board
export function find(allowed: Turn[], from: number, path: number[]): Turn | null
export function continuing(allowed: Turn[], from: number, path: number[]): Turn[]
export function count(board: Board, side: Side): { pieces: number; kings: number }
