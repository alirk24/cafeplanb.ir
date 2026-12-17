// What things cost and earn (product owner, 2026-11-29): an ingredient's cost as a weighted average of its
// purchases, the purchase recorded as an expense by itself, each menu item's profit, and the profit month by month
// (server/inventory.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { averageCost, followOrderStatus, itemProfits, monthlyProfit, orderCost, persianMonth, receiveStock, ingredientInput } from '../server/inventory.js'
import { can } from '../server/staff.js'

const store = () => ({
  ingredients: [
    { id: 'milk', name: 'شیر', unit: 'ml', stock: 0, lowAt: 0 },
    { id: 'coffee', name: 'قهوه', unit: 'g', stock: 0, lowAt: 0 },
    { id: 'ice', name: 'یخ', unit: 'g', stock: 500, lowAt: 0 },
  ],
  recipes: [
    { id: 'latte', lines: [{ ingredientId: 'coffee', qty: 18 }, { ingredientId: 'milk', qty: 200 }] },
    { id: 'iced', lines: [{ ingredientId: 'coffee', qty: 18 }, { ingredientId: 'ice', qty: 100 }] },
  ],
  menu: [
    { id: 'latte', name: 'لته', category: 'قهوه', price: 270000 },
    { id: 'iced', name: 'آیس', category: 'قهوه', price: 200000 },
    { id: 'water', name: 'آب', category: 'دیگر', price: 30000 },
  ],
  stockMoves: [],
  expenses: [],
  orders: [],
})

test('the cost of what is left and what came is their weighted average', () => {
  // 2 kg left at 800 a gram, 1 kg comes for 1,100,000: (2000 × 800 + 1,100,000) / 3000 = 900.
  assert.equal(averageCost(2000, 800, 1000, 1_100_000), 900)
  assert.equal(averageCost(0, 800, 1000, 1_100_000), 1100, 'nothing left: the new price alone')
  assert.equal(averageCost(-50, 800, 1000, 1_100_000), 1100, 'a count below zero is nothing left')
  assert.equal(averageCost(2000, undefined, 1000, 1_100_000), 1100, 'what is left has no known cost: the new price')
  assert.equal(averageCost(1000, 0, 1000, 500_000), 250, 'a cost of zero is a cost')
})

test('stock bought twice at two prices: the cost follows, and each purchase is an expense by itself', () => {
  const db = store()
  const coffee = db.ingredients[1]
  const first = receiveStock(db, coffee, 2000, { paid: 1_600_000, by: 'سارا' })
  assert.equal(coffee.stock, 2000)
  assert.equal(coffee.unitCost, 800)
  assert.equal(first.expense.amount, 1_600_000)
  assert.equal(first.expense.kind, 'stock')
  assert.equal(first.expense.by, 'سارا')
  assert.match(first.expense.description, /قهوه/)
  // Half of it is used; then a dearer kilo comes: 1000 × 800 and 1000 × 1200 make 1000 a gram.
  coffee.stock = 1000
  receiveStock(db, coffee, 1000, { paid: 1_200_000 })
  assert.equal(coffee.unitCost, 1000)
  assert.equal(coffee.stock, 2000)
  assert.equal(db.expenses.length, 2)
  assert.equal(db.stockMoves[0].unitCostBefore, 800)
  assert.equal(db.stockMoves[0].unitCost, 1000)
  // Stock that comes with no price changes neither the cost nor the expenses.
  const free = receiveStock(db, coffee, 500, {})
  assert.equal(free.expense, null)
  assert.equal(coffee.unitCost, 1000)
  assert.equal(db.expenses.length, 2)
})

test("each menu item's cost, profit and margin; an unknown cost is named, no recipe is no cost", () => {
  const db = store()
  receiveStock(db, db.ingredients[0], 10000, { paid: 500_000 }) // milk: 50 a millilitre
  receiveStock(db, db.ingredients[1], 1000, { paid: 1_000_000 }) // coffee: 1000 a gram
  const [latte, iced, water] = itemProfits(db)
  assert.equal(latte.cost, 18 * 1000 + 200 * 50)
  assert.equal(latte.profit, 270000 - 28000)
  assert.equal(latte.margin, 89.6)
  assert.deepEqual(latte.missing, [])
  assert.equal(iced.cost, 18000, 'ice has no cost yet: counted as nothing')
  assert.deepEqual(iced.missing, ['یخ'])
  assert.equal(water.cost, null)
  assert.equal(water.profit, null)
})

test('a served order keeps what its ingredients cost that day; taken back, it lets go of it', () => {
  const db = store()
  receiveStock(db, db.ingredients[0], 10000, { paid: 500_000 })
  receiveStock(db, db.ingredients[1], 1000, { paid: 1_000_000 })
  const order = { id: 'o1', status: 'done', items: [{ id: 'latte', qty: 2 }], total: 540000, createdAt: new Date().toISOString() }
  assert.equal(orderCost(db, order), 56000, 'before it is served: its recipes at the costs of now')
  followOrderStatus(db, order, 'ready')
  assert.equal(order.cost, 56000)
  assert.equal(order.costIncomplete, false)
  // Coffee gets dearer afterwards: the order served before keeps its cost.
  receiveStock(db, db.ingredients[1], 1000, { paid: 3_000_000 })
  assert.ok(db.ingredients[1].unitCost > 1000)
  assert.equal(orderCost(db, order), 56000)
  order.status = 'cancelled'
  followOrderStatus(db, order, 'done')
  assert.equal(order.cost, undefined)
  assert.equal(order.costIncomplete, undefined)
  assert.equal(db.ingredients[1].stock, 2000, 'and its ingredients are back')
})

