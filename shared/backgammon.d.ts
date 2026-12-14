// The types of backgammon.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Side = 'c' | 'o'
export type Position = { points: number[]; bar: Record<Side, number>; off: Record<Side, number> }
export type Move = { from: number | 'bar'; to: number | 'off'; die: number; hit?: boolean }

export const POINTS: number
export const CHECKERS: number

export function start(): Position
export function otherSide(side: Side): Side
export function mine(pos: Position, side: Side, i: number): number
export function distance(side: Side, i: number): number
export function singleMoves(pos: Position, side: Side, die: number): Move[]
export function apply(pos: Position, side: Side, move: Move): Position
export function diceToPlay(dice: [number, number]): number[]
export function turns(pos: Position, side: Side, dice: [number, number]): Move[][]
export function isAllowed(allowed: Move[][], moves: Move[]): boolean
export function continuing(allowed: Move[][], moves: Move[]): Move[][]
export function pips(pos: Position, side: Side): number
export function winKind(pos: Position, side: Side): 1 | 2 | 3
export function handKey(game: { id: string; rolls: number; turns: number }): string
