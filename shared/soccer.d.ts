// The types of soccer.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Spot = { x: number; y: number }
export type Lineup = { pieces: Record<string, Spot[]>; ball: Spot }
export type Body = { x: number; y: number; vx: number; vy: number; r: number; m: number; ball: boolean }
export type Hit = { kind: 'ball' | 'piece' | 'wall' | 'post'; power: number; x: number; y: number; between?: [number, number] }
export type Goal = 'top' | 'bottom' | null

export const HALF_WIDTH: number
export const HALF_LENGTH: number
export const GOAL_HALF: number
export const GOAL_DEPTH: number
export const PIECE_RADIUS: number
export const BALL_RADIUS: number
export const PIECES: number
export const GOALS_TO_WIN: number
export const MOST_PASSES: number
export const MOST_SHOT: number
export const LEAST_SHOT: number
export const STEP: number
export const MOST_STEPS: number
export const WALLS: [number, number, number, number][]

export function kickOff(challengerId: string, opponentId: string): Lineup
export function worldOf(start: Lineup, challengerId: string, opponentId: string): Body[]
export function clampShot(x: number, y: number): Spot
export function startShot(world: Body[], piece: number, shot: Spot): Body[]
export function stepWorld(world: Body[]): { hits: Hit[]; goal: Goal; trapped: number | null }
export function stopped(world: Body[]): boolean
export function playShot(start: Lineup, challengerId: string, opponentId: string, piece: number, shot: Spot): { end: Lineup; goal: Goal; steps: number; pass: boolean; receiver: number | null }
export function placeForShot(lineup: Lineup, challengerId: string, opponentId: string, receiver: number): Spot | null
