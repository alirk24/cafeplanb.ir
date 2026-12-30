import { randomUUID } from 'node:crypto'
import { itemProfits, stockProblem } from './inventory.js'

/** Return only the featured IDs. Costs and sales are private to management. */
export function featuredItems(db, menu) {
  const units = new Map()
  let delivered = 0
  for (const order of db.orders || []) {
    if (order.status !== 'done') continue
    for (const { id, qty } of order.items) units.set(id, (units.get(id) || 0) + qty)
    if (++delivered === 500) break
  }
  const available = new Set(menu.filter(m => (m.left == null || m.left > 0) &&
    !m.category.includes('به زودی') && !m.category.includes('افزودنی')).map(m => m.id))
  const candidates = itemProfits(db).filter(m => available.has(m.id))
  const priced = candidates.filter(m => !m.missing.length && m.profit > 0)
  // Without any complete positive estimates, fall back to demand for uncosted items.
  if (!priced.length) {
    return candidates.filter(m => (m.profit == null || m.missing.length) && units.has(m.id))
      .sort((a, b) => units.get(b.id) - units.get(a.id)).slice(0, 8).map(m => m.id)
  }
  const demand = m => Math.log1p(units.get(m.id) || 0)
  const topProfit = Math.max(...priced.map(m => m.profit))
  const topDemand = Math.max(Math.log(2), ...priced.map(demand))
  const score = m => 0.7 * m.profit / topProfit + 0.3 * demand(m) / topDemand
  return priced.sort((a, b) => score(b) - score(a) || b.profit - a.profit)
    .slice(0, 8).map(m => m.id)
}

const dismissalOptions = [15, 30, 60, 180, 1440, 0] // Zero keeps the dismissal for this tab's session.

function dismissalMinutes(db) {
  const minutes = db.settings?.recommendations?.dismissalMinutes
  return dismissalOptions.includes(minutes) ? minutes : 15
}

function configuration(db) {
  const saved = db.settings?.recommendations ?? {}
  const ids = new Set(db.menu.map(item => item.id))
  const rules = (saved.rules ?? []).filter(rule => ids.has(rule.source) && ids.has(rule.target))
  return { enabled: saved.enabled ?? true, limit: saved.limit ?? 3, revision: saved.revision ?? 0,
    dismissalMinutes: dismissalMinutes(db), rules }
}

// Count distinct baskets, so a large group ordering many portions counts once.
export function candidates(db, rules) {
  const ids = new Set(db.menu.map(item => item.id))
  const counts = new Map()
  const pairs = new Map()
  for (const order of db.orders) {
    if (order.status !== 'done') continue
    const basket = new Set(order.items.map(item => item.id).filter(id => ids.has(id)))
    for (const source of basket) {
      counts.set(source, (counts.get(source) ?? 0) + 1)
      if (!pairs.has(source)) pairs.set(source, new Map())
      const row = pairs.get(source)
      for (const target of basket) {
        if (target !== source) row.set(target, (row.get(target) ?? 0) + 1)
      }
    }
  }
  const suggestions = []
  for (const [source, row] of pairs) {
    const total = counts.get(source)
    for (const [target, count] of row) {
      if (count < 3 || total < 5 || rules.some(rule => rule.source === source && rule.target === target)) continue
      suggestions.push({ source, target, count, total })
    }
  }
  return suggestions.sort((a, b) => b.count - a.count || b.count / b.total - a.count / a.total)
}

function dashboard(db) {
  const config = configuration(db)
  const stats = { shown: 0, added: 0, sales: 0, profit: 0, unknown: 0, ...db.settings?.pairingStats }
  for (const order of db.orders) {
    if (order.status !== 'done' || !order.pairing || !order.subtotal) continue
    const { source, target, cost } = order.pairing
    const line = order.items.find(item => item.id === target)
    if (!line || !order.items.some(item => item.id === source)) continue
    const revenue = Math.round(line.price * order.total / order.subtotal)
    stats.sales += revenue
    if (cost == null) stats.unknown++
    else stats.profit += revenue - cost
  }
  const menu = db.menu.map(({ id, name, category, department }) => ({ id, name, category, department }))
  return { ...config, menu, stats, suggestions: candidates(db, config.rules) }
}

// Apply an approved set of ranked alternatives in one revision. Keep old messages
// and retain superseded pairings as inactive records for the owner.
function applyRankings(db, config, rankings) {
  if (!Array.isArray(rankings) || !rankings.length) return false
  const ids = new Set(db.menu.map(item => item.id))
  const sources = new Set()
  const next = []
  for (const row of rankings) {
    const { source, targets } = row ?? {}
    if (!ids.has(source) || sources.has(source) || !Array.isArray(targets) ||
        !targets.length || targets.length > 3 || new Set(targets).size !== targets.length) return false
    sources.add(source)
    for (const [index, target] of targets.entries()) {
      if (!ids.has(target) || target === source) return false
      const previous = config.rules.find(rule => rule.source === source && rule.target === target)
      next.push({ source, target, priority: index + 1, active: true, message: previous?.message ?? '' })
    }
  }
  for (const rule of config.rules) {
    if (next.some(pair => pair.source === rule.source && pair.target === rule.target)) continue
    next.push(sources.has(rule.source) ? { ...rule, active: false } : rule)
  }
  config.rules = next
  return true
}

