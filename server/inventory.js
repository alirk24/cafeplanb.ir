import { randomUUID } from 'crypto'
import { departmentOf, departmentOrder, orderDepartments } from './departments.js'
import { iranDayKey, PAYMENT_TYPES, recordedPaymentType } from './orderViews.js'

/**
 * The café's store (product owner, 2026-11-22): what is in stock, what each menu item is made of, and every change.
 *
 * - An ingredient has a stock in its own unit (grams, millilitres or pieces) and a level under which it counts as
 *   running low.
 * - A menu item's recipe lists the ingredients one serving takes.
 * - When an order is served (its status becomes "done", تحویل‌شده) each line takes its recipe times its quantity
 *   off the stock, once. If the order is taken back out of "done" (cancelled, or set back by mistake), what it
 *   took is put back. A stock can go below zero: the café served it, so the count is what is wrong, and the panel
 *   shows it.
 * - Every change is a stock move: served, returned, received or counted. The newest MAX_MOVES are kept.
 * - What it costs (product owner, 2026-11-29): an ingredient has a cost for one of its unit (`unitCost`, toman a
 *   gram, a millilitre or a piece). Stock that comes in with what was paid for it moves that cost to the weighted
 *   average of what was left on the shelf (at the old cost) and what came (at the new price), and is recorded as
 *   one of the café's expenses by itself. A menu item's cost is its recipe at those costs, and its profit its price
 *   less that. A served order keeps what its ingredients cost that day (`order.cost`), so a later price does not
 *   rewrite an earlier month.
 *
 * The first time the server starts without any ingredients, it fills the store with SAMPLE data (made up, to be
 * replaced by the café's real counts) and a recipe for each item of the printed menu.
 */

export const UNITS = { g: 'گرم', ml: 'میلی‌لیتر', pcs: 'عدد' }
/**
 * The most of one menu item a single order may hold. It was 5 (product owner, 2026-11-22); the limit was taken
 * away (2026-11-25), and 99 is only the counter's end and the most the menu says is left, so the store's real
 * counts stay with the staff.
 */
export const MAX_PER_ITEM = 99
/**
 * Reservation (product owner, 2026-11-22): an order that is placed but not yet served holds its ingredients, so
 * two people cannot both order the last serving. Only orders this recent hold stock; an order left open by
 * mistake for longer does not keep a serving away from everyone else.
 */
const OPEN_STATUSES = new Set(['new', 'preparing', 'ready'])
const RESERVE_HOURS = 12
const MAX_MOVES = 3000

/** [id, name, unit, stock, lowAt]: made-up stock for a first look; the staff count and correct it. */
const SAMPLE_INGREDIENTS = [
  ['ing-arabica', 'قهوه عربیکا', 'g', 4200, 1000],
  ['ing-robusta', 'قهوه روبوستا', 'g', 5000, 1000],
  ['ing-milk', 'شیر', 'ml', 24000, 6000],
  ['ing-ice', 'یخ', 'g', 15000, 3000],
  ['ing-coldbrew', 'کلد برو (دم‌کرده)', 'ml', 400, 1000],
  ['ing-v60-filter', 'فیلتر V60', 'pcs', 80, 20],
  ['ing-nutella', 'نوتلا', 'g', 2500, 600],
  ['ing-choc-syrup', 'سس شکلات', 'ml', 2000, 500],
  ['ing-caramel', 'سس کارامل', 'ml', 1800, 500],
  ['ing-pumpkin', 'سیروپ پامپکین اسپایس', 'ml', 250, 300],
  ['ing-cocoa', 'پودر کاکائو', 'g', 1500, 400],
  ['ing-sugar', 'شکر', 'g', 8000, 2000],
  ['ing-cream', 'خامه', 'ml', 3000, 800],
  ['ing-vanilla-ice', 'بستنی وانیلی', 'g', 5000, 1500],
  ['ing-banana', 'موز', 'pcs', 24, 8],
  ['ing-strawberry', 'توت‌فرنگی', 'g', 0, 500],
  ['ing-lotus', 'بیسکویت لوتوس', 'pcs', 60, 20],
  ['ing-lotus-spread', 'کرم لوتوس', 'g', 1200, 300],
  ['ing-peanut', 'کره بادام‌زمینی', 'g', 1500, 400],
  ['ing-black-tea', 'چای سیاه', 'g', 1500, 400],
  ['ing-saffron', 'زعفران', 'g', 15, 5],
  ['ing-masala', 'ادویه ماسالا', 'g', 400, 100],
  ['ing-cardamom', 'هل', 'g', 300, 80],
  ['ing-green-tea', 'چای سبز', 'g', 600, 150],
  ['ing-herbal-calm', 'دمنوش آرامش (بسته)', 'pcs', 40, 10],
  ['ing-herbal-energy', 'دمنوش انرژی (بسته)', 'pcs', 40, 10],
  ['ing-herbal-slim', 'دمنوش لاغری (بسته)', 'pcs', 30, 10],
  ['ing-herbal-cold', 'دمنوش سرماخوردگی (بسته)', 'pcs', 25, 10],
  ['ing-tiramisu', 'کیک تیرامیسو (برش)', 'pcs', 12, 4],
  ['ing-cheesecake-sb', 'چیزکیک سن سباستین (برش)', 'pcs', 10, 4],
  ['ing-cheesecake-dc', 'چیزکیک دبل چاکلت (برش)', 'pcs', 8, 4],
  ['ing-cheesecake-nutella', 'چیزکیک نوتلا (برش)', 'pcs', 3, 4],
  ['ing-cookie', 'کوکی شکلات گردو', 'pcs', 30, 10],
]

