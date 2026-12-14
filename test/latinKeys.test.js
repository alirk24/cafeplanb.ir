import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomBytes, scryptSync } from 'node:crypto'
import { PERSIAN_KEYS, latinKeys, persianSpellings } from '../server/latinKeys.js'
import { hashStaffPassword, staffPasswordMatch } from '../server/staff.js'

test('the page and the server turn the same Persian keys into the same Latin ones', () => {
  const page = readFileSync(new URL('../web/src/latinKeys.ts', import.meta.url), 'utf8')
  const table = page.match(/export const PERSIAN_KEYS = `([^`]*)`/)?.[1]
  assert.equal(table, PERSIAN_KEYS)
})

test('Persian keys become the Latin characters of the same keys; everything else stays', () => {
  assert.equal(latinKeys('شسیب'), 'asdf')
  assert.equal(latinKeys('۰۹۱۲۳۴۵۶۷۸۹'), '09123456789')
  assert.equal(latinKeys('٠٩١٢'), '0912')
  // arash@gmail.com typed with the keyboard in Persian.
  assert.equal(latinKeys('شقشسا٬لپشهم.زخپ'), 'arash@gmail.com')
  assert.equal(latinKeys('Abc-123_!'), 'Abc-123_!')
  assert.equal(latinKeys('يك'), 'd;')
  // One character for one, so a caret keeps its place.
  for (const pair of PERSIAN_KEYS.split(' ')) assert.equal(pair.length, 2, pair)
})

test('a password saved in Persian letters or digits is found from its Latin keys', () => {
  const spellings = persianSpellings('asdf1234')
  assert.ok(spellings.includes('شسیب1234'))
  assert.ok(spellings.includes('asdf۱۲۳۴'))
  assert.ok(spellings.includes('شسیب۱۲۳۴'))
  assert.ok(!spellings.includes('asdf1234'))
  assert.deepEqual(persianSpellings('...'), [])
})

test('staff: a password saved in Persian letters still signs in, and is reported for saving again', () => {
  // As hashStaffPassword saved it before 2026-11-24: digits in Latin, letters as typed.
  const salt = randomBytes(16).toString('hex')
  const earlier = `scrypt$${salt}$${scryptSync('شسیبشسیب12', salt, 32).toString('hex')}`
  assert.equal(staffPasswordMatch(earlier, 'asdfasdf12'), 'earlier')
  assert.equal(staffPasswordMatch(earlier, 'شسیبشسیب۱۲'), 'earlier')
  assert.equal(staffPasswordMatch(earlier, 'asdfasdf13'), null)

  const now = hashStaffPassword('شسیبشسیب۱۲')
  assert.equal(staffPasswordMatch(now, 'asdfasdf12'), 'current')
  assert.equal(staffPasswordMatch(now, 'شسیبشسیب12'), 'current')
  assert.equal(staffPasswordMatch(now, 'wrong-one'), null)
})
