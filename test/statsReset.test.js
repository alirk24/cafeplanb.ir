// Clearing the sales figures is the owner's alone (product owner, 2026-11-24): run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROLES, can } from '../server/staff.js'

test('stats.reset: only the owner may clear the sales figures', () => {
  const allowed = Object.keys(ROLES).filter((role) => can({ role }, 'stats.reset'))
  assert.deepEqual(allowed, ['owner'])
})
