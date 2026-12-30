import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { selectPairings } from '../server/recommendations.js'

test('pairings use payable totals, prefer affordable qualifying items and stop above 500,000', () => {
  const menu = [{ id: 'tea', price: 100000 }, { id: 'cake', price: 300000 }, { id: 'cookie', price: 78000 }]
  const rules = ['cake', 'cookie'].map((target, priority) => ({ source: 'tea', target, priority: priority + 1, active: true }))
  const db = { menu, settings: { recommendations: { rules, limit: 1 } } }
  const pick = (lineTotal, payable) => selectPairings(db, [{ id: 'tea', qty: 1, lineTotal }], payable)[0]?.target
  assert.equal(pick(100000), 'cake')
  assert.equal(pick(422000), 'cake')
  assert.equal(pick(422001), 'cookie')
  assert.equal(pick(500000), 'cookie')
  assert.equal(pick(500001), undefined)
  assert.equal(pick(600000, amount => amount - 150000), 'cookie')
  assert.equal(pick(600000, amount => Math.round(amount * 0.7)), 'cake')
  rules.reverse()
  rules[0].priority = 1
  rules[1].priority = 2
  assert.equal(pick(340000), 'cake')
})

async function startApp(t, port, password) {
  const data = await mkdtemp(join(tmpdir(), 'planb-departments-'))
  const app = spawn(process.execPath, ['server/index.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), PLANB_HOST: '127.0.0.1', PLANB_DATA_DIR: data, DATABASE_URL: '', ADMIN_PASSWORD: password,
      SMS_AUTH_API_KEY: '', SMS_API_KEY: '', SMTP_USER: '', SMTP_PASS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const closed = once(app, 'close')
  t.after(async () => {
    app.kill()
    await closed
    await rm(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
  })
  let log = ''
  app.stdout.on('data', (chunk) => { log += chunk })
  app.stderr.on('data', (chunk) => { log += chunk })
  const startupDeadline = Date.now() + 30_000
  while (app.exitCode === null && Date.now() < startupDeadline) {
    if (log.includes('Plan B API')) return { ready: true, log }
    await delay(100)
  }
  return { ready: false, log }
}

test('a shared order has scoped queues, stock and financial reports', { timeout: 60_000 }, async (t) => {
  const portProbe = createServer().listen(0, '127.0.0.1')
  await once(portProbe, 'listening')
  const { port } = portProbe.address()
  await new Promise((resolve) => portProbe.close(resolve))

  const url = `http://127.0.0.1:${port}`
  const password = 'test-only-password'
  let app = await startApp(t, port, password)
  // Windows can reserve the loopback port this particular database path hashes to.
  for (let retries = 0; retries < 3 && !app.ready && app.log.includes('listen EACCES'); retries += 1) {
    app = await startApp(t, port, password)
  }
  assert.ok(app.ready, app.log || 'Plan B did not start')

  async function request(path, { token, department, method = 'GET', body, status = 200 } = {}) {
    const headers = {}
    if (token) headers['x-admin-token'] = token
    if (department) headers['x-planb-department'] = department
    if (body) headers['content-type'] = 'application/json'
    const response = await fetch(`${url}/api${path}`, { method, headers, body: JSON.stringify(body) })
    const answer = response.status === 204 ? null : await response.json()
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(answer)}`)
    return answer
  }
  const login = async (username) => (await request('/admin/login', { method: 'POST', body: { username, password } })).token
  const owner = await login('owner')
  const staff = {}
  for (const role of ['food_manager', 'cook', 'barista']) {
    const username = `test-${role}`
    await request('/admin/staff', { token: owner, method: 'POST', status: 201, body: { name: role, username, role, password } })
    staff[role] = await login(username)
  }

  const kitchen = { token: staff.food_manager, department: 'bar' }
  const bar = { token: owner, department: 'bar' }
  const legacyMenu = await request('/admin/menu', bar)
  assert.ok(legacyMenu.menu.length > 0)
  assert.deepEqual((await request('/admin/menu', kitchen)).menu, [])

  async function createMenu(name, price, actor) {
    const { item } = await request('/admin/menu', { ...actor, method: 'POST', status: 201, body: { name, price, category: 'Test items' } })
    const { ingredients } = await request('/admin/inventory/ingredients', {
      ...actor, method: 'POST', status: 201, body: { name: 'Test stock', unit: 'pcs', stock: 10, unitCost: 4 },
    })
    return { item, ingredient: ingredients.find((entry) => entry.name === 'Test stock') }
  }
  const food = await createMenu('Test meal', 301, kitchen)
  const drink = await createMenu('Test drink', 200, bar)
  assert.equal(food.item.department, 'kitchen')
  assert.equal(drink.item.department, 'bar')
  assert.notEqual(food.ingredient.id, drink.ingredient.id)
  await request(`/admin/inventory/ingredients/${drink.ingredient.id}`, { ...kitchen, method: 'PATCH', status: 404, body: { unitCost: 80 } })
  await request(`/admin/inventory/recipes/${food.item.id}`, {
    ...kitchen, method: 'PUT', status: 400, body: { lines: [{ ingredientId: drink.ingredient.id, qty: 1 }] },
  })
  for (const [actor, product] of [[kitchen, food], [bar, drink]]) {
    await request(`/admin/inventory/recipes/${product.item.id}`, {
      ...actor, method: 'PUT', body: { lines: [{ ingredientId: product.ingredient.id, qty: 1 }] },
    })
    await request('/admin/expenses', { ...actor, method: 'POST', status: 201, body: { description: product.item.name, amount: 10 } })
  }

  const { order } = await request('/admin/orders', {
    token: owner, method: 'POST', status: 201,
    body: { items: [{ id: food.item.id, qty: 1 }, { id: drink.item.id, qty: 1 }], discount: { type: 'amount', value: 99 } },
  })
  const cook = { token: staff.cook, department: 'bar' }
  const barista = { token: staff.barista, department: 'kitchen' }
  const [foodTicket] = (await request('/admin/orders', cook)).orders
  const [barTicket] = (await request('/admin/orders', barista)).orders
  assert.deepEqual(foodTicket.items.map((item) => item.id), [food.item.id])
  assert.deepEqual(barTicket.items.map((item) => item.id), [drink.item.id])
  assert.equal(foodTicket.total + barTicket.total, order.total)
  assert.equal(foodTicket.discountAmount + barTicket.discountAmount, 99)
  assert.equal(foodTicket.total, 242)

  const path = `/admin/orders/${order.id}`
  await request(`${path}/payment`, { ...cook, method: 'PATCH', status: 403, body: { paymentType: 'pos' } })
  await request(`${path}/payment`, { ...barista, method: 'PATCH', body: { paymentType: 'pos' } })
  await request(`${path}/note`, { ...cook, method: 'PATCH', body: { note: 'Kitchen note' } })
  assert.equal((await request('/admin/orders', barista)).orders[0].adminNote, '')
  await request(path, { ...cook, method: 'PATCH', body: { status: 'done' } })
  assert.equal((await request('/admin/orders', { token: owner })).orders[0].status, 'preparing')
  assert.equal((await request('/admin/orders', barista)).orders[0].status, 'new')
  assert.equal((await request('/admin/inventory', cook)).ingredients[0].stock, 9)
  assert.equal((await request('/admin/inventory', barista)).ingredients.find((i) => i.id === drink.ingredient.id).stock, 10)

  await request(path, { ...cook, method: 'PATCH', body: { status: 'done' } })
  assert.equal((await request('/admin/inventory', cook)).ingredients[0].stock, 9)
  await request(path, { ...barista, method: 'PATCH', body: { status: 'done' } })
  const [delivered] = (await request('/admin/orders', { token: owner })).orders
  assert.equal(delivered.status, 'done')
  assert.ok(delivered.deliveredAt)

  for (const [actor, ticket] of [[cook, foodTicket], [barista, barTicket]]) {
    const report = await request('/admin/accounting', actor)
    assert.equal(report.today.revenue, ticket.total)
    assert.equal(report.hourly, true)
    assert.equal(report.series.length, 24)
    assert.equal(report.series.reduce((n, h) => n + h.profit, 0), ticket.total - 4 - 10)
    assert.equal('customers' in report, false)
    const { months } = await request('/admin/expenses/profit', actor)
    assert.deepEqual(months, [])
    assert.equal((await request('/admin/expenses', actor)).expenses.length, 1)
  }
  const combined = await request('/admin/accounting', { token: owner })
  assert.equal(combined.today.revenue, order.total)
  assert.equal(combined.today.profit, order.total - 28)
  assert.equal(combined.hourly, false)
  const { months } = await request('/admin/expenses/profit', { token: owner })
  assert.equal(months.at(-1).payments.pos.total, order.total)
  assert.equal(months.at(-1).profit, order.total - 28)
  await request(path, { token: owner, method: 'PATCH', body: { status: 'cancelled' } })
  assert.equal((await request('/admin/accounting', cook)).today.revenue, 0)
  assert.equal((await request('/admin/inventory', cook)).ingredients[0].stock, 10)
  assert.equal((await request('/admin/inventory', barista)).ingredients.find((i) => i.id === drink.ingredient.id).stock, 10)

  await request('/admin/recommendations', { ...cook, status: 403 })
  const source = drink.item.id
  const target = food.item.id
  const drinkOnly = [{ id: source, qty: 1 }]
  const both = [...drinkOnly, { id: target, qty: 1 }]
  const suggest = async (items) => (await request('/recommendations', { method: 'POST', body: { items } })).choices
  const manage = (body, status = 200) => request('/admin/recommendations', { token: owner, method: 'PUT', body, status })
  async function deliver(items, recommendationToken) {
    const { order } = await request('/orders', {
      method: 'POST', status: 201, body: { items, recommendationToken, seat: 1, guestName: 'Test' },
    })
    await request('/admin/orders/' + order.id, { token: owner, method: 'PATCH', body: { status: 'done' } })
  }
  for (let i = 0; i < 5; i++) await deliver(i < 3 ? both : drinkOnly)
  const pending = await request('/admin/recommendations', { token: owner })
  assert.equal(pending.dismissalMinutes, 15)
  assert.deepEqual(pending.suggestions, [{ source, target, count: 3, total: 5 }])
  assert.deepEqual(await suggest(drinkOnly), [])
  const rejected = await manage({ revision: 0, source, target, action: 'reject' })
  assert.deepEqual(rejected.suggestions, [])
  assert.deepEqual(await suggest(drinkOnly), [])
  await manage({ revision: 1, action: 'remove', source, target })
  await manage({ revision: 2, action: 'approve', source, target })
  await manage({ revision: 2, action: 'remove', source, target }, 409)
  assert.deepEqual(await suggest(both), [])
  const [choice] = await suggest(drinkOnly)
  assert.equal(choice.target, target)
  for (const event of ['shown', 'added', 'added']) {
    await request('/recommendations/events', { method: 'POST', body: { token: choice.token, event }, status: 204 })
  }
  await deliver(both, choice.token)
  const manual = await manage({ revision: 3, action: 'save', source: target, target: source, priority: 1, active: true, message: 'Test' })
  assert.deepEqual(manual.stats, { shown: 1, added: 1, sales: 301, profit: 297, unknown: 0 })
  assert.equal((await suggest([{ id: target, qty: 1 }]))[0].message, 'Test')
  await request('/admin/inventory/ingredients/' + food.ingredient.id + '/stock', {
    ...kitchen, method: 'POST', body: { mode: 'count', amount: 0 },
  })
  assert.deepEqual(await suggest(drinkOnly), [])
  const settings = { action: 'settings', enabled: true, limit: 3 }
  await manage({ ...settings, revision: 4, dismissalMinutes: -1 }, 409)
  let revision = 4
  for (const dismissalMinutes of [30, 60, 180, 1440, 15, 0]) {
    const saved = await manage({ ...settings, revision, dismissalMinutes })
    revision = saved.revision
    assert.equal(saved.dismissalMinutes, dismissalMinutes)
    const response = await request('/recommendations', { method: 'POST', body: { items: drinkOnly } })
    assert.equal(response.dismissalMinutes, dismissalMinutes)
  }
  const disabled = await manage({ revision, action: 'settings', enabled: false, limit: 1 })
  assert.equal(disabled.dismissalMinutes, 0)
  assert.deepEqual(await suggest([{ id: target, qty: 1 }]), [])
  const rankings = [{ source, targets: [target] }, { source: target, targets: [source] }]
  await manage({ revision: disabled.revision, action: 'rankings', rankings: [...rankings, { source, targets: [source] }] }, 409)
  const ranked = await manage({ revision: disabled.revision, action: 'rankings', rankings })
  assert.equal(ranked.rules.length, 2)
  assert.equal(ranked.rules[1].message, 'Test')
  assert.equal(ranked.enabled, false)
  assert.equal(ranked.dismissalMinutes, 0)
})
