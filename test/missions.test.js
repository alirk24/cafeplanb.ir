// Missions (product owner, 2026-11-24): run with `npm test`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addSubmission, missionsForMember, newMission, readMissionInput, reviewSubmission, submitProblem } from '../server/missions.js'
import { creditMission } from '../server/xp.js'
import { ROLES, can } from '../server/staff.js'

test('a mission from the form: a title is needed; changing one keeps what is not sent', () => {
  assert.ok(readMissionInput({ title: ' ' }).error)
  const { fields } = readMissionInput({ title: '  عکس   با منو  ', description: 'از منوی جدید عکس بگیر' })
  assert.deepEqual(fields, { title: 'عکس با منو', description: 'از منوی جدید عکس بگیر' })
  assert.deepEqual(readMissionInput({ active: false }, { title: 'x' }).fields, { active: false })
})

test('a member sends, waits, is rejected, sends again, is approved and gets the mission XP once', () => {
  const member = { id: 'u1', xp: 5 }
  const mission = newMission({ title: 'استوری', description: '' })
  const db = { users: [member], missions: [mission], missionSubmissions: [], settings: { xpRules: { mission: 30 } } }
  const credit = (m) => creditMission(db, m)

  assert.equal(missionsForMember(db, 'u1')[0].mine, null)
  assert.equal(submitProblem(db, mission, 'u1'), null)
  const first = addSubmission(db, mission.id, 'u1', { id: 'p1', mime: 'image/jpeg', size: 1 })
  // While it waits, no second one.
  assert.ok(submitProblem(db, mission, 'u1'))
  assert.equal(missionsForMember(db, 'u1')[0].mine.status, 'pending')

  assert.equal(reviewSubmission(db, first, 'reject', { reason: 'تصویر واضح نیست', staffName: 'مدیر', credit }), null)
  assert.deepEqual([first.status, first.reason, member.xp], ['rejected', 'تصویر واضح نیست', 5])
  // Decided already: not again.
  assert.ok(reviewSubmission(db, first, 'approve', { credit }))
  // After a rejection, a new one may be sent; the member sees the reason until then.
  assert.equal(missionsForMember(db, 'u1')[0].mine.reason, 'تصویر واضح نیست')
  assert.equal(submitProblem(db, mission, 'u1'), null)

  const second = addSubmission(db, mission.id, 'u1', { id: 'p2', mime: 'image/jpeg', size: 1 })
  assert.equal(reviewSubmission(db, second, 'approve', { staffName: 'مدیر', credit }), null)
  assert.deepEqual([second.status, second.xpGiven, member.xp], ['approved', 30, 35])
  // Approved: done, nothing more to send; and the member's view never names the staff member.
  assert.ok(submitProblem(db, mission, 'u1'))
  assert.equal(missionsForMember(db, 'u1')[0].mine.reviewedBy, undefined)

  // A mission turned off is not shown, and cannot be sent for.
  mission.active = false
  assert.deepEqual(missionsForMember(db, 'u1'), [])
  assert.ok(submitProblem(db, mission, 'u2'))
})

test('missions are run by the owner, the café manager and the club manager', () => {
  assert.deepEqual(Object.keys(ROLES).filter((role) => can({ role }, 'missions')), ['owner', 'manager', 'community'])
})