/** One serving of each item of the printed menu (defaultMenu in index.js), by menu id. */
const SAMPLE_RECIPES = {
  m01: { 'ing-robusta': 9 },
  m02: { 'ing-arabica': 9 },
  m03: { 'ing-robusta': 18 },
  m04: { 'ing-arabica': 18 },
  m05: { 'ing-robusta': 18 },
  m06: { 'ing-arabica': 18 },
  m07: { 'ing-arabica': 18, 'ing-milk': 200 },
  m08: { 'ing-arabica': 18, 'ing-milk': 200, 'ing-nutella': 20 },
  m09: { 'ing-arabica': 18, 'ing-milk': 200, 'ing-pumpkin': 20 },
  m10: { 'ing-arabica': 18, 'ing-milk': 180, 'ing-choc-syrup': 25 },
  m11: { 'ing-arabica': 18, 'ing-milk': 150 },
  m12: { 'ing-arabica': 18, 'ing-milk': 60 },
  m13: { 'ing-arabica': 18, 'ing-milk': 200, 'ing-caramel': 20 },
  m14: { 'ing-arabica': 18, 'ing-v60-filter': 1 },
  m15: { 'ing-arabica': 18, 'ing-milk': 180, 'ing-ice': 150 },
  m16: { 'ing-arabica': 18, 'ing-milk': 160, 'ing-choc-syrup': 25, 'ing-ice': 150 },
  m17: { 'ing-arabica': 18, 'ing-milk': 180, 'ing-caramel': 20, 'ing-ice': 150 },
  m18: { 'ing-coldbrew': 200, 'ing-ice': 120 },
  m19: { 'ing-banana': 1, 'ing-vanilla-ice': 150, 'ing-milk': 120, 'ing-choc-syrup': 20 },
  m20: { 'ing-lotus': 3, 'ing-lotus-spread': 30, 'ing-vanilla-ice': 150, 'ing-milk': 120 },
  m21: { 'ing-nutella': 40, 'ing-vanilla-ice': 150, 'ing-milk': 120 },
  m22: { 'ing-strawberry': 120, 'ing-nutella': 30, 'ing-vanilla-ice': 150, 'ing-milk': 100 },
  m23: { 'ing-peanut': 40, 'ing-vanilla-ice': 150, 'ing-milk': 120 },
  m24: { 'ing-cocoa': 25, 'ing-milk': 220, 'ing-sugar': 10 },
  m25: { 'ing-arabica': 18, 'ing-vanilla-ice': 100 },
  m26: { 'ing-arabica': 18, 'ing-vanilla-ice': 120, 'ing-caramel': 15, 'ing-cream': 30 },
  m27: { 'ing-black-tea': 5 },
  m28: { 'ing-black-tea': 5, 'ing-saffron': 0.1 },
  m29: { 'ing-black-tea': 6, 'ing-milk': 150, 'ing-masala': 3, 'ing-sugar': 10 },
  m30: { 'ing-black-tea': 6, 'ing-milk': 150, 'ing-cardamom': 2, 'ing-sugar': 12 },
  m31: { 'ing-green-tea': 4 },
  m32: { 'ing-herbal-calm': 1 },
  m33: { 'ing-herbal-energy': 1 },
  m34: { 'ing-herbal-slim': 1 },
  m35: { 'ing-herbal-cold': 1 },
  m36: { 'ing-tiramisu': 1 },
  m37: { 'ing-cheesecake-sb': 1 },
  m38: { 'ing-cheesecake-dc': 1 },
  m39: { 'ing-cheesecake-nutella': 1 },
  m40: { 'ing-cookie': 1 },
}

