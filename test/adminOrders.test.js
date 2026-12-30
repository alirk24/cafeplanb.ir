import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { adminGuard, openSession } from '../server/staff.js'

const paths = ['/orders/order-1/note', '/orders/order-1/payment']

for (const [role, expectedStatus] of [
  ['owner', 200],
  ['manager', 200],
  ['barista', 200],
  ['accountant', 403],
  [null, 401],
]) {
  test(`order metadata changes return ${expectedStatus} for ${role ?? 'signed-out staff'}`, () => {
    const db = { staff: [] }
    const staff = role ? { id: role, name: role, role } : null
    const token = staff ? openSession(staff) : undefined
    if (staff) db.staff.push(staff)

    const guard = adminGuard({ loadDb: () => db, saveDb: () => {} })
    for (const path of paths) {
      const req = { method: 'PATCH', path, headers: { 'x-admin-token': token } }
      const res = Object.assign(new EventEmitter(), {
        statusCode: 200,
        locals: {},
        status(code) {
          this.statusCode = code
          return this
        },
        set() {},
        json() {},
      })
      let reachedHandler = false
      guard(req, res, () => { reachedHandler = true })
      res.emit('finish')

      assert.equal(res.statusCode, expectedStatus, path)
      assert.equal(reachedHandler, expectedStatus === 200, path)
    }
    assert.equal(db.staffAudit?.length ?? 0, expectedStatus === 200 ? paths.length : 0)
  })
}
