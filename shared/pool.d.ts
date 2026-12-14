// The types of pool.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Ball = { n: number; x: number; y: number }
export type Moving = { n: number; x: number; y: number; vx: number; vy: number; down: boolean }
export type PoolHit = { kind: 'ball' | 'cushion'; a: number; b?: number; power: number }
export type Group = 'cue' | 'black' | 'solids' | 'stripes'

export const HALF_W: number
export const HALF_L: number
export const R: number
export const MOST_SHOT: number
export const LEAST_SHOT: number
export const STEP: number
export const MOST_STEPS: number
export const HEAD_SPOT: { x: number; y: number }
export const FOOT_SPOT: { x: number; y: number }
export const POCKETS: { x: number; y: number; r: number }[]
export const CUSHIONS: [number, number, number, number][]

export function groupOf(n: number): Group
export function rack(): Ball[]
export function worldOf(balls: Ball[]): Moving[]
export function clampShot(x: number, y: number): { x: number; y: number }
export function stepWorld(world: Moving[]): { hits: PoolHit[]; dropped: number[] }
export function stopped(world: Moving[]): boolean
export function playShot(balls: Ball[], shot: { x: number; y: number }): { end: Ball[]; dropped: number[]; firstHit: number | null; steps: number }
export function freeSpot(balls: Ball[], spot: { x: number; y: number }): { x: number; y: number }