/** Rounds away floating-point noise (0.1 g of saffron, many times). */
const tidy = (n) => Math.round(n * 1000) / 1000

/** Fills an empty store with the sample data, once. Returns whether it changed anything. */
export function seedInventory(db) {
  for (const key of ['ingredients', 'recipes', 'stockMoves']) if (!Array.isArray(db[key])) db[key] = []
  if (db.ingredients.length || db.settings?.inventorySeeded) return false
  const now = new Date().toISOString()
  db.ingredients = SAMPLE_INGREDIENTS.map(([id, name, unit, stock, lowAt]) => ({
    id,
    name,
    unit,
    stock,
    lowAt,
    sample: true,
    createdAt: now,
    updatedAt: now,
  }))
  const menuIds = new Set((db.menu || []).map((m) => m.id))
  db.recipes = Object.entries(SAMPLE_RECIPES)
    .filter(([menuId]) => menuIds.has(menuId))
    .map(([menuId, lines]) => ({
      id: menuId,
      lines: Object.entries(lines).map(([ingredientId, qty]) => ({ ingredientId, qty })),
      updatedAt: now,
    }))
  db.settings = { ...(db.settings || {}), inventorySeeded: now }
  return true
}

export function recipeOf(db, menuId) {
  return (db.recipes || []).find((r) => r.id === menuId) || null
}

/** What open orders hold, per ingredient: { ingredientId: amount }. `exceptOrderId` leaves one order out. */
export function reservedStock(db, exceptOrderId = null) {
  const since = Date.now() - RESERVE_HOURS * 3600_000
  const held = {}
  for (const order of db.orders || []) {
    if (!OPEN_STATUSES.has(order.status) || order.stockTaken || order.id === exceptOrderId) continue
    if (new Date(order.createdAt).getTime() < since) continue
    const remaining = order.tickets
      ? order.items.filter((line) => !order.tickets[departmentOf(line)]?.stockTaken)
      : order.items
    for (const [id, amount] of Object.entries(orderNeeds(db, { items: remaining }))) held[id] = tidy((held[id] || 0) + amount)
  }
  return held
}

/**
 * Each ingredient's stock less what open orders hold: { ingredientId: amount }. With `countedOnly`, ingredients
 * still holding the made-up sample stock are left out: they limit nothing until the staff count them (product
 * owner, 2026-11-22), so the sample numbers never turn a real customer away.
 */
export function availableStock(db, exceptOrderId = null, { countedOnly = false } = {}) {
  const held = reservedStock(db, exceptOrderId)
  return Object.fromEntries(
    (db.ingredients || [])
      .filter((i) => !countedOnly || !i.sample)
      .map((i) => [i.id, tidy(i.stock - (held[i.id] || 0))]),
  )
}

/**
 * How many more servings of `menuId` can be ordered: what is in stock and not held by open orders. Null when the
 * item has no recipe (it then takes nothing from the store and is never out).
 */
export function servingsLeft(db, menuId, available = availableStock(db)) {
  const recipe = recipeOf(db, menuId)
  if (!recipe || recipe.lines.length === 0) return null
  let least = Infinity
  for (const line of recipe.lines) {
    if (!(line.ingredientId in available) || !(line.qty > 0)) continue
    least = Math.min(least, Math.floor(Math.max(0, available[line.ingredientId]) / line.qty + 1e-9))
  }
  return least === Infinity ? null : least
}