function update(db, body) {
  const config = configuration(db)
  const { source, target, action } = body
  if (config.revision !== body.revision) return null
  if (action === 'rankings') {
    if (!applyRankings(db, config, body.rankings)) return null
  } else if (action === 'settings') {
    if (typeof body.enabled !== 'boolean' || ![1, 2, 3].includes(body.limit)) return null
    config.enabled = body.enabled
    config.limit = body.limit
    if (body.dismissalMinutes !== undefined) {
      if (!dismissalOptions.includes(body.dismissalMinutes)) return null
      config.dismissalMinutes = body.dismissalMinutes
    }
  } else {
    if (source === target || ![source, target].every(id => db.menu.some(item => item.id === id))) return null
    const existing = config.rules.find(rule => rule.source === source && rule.target === target)
    const rest = config.rules.filter(rule => rule !== existing)
    if (action === 'remove') {
      config.rules = rest
    } else if (action === 'reject' || action === 'approve') {
      if (!candidates(db, config.rules).some(pair => pair.source === source && pair.target === target)) return null
      rest.push({ source, target, priority: 3, message: '', active: action === 'approve', rejected: action === 'reject', automatic: true })
      config.rules = rest
    } else if (action === 'save') {
      if (typeof body.message !== 'string' || body.message.length > 80 || typeof body.active !== 'boolean' ||
        !Number.isInteger(body.priority) || body.priority < 1 || body.priority > 99) return null
      rest.push({ source, target, message: body.message.trim(), priority: body.priority, active: body.active,
        automatic: existing?.automatic ?? false })
      config.rules = rest
    } else return null
  }
  config.revision++
  return config
}

const targetTotal = 500_000

export function selectPairings(db, lines, payable = amount => amount) {
  const config = configuration(db)
  if (!config.enabled || !lines.length) return []
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0)
  const current = payable(subtotal)
  if (current > targetTotal) return []
  const cart = new Set(lines.map(line => line.id))
  const products = new Map(db.menu.map(product => [product.id, product]))
  const ranked = new Map()
  for (const rule of config.rules.sort((a, b) => a.priority - b.priority)) {
    if (!rule.active || rule.rejected || !cart.has(rule.source) || cart.has(rule.target)) continue
    if (ranked.has(rule.target)) continue
    const product = products.get(rule.target)
    const total = payable(subtotal + product.price)
    ranked.set(rule.target, { rule, product, total })
  }
  const options = [...ranked.values()].sort((a, b) => {
    const crosses = Number(b.total > targetTotal) - Number(a.total > targetTotal)
    if (crosses) return crosses
    if (current >= 400_000 && a.total > targetTotal) return a.total - b.total
    return a.rule.priority - b.rule.priority
  })
  const choices = []
  for (const { rule, product } of options) {
    if (stockProblem(db, [...lines, { ...product, qty: 1 }])) continue
    choices.push(rule)
    if (choices.length === config.limit) break
  }
  return choices
}

const displays = new Map()

export function recordPairing(db, order, token) {
  const display = displays.get(token)
  if (!display || display.expires < Date.now()) return
  const { source, target } = display
  if (![source, target].every(id => order.items.some(item => item.id === id))) return
  // Checkout may arrive before the browser's separate click event.
  countEvent(db, display, 'added')
  const margin = itemProfits(db).find(item => item.id === target)
  order.pairing = { source, target, cost: margin?.missing.length ? null : margin?.cost ?? null }
  displays.delete(token)
}

function countEvent(db, display, event) {
  const stats = db.settings.pairingStats ??= { shown: 0, added: 0 }
  if (!display.shown) stats.shown++
  display.shown = true
  if (event === 'added' && !display.added) {
    stats.added++
    display.added = true
  }
}

export function mountRecommendations(app, { loadDb, stored, orderLines, findUsableCampaign, discountFor }) {
  app.get('/api/admin/recommendations', (_req, res) => res.json(dashboard(loadDb())))
  app.put('/api/admin/recommendations', async (req, res) => {
    const db = loadDb()
    const config = update(db, req.body ?? {})
    if (!config) return res.status(409).json({ error: 'اطلاعات تغییر کرده یا نامعتبر است. صفحه را دوباره بارگذاری کنید.' })
    db.settings = { ...db.settings, recommendations: config }
    if (await stored(res, db)) res.json(dashboard(db))
  })

  app.post('/api/recommendations', (req, res) => {
    const db = loadDb()
    const { lines } = orderLines(db, req.body?.items)
    if (!lines) return res.json({ choices: [], dismissalMinutes: dismissalMinutes(db) })
    const now = Date.now()
    for (const [token, entry] of displays) {
      if (entry.expires > now && displays.size < 5000) break
      displays.delete(token)
    }
    const code = req.body?.discountCode
    const campaign = code && findUsableCampaign(db, code).campaign
    const payable = subtotal => campaign ? subtotal - discountFor(campaign, subtotal) : subtotal
    const choices = selectPairings(db, lines, payable).map(({ source, target, message }) => {
      const token = randomUUID()
      displays.set(token, { source, target, expires: now + 3600000 })
      return { target, message, token }
    })
    res.json({ choices, dismissalMinutes: dismissalMinutes(db) })
  })

  app.post('/api/recommendations/events', async (req, res) => {
    const { token, event } = req.body ?? {}
    const display = displays.get(token)
    if (!display || display.expires < Date.now() || !['shown', 'added'].includes(event) || display[event]) {
      return res.sendStatus(204)
    }
    const db = loadDb()
    countEvent(db, display, event)
    if (await stored(res, db)) res.sendStatus(204)
  })
}
