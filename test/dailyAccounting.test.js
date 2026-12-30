import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyAccounting, monthlyProfit } from '../server/inventory.js'

const now = new Date('2026-04-12T21:00:00Z')
test('daily history spans the earliest expense to today and fills gaps in Tehran time', () => {
  const rows = dailyAccounting({
    orders: [
      { createdAt: '2026-04-12T20:29:59Z', status: 'done', total: 500, cost: 120, costIncomplete: false },
      { createdAt: '2026-04-12T20:30:00Z', status: 'cancelled', total: 500 },
    ],
    expenses: [
      { createdAt: '2025-04-13T12:00:00Z', amount: 200 },
      { createdAt: '2026-04-12T12:00:00Z', kind: 'stock', amount: 1500 },
    ],
  }, now)
  assert.equal(rows.length, 366)
  assert.equal(rows[0].profit, -200)
  assert.equal(rows[1].profit, 0)
  assert.equal(rows.at(-2).profit, 380)
  assert.equal(rows.at(-1).date, '2026-04-13')
  assert.equal(rows.at(-1).orders, 0)
  assert.equal(rows.at(-1).cancelled, 1)
  assert.equal(dailyAccounting({}, now).length, 1)
})

test('daily and monthly figures agree with estimated costs, missing recipes and recorded expenses', () => {
  const db = {
    orders: [
      { createdAt: now, status: 'new', total: 900, items: [{ id: 'tea', qty: 2 }] },
      { createdAt: now, status: 'done', total: 50, items: [{ id: 'cake', qty: 1 }] },
    ],
    recipes: [{ id: 'tea', lines: [{ ingredientId: 'leaf', qty: 2 }] }],
    ingredients: [{ id: 'leaf', unitCost: 10 }],
    expenses: [{ createdAt: now, amount: 60 }],
  }
  const [row] = dailyAccounting(db, now)
  assert.equal(row.profit, 850)
  assert.equal(row.profit, monthlyProfit(db, 1, now)[0].profit)
  assert.ok(row.estimated && row.incomplete)
})
