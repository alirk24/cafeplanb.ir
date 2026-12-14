// The types of battle.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Point = { x: number; y: number }

export const FIELD_W: number
export const VIEW_H: number
export const TOWER_X: { blue: number; red: number }
export const TOWER_REACH: number
export const SOLDIER: number
export const HEAD: number
export const RELOAD_SECONDS: number
export const DIR: { blue: 1; red: -1 }

export type Team = 'blue' | 'red'
export const HORIZON_Y: number
export const SOLDIER_H: number
export function laneOf(id: number): number
export function distanceFrom(team: Team, x: number): number
export function project(team: Team, x: number, lane?: number): { x: number; y: number; scale: number }
export function bodyInView(team: Team, x: number, lane: number): { size: number; r: number; feet: Point; head: Point; neck: Point; hip: Point }
export function hitInView(team: Team, x: number, lane: number, p: Point): 'head' | 'body' | null
