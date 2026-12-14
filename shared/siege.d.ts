// The types of siege.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Team = 'blue' | 'red'
export type Spot = { x: number; y: number }
export type Field = { hills: { x: number; h: number; w: number }[] }

export const W: number
export const H: number
export const GROUND: number
export const DIR: Record<Team, 1 | -1>
export const TOWER_X: Record<Team, number>
export const TOWER_W: number
export const TOWER_H: number
export const TOWER_REACH: number
export const SOLDIER_H: number
export const BOMB: number
export const MOST_SPEED: number
export const GRAVITY: number
export const BLAST: number
export const RELOAD_SECONDS: number
export const STEP: number
export const PATH_EVERY: number
export const FLAT_FIELD: Field

export function launchPoint(team: Team): Spot
export function launch(angle: number, power: number): Spot
export function makeField(seed: number): Field
export function groundAt(x: number, field?: Field): number
export function flyBomb(from: Spot, v: Spot, field?: Field): { path: [number, number][]; impact: Spot | null; steps: number }
export function throwFrom(team: Team, angle: number, power: number, field?: Field): { path: [number, number][]; impact: Spot | null; steps: number }
export function caught<S extends { team: Team; x: number }>(impact: Spot, soldiers: S[], enemy: Team, field?: Field): S[]