/** Every menu item's servings left, for the customer menu: { menuId: number | null }. */
export function menuAvailability(db) {
  const available = availableStock(db, null, { countedOnly: true })
  return Object.fromEntries((db.menu || []).map((m) => [m.id, servingsLeft(db, m.id, available)]))
}

/**
 * Whether the store can make an order's lines (with what other open orders hold set aside); the reason when not,
 * naming the item. Ingredients shared by several items (milk in a latte and a cappuccino) are summed first.
 */
export function stockProblem(db, lines, exceptOrderId = null) {
  const available = availableStock(db, exceptOrderId, { countedOnly: true })
  const need = orderNeeds(db, { items: lines })
  for (const [ingredientId, amount] of Object.entries(need)) {
    if (!(ingredientId in available) || amount <= available[ingredientId] + 1e-9) continue
    // The item to name: one of the order's items that uses this ingredient.
    const line = lines.find((l) => recipeOf(db, l.id)?.lines.some((p) => p.ingredientId === ingredientId))
    const left = line ? servingsLeft(db, line.id, available) : 0
    if (!line) return 'یکی از آیتم‌ها ناموجود است'
    return left > 0
      ? `از «${line.name}» الان فقط ${left.toLocaleString('fa-IR')} عدد می‌شود سفارش داد`
      : `«${line.name}» الان ناموجود است`
  }
  return null
}

/** Changes one ingredient's stock and records why. */
export function moveStock(db, ingredient, change, reason, extra = {}) {
  if (!change) return null
  ingredient.stock = tidy(ingredient.stock + change)
  ingredient.updatedAt = new Date().toISOString()
  const move = {
    id: randomUUID(),
    at: ingredient.updatedAt,
    ingredientId: ingredient.id,
    department: departmentOf(ingredient),
    name: ingredient.name,
    unit: ingredient.unit,
    change: tidy(change),
    after: ingredient.stock,
    reason,
    ...extra,
  }
  db.stockMoves = [move, ...(db.stockMoves || [])].slice(0, MAX_MOVES)
  return move
}

/** What an order takes from the store, summed per ingredient: { ingredientId: amount }. */
function orderNeeds(db, order) {
  const need = {}
  const ingredients = new Map((db.ingredients || []).map((ingredient) => [ingredient.id, ingredient]))
  for (const line of order.items || []) {
    const recipe = recipeOf(db, line.id)
    if (!recipe) continue
    for (const part of recipe.lines) {
      const ingredient = ingredients.get(part.ingredientId)
      if (ingredient && departmentOf(ingredient) !== departmentOf(line)) continue
      need[part.ingredientId] = tidy((need[part.ingredientId] || 0) + part.qty * line.qty)
    }
  }
  return need
}

/**
 * Follows an order's status for the store: entering "done" takes its ingredients (once; what was taken is kept on
 * the order), leaving "done" puts exactly that back. Returns whether the store changed.
 */
export function followOrderStatus(db, order, previousStatus) {
  const label = `سفارش ${order.seat ? `صندلی ${Number(order.seat).toLocaleString('fa-IR')}` : 'بیرون‌بر'}`
  if (order.status === 'done' && !order.stockTaken) {
    const need = orderNeeds(db, order)
    const taken = {}
    for (const [ingredientId, amount] of Object.entries(need)) {
      const ingredient = (db.ingredients || []).find((i) => i.id === ingredientId)
      if (!ingredient || !amount) continue
      moveStock(db, ingredient, -amount, 'served', { orderId: order.id, note: label })
      taken[ingredientId] = amount
    }
    order.stockTaken = taken
    // What those ingredients cost today, kept with the order (the costs move with each purchase).
    const { cost, incomplete } = estimateOrderCost(db, order, need)
    order.cost = cost
    order.costIncomplete = incomplete
    return Object.keys(taken).length > 0
  }
  if (previousStatus === 'done' && order.status !== 'done' && order.stockTaken) {
    for (const [ingredientId, amount] of Object.entries(order.stockTaken)) {
      const ingredient = (db.ingredients || []).find((i) => i.id === ingredientId)
      if (ingredient) moveStock(db, ingredient, amount, 'returned', { orderId: order.id, note: label })
    }
    delete order.stockTaken
    delete order.cost
    delete order.costIncomplete
    return true
  }
  return false
}

