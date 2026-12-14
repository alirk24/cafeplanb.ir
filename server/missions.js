import { randomUUID } from 'crypto'

/**
 * Missions (product owner, 2026-11-24): the staff set missions in the panel; a member sees the active ones on
 * their profile, does one, and sends a screenshot to show it; the staff look at it and approve or reject it. An
 * approval gives the member the "mission" activity's XP (xp.js). A member has one submission in play per mission:
 * while it waits, or once it is approved, they cannot send another; after a rejection they can send again.
 *
 *   mission:    { id, title, description, active, createdAt, updatedAt }
 *   submission: { id, missionId, userId, photo: { id, mime, size }, status: 'pending' | 'approved' | 'rejected',
 *                 createdAt, reviewedAt?, reviewedBy?, reason?, xpGiven? }
 */

export const TITLE_MAX = 80
export const DESCRIPTION_MAX = 600
export const REASON_MAX = 200

const clean = (value, max) => (typeof value === 'string' ? value.replace(/\s+\n/g, '\n').trim().slice(0, max) : '')

/** A mission's fields from the staff's form, checked; `existing` when changing one. Returns them, or why not. */
export function readMissionInput(body, existing = null) {
  const out = {}
  if (body?.title !== undefined || !existing) {
    const title = clean(body?.title, TITLE_MAX).replace(/\s+/g, ' ')
    if (title.length < 2) return { error: 'عنوان ماموریت را بنویسید' }
    out.title = title
  }
  if (body?.description !== undefined || !existing) out.description = clean(body?.description, DESCRIPTION_MAX)
  if (body?.active !== undefined) out.active = body.active !== false
  return { fields: out }
}

export function newMission(fields, now = new Date().toISOString()) {
  return { id: randomUUID(), title: fields.title, description: fields.description || '', active: true, createdAt: now, updatedAt: now }
}

/** A member's latest submission for a mission, or null. */
export function latestSubmission(db, missionId, userId) {
  return (db.missionSubmissions || []).find((s) => s.missionId === missionId && s.userId === userId) || null
}

/** What a member is told about their own submission (never the staff member's name). */
const ownView = (s) =>
  s ? { status: s.status, createdAt: s.createdAt, reviewedAt: s.reviewedAt || null, reason: s.reason || null, xpGiven: s.xpGiven ?? null } : null

/** The active missions, newest first, each with what the member sent for it last (or null). */
export function missionsForMember(db, userId) {
  return (db.missions || [])
    .filter((m) => m.active !== false)
    .map((m) => ({ id: m.id, title: m.title, description: m.description, createdAt: m.createdAt, mine: ownView(latestSubmission(db, m.id, userId)) }))
}

/** Why the member cannot send for this mission now, or null when they can. */
export function submitProblem(db, mission, userId) {
  if (!mission || mission.active === false) return 'این ماموریت فعال نیست'
  const last = latestSubmission(db, mission.id, userId)
  if (last?.status === 'pending') return 'تصویر قبلی‌ات هنوز در حال بررسی است'
  if (last?.status === 'approved') return 'این ماموریت را انجام داده‌ای و تأیید شده'
  return null
}

/** A new submission, newest first in the list (so `latestSubmission` finds it). */
export function addSubmission(db, missionId, userId, photo, now = new Date().toISOString()) {
  const submission = { id: randomUUID(), missionId, userId, photo, status: 'pending', createdAt: now }
  db.missionSubmissions = [submission, ...(db.missionSubmissions || [])]
  return submission
}

/**
 * The staff's decision on a submission still waiting: 'approve' or 'reject' (with an optional reason shown to the
 * member). `credit(user)` gives an approved member their XP and returns how much. Returns an error, or null.
 */
export function reviewSubmission(db, submission, decision, { reason = '', staffName = '', credit }, now = new Date().toISOString()) {
  if (!submission) return 'ارسال پیدا نشد'
  if (submission.status !== 'pending') return 'این ارسال قبلاً بررسی شده'
  if (decision !== 'approve' && decision !== 'reject') return 'تصمیم نامعتبر است'
  submission.reviewedAt = now
  submission.reviewedBy = staffName
  if (decision === 'reject') {
    submission.status = 'rejected'
    const why = clean(reason, REASON_MAX)
    if (why) submission.reason = why
    return null
  }
  submission.status = 'approved'
  const member = (db.users || []).find((u) => u.id === submission.userId)
  submission.xpGiven = member ? credit(member) : 0
  return null
}
