import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterOrders, publicOrder, staffOrder } from '../server/orderViews.js'

const db = { users: [{ id: 'u', name: 'کیان' }], profiles: [{ id: 'p', name: 'نازنین' }] }
const orders = [
  { id: 'f03abcdef', seat: 12, status: 'new', userId: 'u' },
  { id: '12ac34567', seat: 1, status: 'done', guestName: 'کیانا' },
  { id: 'cdef12345', seat: 12, status: 'ready', profileId: 'p' },
]

test('search counts cover every matching status, even when a tab is selected', () => {
  const result = filterOrders(db, orders, ' كيان ', 'new')
  assert.deepEqual(result.orders, [orders[0]])
  assert.deepEqual(result.counts, { all: 2, new: 1, preparing: 0, ready: 0, done: 1, cancelled: 0 })
  assert.deepEqual(filterOrders(db, orders, 'نازنین', 'all').orders, [orders[2]])
})

test('seat numbers in either script are distinct from short numeric order prefixes', () => {
  for (const search of ['12', '۱۲', '١٢']) {
    assert.deepEqual(filterOrders(db, orders, search).orders, [orders[0], orders[2]])
  }
  assert.deepEqual(filterOrders(db, orders, '12AC3456').orders, [orders[1]])
})

test('customer instructions stay visible and internal notes stay with staff', () => {
  const order = { note: 'کم‌شیرین', adminNote: 'همکاران', guestToken: 'private', paymentType: 'cash' }
  assert.deepEqual(publicOrder(order), { note: order.note, paymentType: 'cash' })
  assert.deepEqual(staffOrder(order), { note: order.note, adminNote: order.adminNote, paymentType: 'cash' })
  assert.equal(order.guestToken, 'private')
})
