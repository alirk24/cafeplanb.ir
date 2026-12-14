// The types of tanks.js, for the web app (which is TypeScript); the server uses the JavaScript as it is.

export type Point = { x: number; y: number }
export type TankOnField = { id: string; x: number; hp: number }

export const W: number
export const H: number
export const COLUMNS: number
export const TANK_W: number
export const TANK_H: number
export const BARREL: number
export const HP: number
export const FUEL: number
export const MOST_SPEED: number
export const GRAVITY: number
export const BLAST: number
export const STEP: number
export const MOST_WIND: number

export function makeTerrain(seed: number): number[]
export function groundAt(terrain: number[], x: number): number
export function tankY(terrain: number[], x: number): number
export function driveTo(from: number, drive: number, other: number): number
export function gunAt(terrain: number[], x: number): Point
export function flyShell(
  terrain: number[],
  tanks: TankOnField[],
  shooter: string,
  from: Point,
  v: Point,
  wind: number,
): { path: [number, number][]; impact: Point | null; tank: string | null; steps: number }
export function dig(terrain: number[], cx: number, cy: number, r?: number): number[]
export function reached(terrain: number[], tanks: TankOnField[], impact: Point, direct: string | null, r?: number): string[]
export function launch(angle: number, power: number): Point
export function muzzle(terrain: number[], x: number, angle: number): Point
