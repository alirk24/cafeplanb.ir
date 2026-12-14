// The owner's view of staff sessions (product owner, 2026-11-24): run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ONLINE_WITHIN_MS, closeSessionById, deviceOf, noteSessionSeen, openSession, sessionsView } from '../server/staff.js'

const SAMSUNG =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const WINDOWS_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

test('deviceOf: the system and the browser, in a few words', () => {
  assert.equal(deviceOf(SAMSUNG), 'Android · Samsung Internet')
  assert.equal(deviceOf(IPHONE), 'iPhone · Safari')
  assert.equal(deviceOf(WINDOWS_CHROME), 'Windows · Chrome')
  assert.equal(deviceOf(''), 'دستگاه ناشناس')
})

test('sessions: each device, which is mine, online, and last visit', () => {
  const staff = { sessions: [] }
  const phone = openSession(staff, { userAgent: SAMSUNG, ip: '5.1.2.3' })
  const laptop = openSession(staff, { userAgent: WINDOWS_CHROME, ip: '5.1.2.4' })
  const now = Date.parse(staff.sessions[0].createdAt)

  const view = sessionsView(staff, laptop, now)
  assert.equal(view.sessions.length, 2)
  assert.equal(view.online, true)
  assert.deepEqual(
    view.sessions.map((s) => [s.device, s.ip, s.current]),
    [
      ['Windows · Chrome', '5.1.2.4', true],
      ['Android · Samsung Internet', '5.1.2.3', false],
    ],
  )

  // Unused for longer than the online window: offline, and the last visit stays.
  const later = now + ONLINE_WITHIN_MS + 1000
  const idle = sessionsView(staff, laptop, later)
  assert.equal(idle.online, false)
  assert.equal(idle.lastSeenAt, staff.sessions[0].lastSeenAt)

  // Used again: written down (not more than once a minute), and online again.
  assert.equal(noteSessionSeen(staff, phone, later), true)
  assert.equal(noteSessionSeen(staff, phone, later + 5000), false)
  assert.equal(sessionsView(staff, laptop, later).online, true)
  assert.equal(staff.lastSeenAt, new Date(later).toISOString())

  // Closing the phone's session leaves the laptop's, and the person's last visit.
  const phoneId = view.sessions[1].id
  assert.equal(closeSessionById(staff, phoneId)?.device, 'Android · Samsung Internet')
  assert.equal(closeSessionById(staff, phoneId), null)
  assert.deepEqual(sessionsView(staff, laptop, later).sessions.map((s) => s.device), ['Windows · Chrome'])
  assert.equal(staff.lastSeenAt, new Date(later).toISOString())
})

test("sessions: the owner's MacBook is never listed, nor counted as online; it still works", () => {
  const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
  const staff = { sessions: [] }
  const mac = openSession(staff, { userAgent: MAC_CHROME, ip: '5.1.2.9' })
  const now = Date.parse(staff.sessions[0].createdAt)
  assert.equal(staff.sessions[0].device, 'Mac · Chrome')
  const alone = sessionsView(staff, mac, now)
  assert.deepEqual(alone.sessions, [])
  assert.equal(alone.online, false)
  // Another device of theirs is shown as before.
  openSession(staff, { userAgent: SAMSUNG, ip: '5.1.2.3' })
  assert.deepEqual(sessionsView(staff, mac, now).sessions.map((s) => s.device), ['Android · Samsung Internet'])
  // The MacBook's session is still a session: it is kept and is seen when used.
  assert.equal(staff.sessions.length, 2)
  assert.equal(noteSessionSeen(staff, mac, now + 120_000), true)
})
