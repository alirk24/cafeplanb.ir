import type { InventoryUnit } from './api'
import { formatPrice } from './utils'

/**
 * What ingredients cost (product owner, 2026-11-29). The server keeps the cost of one gram, one millilitre or one
 * piece; people think in kilos and litres, so the panel shows and asks for the cost of those.
 */

/** How many of the stored unit make the unit a price is quoted for: a kilo, a litre, one piece. */
export const PRICED_PER: Record<InventoryUnit, number> = { g: 1000, ml: 1000, pcs: 1 }
export const PRICED_UNIT: Record<InventoryUnit, string> = { g: 'کیلوگرم', ml: 'لیتر', pcs: 'عدد' }

/** "هر کیلوگرم ۹۰۰٬۰۰۰ تومان", from the cost of one gram. */
export function formatUnitCost(unitCost: number, unit: InventoryUnit) {
  return `هر ${PRICED_UNIT[unit]} ${formatPrice(Math.round(unitCost * PRICED_PER[unit]))}`
}

/**
 * The cost of one unit after `amount` comes in for `paid`, with `stock` left at `unitCost`: their weighted average,
 * as the server works it out (server/inventory.js); the new price alone when nothing is left or its cost unknown.
 */
export function averageCost(stock: number, unitCost: number | null | undefined, amount: number, paid: number) {
  const left = Math.max(0, stock)
  if (!(left > 0) || typeof unitCost !== 'number') return paid / amount
  return (left * unitCost + paid) / (left + amount)
}
