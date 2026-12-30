import test from 'node:test'
import assert from 'node:assert/strict'
import { featuredItems } from '../server/recommendations.js'

function fixture() {
  const menu = [100, 120, 150, 500].map((price, id) => ({ id, price, category: 'قهوه گرم' }))
  const ingredients = [80, 20, 50].map((unitCost, id) => ({ id: String(id), unitCost }))
  const recipes = menu.map(({ id }) => ({ id, lines: [{ ingredientId: id, qty: 1 }] }))
  const orders = [{ status: 'done', items: [{ id: 0, qty: 20 }, { id: 2, qty: 1 }, { id: 3, qty: 50 }] }]
  return { menu, recipes, ingredients, orders }
}

test('unit profit outweighs volume, delivered sales distinguish equal profits and ingredient updates rerank', () => {
  const db = fixture()
  db.orders.unshift({ status: 'cancelled', items: [{ id: 1, qty: 100 }] })
  assert.deepEqual(featuredItems(db, db.menu), [2, 1, 0])
  db.ingredients[2].unitCost = 151
  assert.deepEqual(featuredItems(db, db.menu), [1, 0])
  db.menu[1].left = 0
  assert.deepEqual(featuredItems(db, db.menu), [0])
})

test('missing recipes fall back to recent sales only, excluding upcoming food', () => {
  const db = fixture()
  db.recipes = []
  db.menu[3].category = 'برگر به زودی'
  db.orders.push(...Array(499).fill({ status: 'done', items: [] }), { status: 'done', items: [{ id: 1, qty: 100 }] })
  assert.deepEqual(featuredItems(db, db.menu), [0, 2])
})
