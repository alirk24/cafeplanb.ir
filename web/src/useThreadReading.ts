import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { markThreadRead } from './api'
import type { SocialMessage } from './types'

/** How much of an incoming bubble has to be on screen to count as seen (Belavo's rule). */
const VISIBLE_FRACTION = 0.6
/** How far from the end (px) the reader has to be for the jump button to show without unread messages. */
const JUMP_BUTTON_DISTANCE = 240
/** Within this of the end, a new message scrolls into view by itself. */
const FOLLOW_DISTANCE = 80
/** The oldest unread message lands this far down the screen, so a message or two of context shows above it. */
const UNREAD_LANDING = 0.15
/** The floating top row and message box cover this much of the top and bottom of the message list. */
const TOP_COVER_PX = 64
const BOTTOM_COVER_PX = 84
const REPORT_DELAY_MS = 400

const time = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0)
// The chat's messages scroll inside their own box (`list`), not the page (SocialChatPage).
const distanceFromEnd = (list: HTMLElement) => list.scrollHeight - list.scrollTop - list.clientHeight
// 'instant', not 'auto': 'auto' would follow a `scroll-behavior: smooth` and glide.
const scrollToEnd = (list: HTMLElement | null, smooth = false) =>
  list?.scrollTo({ top: list.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })

function landOn(list: HTMLElement | null, messageId: string, smooth = false) {
  const el = document.getElementById(`msg-${messageId}`)
  if (!el || !list) return
  const top =
    el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - TOP_COVER_PX -
    list.clientHeight * UNREAD_LANDING
  list.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'instant' })
}

type Options = {
  peerId: string
  myUserId: string
  /** The box the messages scroll in; null until it is on the page. */
  list: HTMLElement | null
  /** The chat's bubbles and cards (no Doz games), oldest first. */
  messages: SocialMessage[]
  /** How far I had read when the server last answered. */
  serverReadAt: string | null
  /** The thread's first read has arrived. */
  ready: boolean
  /** Something covers the messages (the Doz board): nothing on screen counts as seen meanwhile. */
  covered: boolean
  /** The other person is typing; the "typing" bubble is followed like a new message. */
  peerTyping: boolean
}

/**
 * How a chat is read, the way Belavo's chat does it. Reading is a watermark: once one of the other person's
 * messages has really been on screen, everything up to it is read. The chat opens on the oldest unread message
 * with a divider above it (the divider stays for the visit), and a jump button with the unread count shows
 * whenever the reader is away from the end.
 */
export function useThreadReading({
  peerId,
  myUserId,
  list,
  messages,
  serverReadAt,
  ready,
  covered,
  peerTyping,
}: Options) {
  // The newest message of theirs seen during this visit (its time), ahead of what the server knows.
  const [seenThrough, setSeenThrough] = useState(0)
  const [dividerId, setDividerId] = useState<string | null>(null)
  const [awayFromEnd, setAwayFromEnd] = useState(false)
  const [followsNewest, setFollowsNewest] = useState(true)
  const positioned = useRef(false)
  const followsRef = useRef(true)
  const coveredRef = useRef(covered)
  const reportTimer = useRef<number | undefined>(undefined)
  // When the newest message at the last check was sent: only a later one is new. Older pages added above, or
  // the newest message being deleted, are not.
  const newestAtRef = useRef('')

  const watermark = Math.max(time(serverReadAt), seenThrough)
  const isUnread = (m: SocialMessage) =>
    m.fromUserId !== myUserId && !m.readAt && time(m.createdAt) > watermark
  const unread = messages.filter(isUnread)
  const firstUnreadId = unread[0]?.id ?? null

  useEffect(() => {
    coveredRef.current = covered
  }, [covered])

  // A different chat starts from scratch.
  useEffect(() => {
    positioned.current = false
    newestAtRef.current = ''
    setSeenThrough(0)
    setDividerId(null)
  }, [peerId])

  // First read of the thread: a chat always opens at its newest message (product owner, 2026-11-20), before
  // the first frame is painted, so it is never seen at the top first. The divider still goes above the oldest
  // unread message, for whoever scrolls up; it is drawn by the next render, which makes the list a line
  // longer, so the end is taken once more a frame later.
  useLayoutEffect(() => {
    if (!ready || !list || positioned.current) return
    setDividerId(firstUnreadId)
    newestAtRef.current = messages[messages.length - 1]?.createdAt ?? ''
    scrollToEnd(list)
    const frame = requestAnimationFrame(() => {
      scrollToEnd(list)
      positioned.current = true
    })
    return () => cancelAnimationFrame(frame)
    // Runs once per chat, when its first read arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, peerId, list])

  // Where the reader is, for the jump button and for following new messages.
  useEffect(() => {
    if (!list) return
    const onScroll = () => {
      const distance = distanceFromEnd(list)
      followsRef.current = distance < FOLLOW_DISTANCE
      setFollowsNewest(followsRef.current)
      setAwayFromEnd(distance > JUMP_BUTTON_DISTANCE)
    }
    onScroll()
    list.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      list.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [list])

  // A new message, or "typing", is followed only by a reader who was already at the end; their own message
  // always is. Anyone reading further up stays where they are and sees the count on the jump button instead.
  useEffect(() => {
    if (!positioned.current) return
    const last = messages[messages.length - 1]
    const grew = last !== undefined && last.createdAt > newestAtRef.current
    if (grew) newestAtRef.current = last.createdAt
    const mine = grew && last.fromUserId === myUserId
    if (mine || ((grew || peerTyping) && followsRef.current)) scrollToEnd(list, true)
  }, [messages, myUserId, peerTyping, list])

  // Seeing: an unread bubble of theirs counts once 60% of it is on screen, with the chat in front.
  useEffect(() => {
    if (!ready || unread.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!positioned.current || coveredRef.current || document.visibilityState !== 'visible') return
        let newest = 0
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < VISIBLE_FRACTION) continue
          newest = Math.max(newest, Number((entry.target as HTMLElement).dataset.unreadTime) || 0)
        }
        if (newest) setSeenThrough((current) => Math.max(current, newest))
      },
      { threshold: VISIBLE_FRACTION, rootMargin: `-${TOP_COVER_PX}px 0px -${BOTTOM_COVER_PX}px 0px` },
    )
    document.querySelectorAll<HTMLElement>('[data-unread-time]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
    // The observed bubbles change when the unread set does: its size and first id say so.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, unread.length, firstUnreadId, covered])

  // Tell the server how far this visit has read, a moment after the last bubble was seen.
  useEffect(() => {
    if (!seenThrough || seenThrough <= time(serverReadAt)) return
    const newest = messages.findLast(
      (m) => m.fromUserId !== myUserId && time(m.createdAt) <= seenThrough,
    )
    if (!newest) return
    window.clearTimeout(reportTimer.current)
    reportTimer.current = window.setTimeout(() => {
      markThreadRead(peerId, newest.id).catch(() => undefined) // the next sighting tries again
    }, REPORT_DELAY_MS)
    return () => window.clearTimeout(reportTimer.current)
    // `messages` is read for the id only; the watermark is what triggers a report.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seenThrough, serverReadAt, peerId, myUserId])

  const jump = useCallback(() => {
    if (firstUnreadId) landOn(list, firstUnreadId, true)
    else scrollToEnd(list, true)
  }, [firstUnreadId, list])

  return {
    /** The message the "unread messages" divider sits above, for this visit. */
    dividerId,
    isUnread,
    unreadCount: unread.length,
    /** Away from the end, or anywhere above it while unread messages wait below. */
    showJump: awayFromEnd || (unread.length > 0 && !followsNewest),
    jump,
  }
}