/** An ingredient's name, unit and low level from a form; an error message when something is wrong. */
export function ingredientInput(body, { partial = false } = {}) {
  const out = {}
  if (!partial || body?.name !== undefined) {
    const name = String(body?.name || '').trim().slice(0, 60)
    if (name.length < 2) return { error: 'نام ماده را بنویسید' }
    out.name = name
  }
  if (!partial || body?.unit !== undefined) {
    if (!UNITS[body?.unit]) return { error: 'واحد را انتخاب کنید' }
    out.unit = body.unit
  }
  if (!partial || body?.lowAt !== undefined) {
    const lowAt = Number(body?.lowAt ?? 0)
    if (!Number.isFinite(lowAt) || lowAt < 0) return { error: 'حد هشدار معتبر نیست' }
    out.lowAt = tidy(lowAt)
  }
  // The cost of one unit, set by hand (for stock bought before costs were kept); empty or null clears it.
  if (body?.unitCost !== undefined) {
    if (body.unitCost === null || body.unitCost === '') out.unitCost = null
    else {
      const unitCost = Number(body.unitCost)
      if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > MOST_COST) return { error: 'قیمت واحد معتبر نیست' }
      out.unitCost = tidyCost(unitCost)
    }
  }
  return { value: out }
}

// —— What things cost, and what they earn (product owner, 2026-11-29) ——

/** The most one purchase, or one unit, may cost (toman): past this it is a slip of the finger. */
export const MOST_COST = 10_000_000_000
/** A cost of one gram or one millilitre is a small number: kept to four decimals of a toman. */
const tidyCost = (n) => Math.round(n * 10000) / 10000

/** Whether an ingredient's cost is known (zero is a cost: something given free). */
const hasCost = (ingredient) => typeof ingredient?.unitCost === 'number' && Number.isFinite(ingredient.unitCost)

/**
 * The cost of one unit after `amount` came in for `paid` toman, with `stock` still on the shelf at `unitCost`: the
 * weighted average of the two. With nothing left (or a count gone below zero), or no cost known for what is left,
 * it is the new price alone.
 */
export function averageCost(stock, unitCost, amount, paid) {
  const price = paid / amount
  const left = Math.max(0, Number(stock) || 0)
  if (!(left > 0) || typeof unitCost !== 'number' || !Number.isFinite(unitCost)) return tidyCost(price)
  return tidyCost((left * unitCost + paid) / (left + amount))
}

/** "4.2 کیلوگرم", "250 میلی‌لیتر", "12 عدد", as the panel writes amounts. */
function amountText(amount, unit) {
  const fa = (n) => n.toLocaleString('fa-IR', { maximumFractionDigits: 2 })
  if (unit === 'g' && amount >= 1000) return `${fa(amount / 1000)} کیلوگرم`
  if (unit === 'ml' && amount >= 1000) return `${fa(amount / 1000)} لیتر`
  return `${fa(amount)} ${UNITS[unit] || ''}`.trim()
}

/**
 * Stock coming in. With `paid` (toman, for the whole amount) the ingredient's cost moves to the weighted average
 * and the purchase is recorded as an expense by itself (`kind: 'stock'`); without it only the stock changes, and
 * what came is taken to have cost what the rest does. Returns the stock move and the expense (null without `paid`).
 */