test('profit by month: sales less the cost of what was sold less the other expenses; purchases are not taken off twice', () => {
  const db = store()
  const now = new Date('2026-11-29T10:00:00Z') // 8 Azar 1405
  const lastMonth = '2026-11-10T10:00:00Z' // 19 Aban 1405
  assert.deepEqual(persianMonth(now), { year: 1405, month: 9 })
  assert.deepEqual(persianMonth(lastMonth), { year: 1405, month: 8 })
  // The turn of the year: 1 Farvardin 1405 is 21 March 2026; the evening before, in Tehran, is still Esfand 1404.
  assert.deepEqual(persianMonth('2026-03-20T12:00:00Z'), { year: 1404, month: 12 })
  db.ingredients[1].unitCost = 1000
  db.ingredients[0].unitCost = 50
  db.orders = [
    { id: 'a', status: 'done', total: 540000, cost: 56000, items: [], createdAt: now.toISOString() },
    { id: 'b', status: 'new', total: 270000, items: [{ id: 'latte', qty: 1 }], createdAt: now.toISOString() },
    { id: 'c', status: 'cancelled', total: 999999, items: [], createdAt: now.toISOString() },
    { id: 'd', status: 'done', total: 200000, cost: 20000, items: [], createdAt: lastMonth },
  ]
  db.expenses = [
    { id: 'e1', description: 'اجاره', amount: 300000, createdAt: now.toISOString() },
    { id: 'e2', description: 'خرید قهوه', amount: 1_000_000, kind: 'stock', createdAt: now.toISOString() },
    { id: 'e3', description: 'قبض برق', amount: 50000, createdAt: lastMonth },
  ]
  const months = monthlyProfit(db, 3, now)
  assert.deepEqual(months.map((m) => m.key), ['1405-07', '1405-08', '1405-09'])
  const [mehr, aban, azar] = months
  assert.equal(mehr.profit, 0)
  assert.deepEqual([aban.sales, aban.cost, aban.expenses, aban.profit], [200000, 20000, 50000, 130000])
  assert.equal(azar.orders, 2, 'the cancelled order is left out')
  assert.equal(azar.sales, 810000)
  assert.equal(azar.cost, 56000 + 28000, 'the open order at the costs of now')
  assert.equal(azar.expenses, 300000)
  assert.equal(azar.purchases, 1_000_000)
  assert.equal(azar.profit, 810000 - 84000 - 300000)
  assert.equal(azar.label, 'آذر ۰۵')
  // Twelve months back cross the year.
  assert.equal(monthlyProfit(db, 12, now)[0].key, '1404-10')
})

test("an ingredient's cost can be set and cleared by hand; a purchase is recorded by whoever records expenses", () => {
  assert.equal(ingredientInput({ unitCost: 850.5 }, { partial: true }).value.unitCost, 850.5)
  assert.equal(ingredientInput({ unitCost: '' }, { partial: true }).value.unitCost, null)
  assert.ok(ingredientInput({ unitCost: -1 }, { partial: true }).error)
  assert.equal('unitCost' in ingredientInput({ name: 'شیر' }, { partial: true }).value, false)
  assert.equal(can({ role: 'accountant' }, 'expenses'), true)
  assert.equal(can({ role: 'barista' }, 'expenses'), false)
})

test('monthly details separate delivery and recorded payments without changing estimated profit', () => {
  const db = store()
  const now = new Date('2026-11-29T10:00:00Z')
  const order = (id, fields) => ({ id, status: 'new', total: 100_000, createdAt: now.toISOString(), ...fields })
  db.ingredients[1].unitCost = 1000
  const served = order('served', { status: 'done', paymentType: 'cash', items: [{ id: 'iced', qty: 1 }] })
  followOrderStatus(db, served, 'ready')
  assert.equal(served.cost, 18_000)
  assert.equal(served.costIncomplete, true, 'the ice had no price at delivery')
  db.ingredients[2].unitCost = 25
  db.orders = [
    served,
    order('open', { paymentType: 'unpaid', items: [{ id: 'water', qty: 1 }] }),
    order('unknown', { status: 'done', cost: 28_000 }),
    order('transfer', { status: 'done', paymentType: 'card', cost: 5000, costIncomplete: false }),
    order('cancelled', { status: 'cancelled', paymentType: 'pos', total: 20_000 }),
  ]
  db.expenses = [
    { amount: 50_000, createdAt: now.toISOString() },
    { amount: 300_000, kind: 'stock', createdAt: now.toISOString() },
  ]

  const [month] = monthlyProfit(db, 1, now)
  assert.equal(month.orders, 4)
  assert.equal(month.sales, 400_000)
  assert.equal(month.deliveredOrders, 3)
  assert.equal(month.deliveredSales, 300_000)
  assert.deepEqual(month.payments, {
    pos: { orders: 0, total: 0 },
    cash: { orders: 1, total: 100_000 },
    card: { orders: 1, total: 100_000 },
    unpaid: { orders: 1, total: 100_000 },
    unrecorded: { orders: 1, total: 100_000 },
  })
  assert.deepEqual(month.costQuality, { estimated: 1, incomplete: 2, unverified: 1 })
  assert.equal(month.cost, 51_000)
  assert.equal(month.profit, 299_000)
})
