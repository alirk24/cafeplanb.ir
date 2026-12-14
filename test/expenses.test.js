// The café's expenses (product owner, 2026-11-25): who may record them, and that a receipt's photo is never swept
// away as unused while its expense is kept. Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROLES, can } from '../server/staff.js'
import { namedIds } from '../server/media.js'
import { MAX_PER_ITEM } from '../server/inventory.js'

test('expenses: the owner, the café manager and the accountant record them; nobody else', () => {
  assert.deepEqual(Object.keys(ROLES).filter((role) => can({ role }, 'expenses')), ['owner', 'manager', 'accountant'])
})

test('expenses: a receipt photo counts as in use, so the media sweep keeps it', () => {
  const db = { expenses: [{ id: 'e1', description: 'شیر', amount: 1, photo: { id: 'abc123' } }, { id: 'e2', photo: null }] }
  assert.ok(namedIds(db).has('abc123'))
})

test('orders: no five-a-item limit any more', () => {
  assert.ok(MAX_PER_ITEM >= 99)
})