export function receiveStock(db, ingredient, amount, { paid = null, note = '', by = '' } = {}) {
  const priced = typeof paid === 'number' && paid > 0
  const before = hasCost(ingredient) ? ingredient.unitCost : null
  if (priced) ingredient.unitCost = averageCost(ingredient.stock, ingredient.unitCost, amount, paid)
  const move = moveStock(db, ingredient, amount, 'received', {
    note,
    ...(priced ? { paid, unitCost: ingredient.unitCost, unitCostBefore: before } : {}),
  })
  if (!priced) return { move, expense: null }
  const expense = {
    id: randomUUID(),
    description: `خرید مواد اولیه: ${ingredient.name}، ${amountText(amount, ingredient.unit)}${note ? ` (${note})` : ''}`,
    amount: paid,
    photo: null,
    by,
    createdAt: move.at,
    kind: 'stock',
    department: departmentOf(ingredient),
    ingredientId: ingredient.id,
    qty: tidy(amount),
    unit: ingredient.unit,
  }
  db.expenses = [expense, ...(db.expenses || [])]
  return { move, expense }
}

/**
 * What amounts of ingredients (`{ ingredientId: amount }`) cost at today's costs, in whole toman, and the names of
 * those among them whose cost is not known (they count as nothing, so the sum is then too low).
 */
export function costOf(db, amounts) {
  let cost = 0
  const missing = []
  for (const [ingredientId, amount] of Object.entries(amounts || {})) {
    const ingredient = (db.ingredients || []).find((i) => i.id === ingredientId)
    if (hasCost(ingredient)) cost += ingredient.unitCost * amount
    else missing.push(ingredient?.name || ingredientId)
  }
  return { cost: Math.round(cost), missing }
}

/**
 * Every menu item with what one serving costs to make and what it earns: its price, its recipe's cost, the profit
 * (price less cost) and the margin (the profit as a share of the price, in percent). `cost` and `profit` are null
 * for an item with no recipe; `missing` names the recipe's ingredients whose cost is not known yet.
 */
export function itemProfits(db) {
  return (db.menu || []).map((m) => {
    const lines = recipeOf(db, m.id)?.lines || []
    const base = { id: m.id, name: m.name, category: m.category, price: m.price || 0 }
    if (!lines.length) return { ...base, cost: null, profit: null, margin: null, missing: [] }
    const { cost, missing } = costOf(db, Object.fromEntries(lines.map((l) => [l.ingredientId, l.qty])))
    const profit = base.price - cost
    return { ...base, cost, profit, margin: base.price > 0 ? Math.round((profit / base.price) * 1000) / 10 : null, missing }
  })
}

function estimateOrderCost(db, order, amounts) {
  const { cost, missing } = costOf(db, amounts)
  const items = order.items || []
  const incomplete = missing.length > 0 || !items.length || items.some((line) => !recipeOf(db, line.id)?.lines.length)
  return { cost, incomplete }
}

function orderCostDetails(db, order) {
  if (Number.isFinite(order.cost)) {
    return { cost: order.cost, estimated: false, incomplete: order.costIncomplete }
  }
  if (order.tickets) {
    const costs = orderDepartments(order).map((department) => orderCostDetails(db, departmentOrder(order, department)))
    return {
      cost: costs.reduce((total, entry) => total + entry.cost, 0),
      estimated: costs.some((entry) => entry.estimated),
      incomplete: costs.some((entry) => entry.incomplete),
    }
  }
  return { ...estimateOrderCost(db, order, order.stockTaken || orderNeeds(db, order)), estimated: true }
}

/** What an order's ingredients cost: what was kept when it was served, else its recipes at today's costs. */
export function orderCost(db, order) {
  return orderCostDetails(db, order).cost
}

/** Same recognition and costing as monthlyProfit, one row per Tehran calendar day. */
const tehranHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', hourCycle: 'h23' })

