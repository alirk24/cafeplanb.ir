import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backfillMissingPaymentTypes, filterOrders, publicOrder, staffOrder } from '../server/orderViews.js'

const db = { users: [{ id: 'u', name: 'کیان' }], profiles: [{ id: 'p', name: 'نازنین' }] }
const orders = [
  { id: 'f03abcdef', seat: 12, status: 'new', userId: 'u' },
  { id: '12ac34567', seat: 1, status: 'done', guestName: 'کیانا' },
  { id: 'cdef12345', seat: 12, status: 'ready', profileId: 'p' },
]

test('search counts cover every matching status, even when a tab is selected', () => {
  const result = filterOrders(db, orders, { search: ' كيان ', status: 'new' })
  assert.deepEqual(result.orders, [orders[0]])
  assert.deepEqual(result.counts, { all: 2, new: 1, preparing: 0, ready: 0, done: 1, cancelled: 0 })
  assert.deepEqual(filterOrders(db, orders, { search: 'نازنین', status: 'all' }).orders, [orders[2]])
})

test('seat numbers in either script are distinct from short numeric order prefixes', () => {
  for (const search of ['12', '۱۲', '١٢']) {
    assert.deepEqual(filterOrders(db, orders, { search }).orders, [orders[0], orders[2]])
  }
  assert.deepEqual(filterOrders(db, orders, { search: '12AC3456' }).orders, [orders[1]])
})

test('customer instructions stay visible and internal notes stay with staff', () => {
  const order = { note: 'کم‌شیرین', adminNote: 'همکاران', guestToken: 'private', paymentType: 'cash' }
  assert.deepEqual(publicOrder(order), { note: order.note, paymentType: 'cash' })
  assert.deepEqual(staffOrder(order), { note: order.note, adminNote: order.adminNote, paymentType: 'cash' })
  assert.equal(order.guestToken, 'private')
})

test('day and payment filters use Tehran dates and count matching orders across status tabs', () => {
  // In Tehran these first two orders are on 17 December, and the third is just before midnight on the 16th.
  const now = new Date('2026-12-16T21:00:00Z')
  const dated = [
    { ...orders[0], createdAt: '2026-12-16T20:31:00Z', paymentType: 'unpaid' },
    { ...orders[1], createdAt: '2026-12-16T20:30:00Z', paymentType: 'unpaid' },
    { ...orders[2], createdAt: '2026-12-16T20:29:59Z', paymentType: 'cash' },
    { id: 'legacy', status: 'done', createdAt: '2026-12-10T20:30:00Z' },
    { id: 'older', status: 'done', createdAt: '2026-12-10T20:29:59Z', paymentType: 'pos' },
  ]
  const filtered = filterOrders(db, dated, { day: 'today', paymentType: 'unpaid', search: 'کیان', status: 'new' }, now)
  assert.deepEqual(filtered.orders, [dated[0]])
  assert.deepEqual(filtered.counts, { all: 2, new: 1, preparing: 0, ready: 0, done: 1, cancelled: 0 })
  assert.deepEqual(filterOrders(db, dated, { day: 'yesterday', paymentType: 'cash' }, now).orders, [dated[2]])
  assert.deepEqual(filterOrders(db, dated, { day: '2026-12-16' }, now).orders, [dated[2]])
  assert.deepEqual(filterOrders(db, dated, { day: 'last-7' }, now).orders, dated.slice(0, 4))
  assert.deepEqual(filterOrders(db, dated, { day: 'last-30', paymentType: 'pos' }, now).orders, [dated[4]])
  assert.deepEqual(filterOrders(db, dated, { paymentType: 'unrecorded' }, now).orders, [dated[3]])
})

test('the legacy payment backfill sets blanks to POS and preserves saved choices', () => {
  const blankOrders = [{}, { paymentType: undefined }, { paymentType: null }, { paymentType: '' }, { paymentType: ' ' }]
  const existing = ['pos', 'cash', 'card', 'unpaid', 'custom'].map((paymentType) => ({ paymentType }))
  const records = [...blankOrders, ...existing]

  assert.equal(backfillMissingPaymentTypes(records), blankOrders.length)
  for (const order of blankOrders) {
    assert.deepEqual(order, { paymentType: 'pos', paymentTypeDefaulted: true })
  }
  assert.deepEqual(existing, ['pos', 'cash', 'card', 'unpaid', 'custom'].map((paymentType) => ({ paymentType })))
  assert.equal(backfillMissingPaymentTypes(records), 0)
  assert.equal(filterOrders({}, records, { paymentType: 'pos' }).orders.length, blankOrders.length + 1)
})
