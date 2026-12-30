import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { accessWindow } from '../server/staffAccess.js'
import { can, permissionsFor } from '../server/staff.js'
import { staffDepartment } from '../server/departments.js'
import { iranDayKey } from '../server/orderViews.js'

test('role defaults and Tehran midnight', () => {
  const midnight = new Date('2026-05-01T20:30:00Z')
  for (const role of ['cook', 'food_manager', 'barista', 'manager', 'storekeeper', 'accountant']) {
    const window = accessWindow({ role }, midnight)
    assert.equal(window.days, 1)
    assert.equal(window.today, '2026-05-02')
    assert.equal(window.includes('2026-05-01T20:29:59Z'), false)
    assert.ok(window.includes(midnight))
    assert.ok(!can({ role }, 'history.view'))
    assert.equal(staffDepartment({ role }), ['cook','food_manager'].includes(role) ? 'kitchen' : 'bar')
  }
  const owner = { role: 'owner', access: { department: 'bar', days: 1, permissions: [] } }
  assert.equal(staffDepartment(owner), null)
  assert.equal(accessWindow(owner).days, 0)
  assert.ok(permissionsFor(owner).includes('history.view'))
})

const ago = n => new Date(Date.parse(iranDayKey(new Date())) - n * 86400000).toISOString()
const offsets = [0, 1, 6, 7, 29, 30, 100]
function fixture() {
  const orders = offsets.map(n => ({
    id: 'order-' + n, createdAt: ago(n), status: 'done', total: 100, rating: 5, cost: 10,
    items: [{ id: 'tea', name: 'Tea', qty: 1, price: 100, lineTotal: 100 }],
  }))
  orders.push({ ...orders[1], id: 'overnight', status: 'preparing', rating: null })
  orders.push({ ...orders[0], id: 'meal', items: [{ ...orders[0].items[0], department: 'kitchen' }] })
  return {
    orders,
    expenses: offsets.map(n => ({ id: 'expense-' + n, createdAt: ago(n), description: 'rent', amount: 20 })),
    stockMoves: offsets.map(n => ({ id: 'move-' + n, at: ago(n), reason: 'received', change: 1 })),
  }
}

async function startApp(t, port, password) {
  const data = await mkdtemp(join(tmpdir(), 'planb-access-'))
  await writeFile(join(data, 'db.json'), JSON.stringify(fixture()))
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

test('staff limits cover records, writes, aggregates and changes to active accounts', { timeout: 60_000 }, async (t) => {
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
  const { staff } = await request('/admin/staff', { token: owner, method: 'POST', status: 201,
    body: { name: 'Bar manager', username: 'daily', password, role: 'manager' } })
  const actor = { token: await login('daily'), department: 'kitchen' }
  const read = path => request('/admin/' + path, actor)
  const set = (access, status = 200) => request('/admin/staff/' + staff.id, {
    token: owner, method: 'PATCH', body: { access }, status,
  })
  assert.equal(staff.access.days, 1)
  const pastDate = iranDayKey(ago(30))
  const pastPath = '/admin/accounting?date=' + pastDate
  await request(pastPath, { ...actor, status: 403 })
  for (const date of ['2025-02-30', 'invalid', '9999-12-31']) {
    await request('/admin/accounting?date=' + date, { token: owner, status: 400 })
  }
  const past = await request(pastPath, { token: owner })
  assert.equal(past.hourly, true)
  assert.equal(past.today.date, pastDate)
  assert.equal(past.today.orders, 1)
  assert.equal(past.today.profit, 70)
  assert.equal(past.topItems[0].qty, 1)
  assert.equal(past.series.length, 24)
  assert.ok(past.series.every(row => row.date === pastDate))
  assert.equal(past.series[3].revenue, 100)
  assert.equal(past.series[3].expenses, 20)
  assert.ok(!past.canResetStats)
  const empty = await request(pastPath, { token: owner, department: 'kitchen' })
  assert.ok(empty.series.every(row => !row.revenue && !row.profit && !row.orders))
  assert.deepEqual(empty.topItems, [])
  assert.equal((await read('accounting?days=100')).today.revenue, 100)
  assert.equal((await read('orders')).counts.all, 2)
  assert.deepEqual((await read('orders?day=yesterday')).orders.map(o => o.id), ['overnight'])
  assert.equal((await read('feedback')).summary.count, 1)
  assert.equal((await read('expenses')).total, 20)
  assert.deepEqual((await read('expenses/profit')).months, [])
  assert.equal((await read('inventory')).moves.filter(m => m.id.startsWith('move-')).length, 1)
  await request('/admin/orders/order-1/note', { ...actor, method: 'PATCH', body: { note: 'old' }, status: 404 })
  await request('/admin/expenses/expense-1', { ...actor, method: 'DELETE', status: 404 })
  await request('/admin/orders/overnight', { ...actor, method: 'PATCH', body: { status: 'done' } })
  assert.equal((await read('orders')).counts.all, 1)
  await request('/admin/staff', { ...actor, status: 403 })
  await set({ ...staff.access, permissions: ['staff'] }, 400)
  await set({ ...staff.access, days: 2 }, 400)
  for (const [days, count] of [[7, 3], [30, 5], [0, 7]]) {
    await set({ ...staff.access, days })
    assert.equal((await read('expenses')).expenses.length, count)
    assert.equal((await read('orders')).counts.all, count + 1)
    const report = await read('accounting')
    assert.equal(report.hourly, false)
    assert.equal(report.series.length, days || 101)
    assert.equal((await read('expenses/profit')).months.length, days ? 0 : 12)
  }
  await set({ department: 'kitchen', days: 1, permissions: ['accounting.view', 'profit.view'] })
  const restricted = await request('/admin/accounting', { ...actor, department: 'bar' })
  assert.equal(restricted.today.profit, 90)
  assert.ok(!('revenue' in restricted.today || 'expenses' in restricted.today))
  assert.equal(restricted.showSalaries, false)
  for (const path of ['orders', 'expenses/profit', 'inventory', 'menu']) {
    await request('/admin/' + path, { ...actor, status: 403 })
  }
  await set({ ...staff.access, department: 'all', days: 0 })
  await request(pastPath, { ...actor, status: 403 })
  assert.equal((await request('/admin/orders', { token: actor.token })).counts.all, 9)
  assert.equal((await read('orders')).counts.all, 1)
  assert.equal((await request('/admin/accounting', { token: owner })).series.length, 101)
})