export function dailyAccounting(db, now = new Date(), hourly = false) {
  const today = iranDayKey(now)
  const days = new Map()
  let first = today
  function day(date, hour) {
    const key = hour ?? date
    if (!days.has(key)) days.set(key, {
      ...(hour !== undefined ? { hour } : {}),
      date, orders: 0, cancelled: 0, revenue: 0, cost: 0, expenses: 0,
      profit: 0, estimated: false, incomplete: false,
    })
    if (date < first) first = date
    return days.get(key)
  }
  for (const order of db.orders || []) {
    const date = iranDayKey(order.createdAt)
    if (!date || date > today) continue
    if (hourly && date !== today) continue
    const row = day(date, hourly ? Number(tehranHour.format(new Date(order.createdAt))) : undefined)
    if (order.status === 'cancelled') {
      row.cancelled++
      continue
    }
    const { cost, estimated, incomplete } = orderCostDetails(db, order)
    row.orders++
    row.revenue += order.total || 0
    row.cost += cost
    row.estimated ||= estimated || incomplete === undefined
    row.incomplete ||= incomplete === true
  }
  for (const expense of db.expenses || []) {
    const date = iranDayKey(expense.createdAt)
    if (!date || date > today) continue
    if (hourly && date !== today) continue
    const row = day(date, hourly ? Number(tehranHour.format(new Date(expense.createdAt))) : undefined)
    if (expense.kind !== 'stock') row.expenses += expense.amount || 0
  }
  if (hourly) return Array.from({ length: 24 }, (_, hour) => {
    const row = day(today, hour)
    row.profit = row.revenue - row.cost - row.expenses
    return row
  })
  // Increment the ISO calendar keys in UTC so host time zone changes cannot skip a day.
  const series = []
  for (let time = Date.parse(first); time <= Date.parse(today); time += 86400000) {
    const row = day(new Date(time).toISOString().slice(0, 10))
    row.profit = row.revenue - row.cost - row.expenses
    series.push(row)
  }
  return series
}

const PERSIAN_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']
const persianParts = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric' })

/** The month of Iran's calendar a moment falls in: `{ year, month }` (month 1 to 12). */
export function persianMonth(when) {
  const parts = persianParts.formatToParts(new Date(when))
  const num = (type) => Number(parts.find((p) => p.type === type)?.value)
  return { year: num('year'), month: num('month') }
}

const monthKey = ({ year, month }) => `${year}-${String(month).padStart(2, '0')}`

/**
 * The café's profit, month by month (Iran's calendar), for the last `count` months up to `now`, oldest first:
 *   profit = sales − what the ingredients of what was sold cost − the other expenses.
 * Sales are every order not cancelled (as in the accounting page). Buying ingredients is not taken off again as an
 * expense: an ingredient costs when it is sold, not when it is bought (`purchases` is shown beside, for the month's
 * cash). Staff pay is counted only where it was recorded as an expense.
 */
export function monthlyProfit(db, count = 12, now = new Date()) {
  const months = []
  let at = persianMonth(now)
  for (let i = 0; i < count; i += 1) {
    months.unshift({
      key: monthKey(at),
      label: `${PERSIAN_MONTHS[at.month - 1]} ${(at.year % 100).toLocaleString('fa-IR', { minimumIntegerDigits: 2 })}`,
      orders: 0,
      sales: 0,
      deliveredOrders: 0,
      deliveredSales: 0,
      payments: Object.fromEntries([...PAYMENT_TYPES, 'unrecorded'].map((type) => [type, { orders: 0, total: 0 }])),
      costQuality: { estimated: 0, incomplete: 0, unverified: 0 },
      cost: 0,
      expenses: 0,
      purchases: 0,
      profit: 0,
    })
    at = at.month === 1 ? { year: at.year - 1, month: 12 } : { year: at.year, month: at.month - 1 }
  }
  const byKey = new Map(months.map((m) => [m.key, m]))
  for (const order of db.orders || []) {
    const month = order.status === 'cancelled' ? null : byKey.get(monthKey(persianMonth(order.createdAt)))
    if (!month) continue
    const total = order.total || 0
    month.orders += 1
    month.sales += total
    if (order.status === 'done') {
      month.deliveredOrders += 1
      month.deliveredSales += total
    }
    const payment = month.payments[recordedPaymentType(order)]
    payment.orders += 1
    payment.total += total

    const { cost, estimated, incomplete } = orderCostDetails(db, order)
    month.cost += cost
    if (estimated) month.costQuality.estimated += 1
    if (incomplete === true) month.costQuality.incomplete += 1
    if (incomplete === undefined) month.costQuality.unverified += 1
  }
  for (const expense of db.expenses || []) {
    const month = byKey.get(monthKey(persianMonth(expense.createdAt)))
    if (!month) continue
    if (expense.kind === 'stock') month.purchases += expense.amount || 0
    else month.expenses += expense.amount || 0
  }
  for (const month of months) month.profit = month.sales - month.cost - month.expenses
  return months
}
