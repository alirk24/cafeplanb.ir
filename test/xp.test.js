// Members' XP and the leaderboard (product owner, 2026-11-24): run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LEADERBOARD_SIZE,
  activityPoints,
  creditGameWin,
  ensureInviteCodes,
  ensureXp,
  giveInviteCode,
  inviterByCode,
  leaderboard,
  readActivityPoints,
  recordInvite,
} from '../server/xp.js'
import { ROLES, can } from '../server/staff.js'

test('invite codes: imported members keep theirs, the rest get a new one, all different; the computer has none', () => {
  const db = {
    users: [
      { id: 'a', clubImport: { inviteCode: 'PB-XO7EPNO' } },
      { id: 'b' },
      { id: 'c', clubImport: { inviteCode: 'PB-XO7EPNO' } },
      { id: 'd', inviteCode: 'PB-AAAAAAA' },
      { id: 'bot', bot: true },
    ],
  }
  assert.equal(ensureInviteCodes(db), 3)
  const [a, b, c, d, bot] = db.users
  assert.equal(a.inviteCode, 'PB-XO7EPNO')
  assert.match(b.inviteCode, /^PB-[A-Z0-9]{7}$/)
  // The club code is taken already: a new one.
  assert.notEqual(c.inviteCode, 'PB-XO7EPNO')
  assert.equal(d.inviteCode, 'PB-AAAAAAA')
  assert.equal(bot.inviteCode, undefined)
  assert.equal(new Set(db.users.filter((u) => u.inviteCode).map((u) => u.inviteCode)).size, 4)
  assert.equal(ensureInviteCodes(db), 0)
  assert.equal(giveInviteCode(db, a), false)
})

test('an invite: found by its code as typed, and the inviter gets what the owner set', () => {
  const inviter = { id: 'i', inviteCode: 'PB-QVOO8CP', xp: 375 }
  const db = { users: [inviter], settings: {} }
  assert.equal(inviterByCode(db, ' pb-qvoo8cp '), inviter)
  assert.equal(inviterByCode(db, 'PB-NOPE000'), null)
  assert.equal(inviterByCode(db, ''), null)

  // Not set yet: an invite is worth 0, but it is still counted.
  const first = { id: 'n1' }
  assert.equal(recordInvite(db, inviter, first, 't1'), 0)
  assert.deepEqual([inviter.xp, inviter.inviteCount, first.invitedBy], [375, 1, 'i'])

  db.settings.xpRules = { invite: 20 }
  assert.equal(recordInvite(db, inviter, { id: 'n2' }), 20)
  assert.deepEqual([inviter.xp, inviter.inviteCount], [395, 2])
})

test('activity points: only known activities, whole numbers in range; only the owner sets them', () => {
  assert.deepEqual(activityPoints({ settings: { xpRules: { invite: 15 } } }), { invite: 15, mission: 0, gameWin: 0 })
  assert.deepEqual(activityPoints({}), { invite: 0, mission: 0, gameWin: 0 })
  assert.deepEqual(readActivityPoints({ gameWin: 10 }), { rules: { gameWin: 10 } })
  assert.deepEqual(readActivityPoints({ invite: 25 }), { rules: { invite: 25 } })
  assert.ok(readActivityPoints({ invite: -1 }).error)
  assert.ok(readActivityPoints({ invite: 2.5 }).error)
  assert.ok(readActivityPoints({ order: 5 }).error)
  assert.deepEqual(Object.keys(ROLES).filter((role) => can({ role }, 'xp')), ['owner'])
})

test('ensureXp: imported club XP, else 0, once; the computer has none', () => {
  const db = {
    users: [
      { id: 'a', clubImport: { xp: 375 } },
      { id: 'b' },
      { id: 'c', xp: 40, clubImport: { xp: 999 } },
      { id: 'bot', bot: true },
      { id: 'd', clubImport: { xp: 'x' } },
    ],
  }
  assert.equal(ensureXp(db), 3)
  assert.deepEqual(
    db.users.map((u) => u.xp),
    [375, 0, 40, undefined, 0],
  )
  assert.equal(ensureXp(db), 0)
})

test('leaderboard: the top ten by XP, ties by who joined first, blocked people and zero XP left out', () => {
  const users = Array.from({ length: 14 }, (_, i) => ({
    id: `u${i}`,
    name: `n${i}`,
    xp: i === 13 ? 0 : 100 - i * 5,
    createdAt: `2026-11-${String(10 + i).padStart(2, '0')}`,
  }))
  users.push({ id: 'tie', name: 'tie', xp: 100, createdAt: '2026-12-01' })
  users.push({ id: 'bot', name: 'bot', xp: 1000, bot: true })
  const db = { users }
  const present = (u) => ({ userId: u.id })

  const board = leaderboard(db, 'u12', new Set(['u1']), present)
  assert.equal(board.top.length, LEADERBOARD_SIZE)
  // u0 and "tie" both have 100: u0 joined first. u1 is blocked; the computer never shows.
  assert.deepEqual(
    board.top.map((r) => r.userId),
    ['u0', 'tie', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9'],
  )
  assert.deepEqual(board.top.map((r) => r.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  // Outside the ten, the viewer still learns where they stand: u0, tie, then u2 … u12 (u1 is blocked) makes 13th.
  assert.deepEqual(board.me, { rank: 13, xp: 40 })
  // No XP: no rank.
  assert.deepEqual(leaderboard(db, 'u13', new Set(), present).me, { rank: null, xp: 0 })
})

test('a game won against another member: the winner gets the game win points, once; draws and the computer none', () => {
  const a = { id: 'a', xp: 10 }
  const b = { id: 'b', xp: 0 }
  const db = { users: [a, b, { id: 'bot', bot: true }], settings: { xpRules: { gameWin: 15 } } }

  // Four in a row (and the others) name the winner by account.
  const c4 = { kind: 'connect4', status: 'finished', winner: 'b', challengerId: 'a', opponentId: 'b' }
  assert.equal(creditGameWin(db, c4, 'bot'), 15)
  assert.equal(b.xp, 15)
  // Seen again (saved, sent again): nothing more.
  assert.equal(creditGameWin(db, c4, 'bot'), 0)
  assert.equal(b.xp, 15)

  // Doz names it by mark: X is whoever started.
  const doz = { status: 'finished', winner: 'X', challengerId: 'a', opponentId: 'b' }
  assert.equal(creditGameWin(db, doz, 'bot'), 15)
  assert.equal(a.xp, 25)

  // Still running, a draw, or against the computer: nothing.
  assert.equal(creditGameWin(db, { status: 'active', winner: null, challengerId: 'a', opponentId: 'b' }, 'bot'), 0)
  assert.equal(creditGameWin(db, { status: 'finished', winner: 'draw', challengerId: 'a', opponentId: 'b' }, 'bot'), 0)
  assert.equal(creditGameWin(db, { status: 'finished', winner: 'a', challengerId: 'a', opponentId: 'bot' }, 'bot'), 0)
  assert.deepEqual([a.xp, b.xp], [25, 15])

  // Worth 0 when it ended: noted, and a value set later does not reach back.
  db.settings.xpRules.gameWin = 0
  const early = { kind: 'dots', status: 'finished', winner: 'a', challengerId: 'a', opponentId: 'b' }
  assert.equal(creditGameWin(db, early, 'bot'), 0)
  db.settings.xpRules.gameWin = 30
  assert.equal(creditGameWin(db, early, 'bot'), 0)
  assert.equal(a.xp, 25)
})
