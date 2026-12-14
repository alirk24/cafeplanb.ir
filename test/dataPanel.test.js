// The members' panel (product owner, 2026-11-27): its sign-in, its sessions, and the members' rows it shows, which
// must never carry anything secret (server/dataPanel.js). Run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PANEL_SESSION_MS, memberRows, panelLogin, panelLogout, panelSession } from '../server/dataPanel.js'
import { hashStaffPassword } from '../server/staff.js'

// The test's own account, so the real password is neither needed nor written here.
process.env.PANEL_USER = 'panel_test'
process.env.PANEL_PASSWORD_HASH = hashStaffPassword('Right-Pass9')

test('the right username and password give a session; anything else does not', () => {
  const ok = panelLogin('panel_test', 'Right-Pass9', '10.0.0.1')
  assert.match(ok.token, /^[0-9a-f]{64}$/)
  assert.ok(panelSession(ok.token))
  assert.equal(panelLogin('panel_test', 'wrong', '10.0.0.1').status, 401)
  assert.equal(panelLogin('someone', 'Right-Pass9', '10.0.0.1').status, 401)
  assert.equal(panelLogin('', '', '10.0.0.1').status, 401)
  // The username in capitals still matches; the digits typed as Persian digits too (۹ is 9).
  assert.ok(panelLogin('PANEL_TEST', 'Right-Pass9', '10.0.0.1').token)
  assert.ok(panelLogin('panel_test', 'Right-Pass۹', '10.0.0.1').token)
  panelLogout(ok.token)
  assert.equal(panelSession(ok.token), false)
})

test('a session ends after its time, and a made-up token is no session', () => {
  const now = Date.now()
  const { token } = panelLogin('panel_test', 'Right-Pass9', '10.0.0.2', now)
  assert.ok(panelSession(token, now + PANEL_SESSION_MS - 1000))
  assert.equal(panelSession(token, now + PANEL_SESSION_MS + 1), false)
  assert.equal(panelSession('0'.repeat(64)), false)
  assert.equal(panelSession(undefined), false)
})

test("the members' rows: their details, orders and spending; no secrets; not the computer", () => {
  const now = Date.parse('2026-11-27T12:00:00Z')
  const db = {
    users: [
      {
        id: 'u1', name: 'سارا', contact: '09120000000', passwordHash: 'scrypt$secret', token: 'tok-secret', inviteCode: 'INV1',
        contactVerifiedAt: '2026-11-01T00:00:00Z', createdAt: '2026-11-25T00:00:00Z', lastLoginAt: '2026-11-26T00:00:00Z',
        xp: 120, inviteCount: 2, clubUntil: '2026-12-30T00:00:00Z', skillName: 'عکاسی',
      },
      { id: 'u2', name: 'نیما', contact: 'n@example.com', createdAt: '2026-10-01T00:00:00Z', smsNotifications: false, clubUntil: '2026-11-01T00:00:00Z' },
      { id: 'planb-computer', name: 'کامپیوتر', bot: true, createdAt: '2026-11-20T00:00:00Z' },
    ],
    orders: [
      { id: 'o1', userId: 'u1', status: 'done', total: 100_000 },
      { id: 'o2', profileId: 'p1', status: 'new', total: 50_000 },
      { id: 'o3', userId: 'u1', status: 'cancelled', total: 999_000 },
    ],
  }
  const { members, summary } = memberRows(db, {
    profilesOf: (id) => (id === 'u1' ? [{ id: 'p1', skillName: 'عکاسی' }] : []),
    botId: 'planb-computer',
    now,
  })
  assert.deepEqual(members.map((m) => m.id), ['u1', 'u2'], 'newest first, without the computer')
  const sara = members[0]
  assert.equal(sara.orders, 2, 'her own and her profile’s, not the cancelled one')
  assert.equal(sara.spent, 150_000)
  assert.equal(sara.verified, true)
  assert.deepEqual(sara.skills, ['عکاسی'])
  assert.equal(sara.clubUntil, '2026-12-30T00:00:00Z')
  assert.equal(members[1].clubUntil, null, 'a lapsed membership is none')
  assert.equal(members[1].sms, false)
  const sent = JSON.stringify(members)
  for (const secret of ['scrypt$secret', 'tok-secret', 'INV1', 'passwordHash', 'token', 'inviteCode']) {
    assert.ok(!sent.includes(secret), `${secret} must not be sent`)
  }
  assert.deepEqual(summary, { total: 2, joinedThisWeek: 1, activeThisWeek: 1, verified: 1, club: 1, spent: 150_000 })
})

// Last: it locks the test account's username out for the rest of the run.
test('a run of wrong passwords locks that address out, even for the right one', () => {
  for (let i = 0; i < 10; i += 1) panelLogin('panel_test', `nope${i}`, '10.0.0.9')
  const locked = panelLogin('panel_test', 'Right-Pass9', '10.0.0.9')
  assert.equal(locked.status, 429)
})
