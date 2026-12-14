/**
 * Unsent messages: what a member typed in a chat and did not send. A draft is kept on this device only, per
 * signed-in member and per chat, so it is still in the message box when they come back and the chat list can
 * show it. Nothing is sent to the server until the message itself is.
 */
export type Draft = {
  text: string
  /** The message being answered when the draft was left, if any. */
  replyToId?: string
}

const KEY_PREFIX = 'planb_drafts:'
const MAX_DRAFT_CHARS = 1000

function readAll(userId: string): Record<string, Draft> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY_PREFIX + userId) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    // Unreadable (edited by hand, or storage is blocked): the same as having no drafts.
    return {}
  }
}

/** Every chat's draft for this member, keyed by the other person's id. */
export function readDrafts(userId: string): Record<string, Draft> {
  return readAll(userId)
}

export function readDraft(userId: string, peerId: string): Draft | null {
  return readAll(userId)[peerId] || null
}

/** Keeps the draft, or forgets it when there is no text left (a reply target alone is not a draft). */
export function saveDraft(userId: string, peerId: string, draft: Draft) {
  const all = readAll(userId)
  if (draft.text.trim()) {
    all[peerId] = { text: draft.text.slice(0, MAX_DRAFT_CHARS), replyToId: draft.replyToId }
  } else {
    delete all[peerId]
  }
  try {
    localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(all))
  } catch {
    // Storage is full or blocked: the draft just does not survive leaving the page.
  }
}

export function clearDraft(userId: string, peerId: string) {
  saveDraft(userId, peerId, { text: '' })
}
