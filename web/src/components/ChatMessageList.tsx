import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CSSProperties } from 'react'
import type { ChatMedia, SocialMessage } from '../types'
import { MediaContent, MediaViewer, MediaTile } from './ChatMedia'
import { albumLayout, albumRows } from '../chatAlbums'
import { VoiceMessage } from './VoiceMessage'
import { FileMessage } from './FileMessage'
import { useHold } from '../useHold'
import MessageMenu, { sameReaction, type MenuAction } from './MessageMenu'
import ReplySwipe from './ReplySwipe'
import { formatDate, formatDaySeparator, formatTime, isSameDay } from '../utils'

const CARD_STATUS: Record<string, string> = {
  new: 'جدید',
  read: 'دیده‌شده',
  pending: 'در انتظار',
  accepted: 'پذیرفته',
  declined: 'رد شده',
}

/** Messages (text or invite cards) from the same person on the same day, each within this long of the one before, form a group. */
const GROUP_GAP_MS = 5 * 60 * 1000
const REPLY_PREVIEW_CHARS = 80

type Props = {
  /** The chat messages read so far (games are not among them), oldest first. */
  messages: SocialMessage[]
  /** Messages further back than those, which some of them reply to. */
  replyTargets?: SocialMessage[]
  myUserId: string
  peerName: string
  busy: boolean
  /** The other person is typing right now. */
  peerTyping: boolean
  /** The message the "unread messages" divider sits above during this visit, if any. */
  dividerId: string | null
  /** One of the other person's messages that I have not read yet; the page watches these come on screen. */
  isUnread: (message: SocialMessage) => boolean
  /** How far the other person has read: covers my messages from before each one kept its own read time. */
  peerReadAt: string | null
  onReply: (message: SocialMessage) => void
  onEdit: (message: SocialMessage) => void
  onDelete: (message: SocialMessage) => void
  /** Reporting one of the other person's messages to the staff. */
  onReport?: (message: SocialMessage) => void
  /** Sets my reaction on a message, or removes it with `null`. */
  onReact: (message: SocialMessage, emoji: string | null) => void
  onRespondCard: (message: SocialMessage, status: 'accepted' | 'declined') => void
}

/** How long a reaction's landing animation and a lone emoji's play last, the longest of them. */
const EMOJI_PLAY_MS = 1100

/**
 * Which short play an emoji gets, as in Belavo: a heart beats, a laugh wobbles, a thumb bounces, and everything
 * else pops. Used when a reaction lands on a bubble and when a message is exactly one emoji.
 */
function emojiPlayKind(emoji: string) {
  const bare = emoji.replace(/\uFE0F/g, '')
  if (/[\u2764\u{1F493}-\u{1F49F}\u{1F9E1}\u{1FA75}-\u{1FA77}\u{1F90D}\u{1F90E}\u{1F5A4}]/u.test(bare)) return 'heartbeat'
  if (/[\u{1F602}\u{1F923}\u{1F606}\u{1F604}\u{1F601}]/u.test(bare)) return 'wobble'
  if (/[\u{1F44D}\u{1F44F}\u{1F64C}\u{1F4AA}]/u.test(bare)) return 'bounce'
  return 'pop'
}

/** Where the small copies thrown off a landing reaction fly to (em, from its centre). */
const BURST = [
  { x: -1.5, y: -1.3 },
  { x: 1.4, y: -1.5 },
  { x: -0.4, y: -2 },
  { x: 1.9, y: -0.5 },
]

/** A message of this many emoji or fewer, and nothing else, is drawn large and without a bubble. */
const BARE_EMOJI_MAX = 3
// One emoji as a person sees it: a pictograph with its modifiers and joined parts, a flag, or a keycap.
const EMOJI =
  /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?(?:\p{Emoji_Modifier})?)*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)$/u

/** How many emoji a message is made of when it is nothing but one to three emoji; otherwise 0. */
/**
 * Puts text on the clipboard. The clipboard API only exists on a secure page (https or localhost) and can
 * still be refused; then, and on the cafe's plain-http address, the old way is used: a hidden box holding the
 * text, selected and copied.
 */
function copyText(text: string) {
  const oldWay = () => {
    const box = document.createElement('textarea')
    box.value = text
    box.setAttribute('readonly', '')
    box.style.cssText = 'position:fixed;top:0;left:-200vw;opacity:0'
    document.body.append(box)
    box.select()
    try {
      document.execCommand('copy')
    } catch {
      // Nothing was copied; there is no other way on this page.
    }
    box.remove()
  }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).catch(oldWay)
  else oldWay()
}

/** Where the held day line sits, from the top of the screen: just under the chat's top row. Matches the CSS. */
const DAY_PIN_TOP_PX = 60

/** The reaction a tap on a message gives. */
const LIKE = '❤️'

export function bareEmojiCount(text: string | undefined) {
  const trimmed = (text || '').trim()
  if (!trimmed) return 0
  // Graphemes, so a family or a flag (several code points) counts as the one emoji it looks like.
  const parts = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed))
    .map((part) => part.segment)
    .filter((part) => part.trim() !== '')
  if (parts.length > BARE_EMOJI_MAX || !parts.every((part) => EMOJI.test(part))) return 0
  return parts.length
}

export function replyPreview(message: SocialMessage | undefined) {
  if (!message) return 'پیام حذف شده'
  if (message.type === 'card') return message.card?.title || 'کارت دعوت'
  if (message.type === 'media') return message.media?.kind === 'video' ? '🎬 ویدیو' : '📷 عکس'
  if (message.type === 'voice') return '🎤 پیام صوتی'
  if (message.type === 'file') return `📎 ${message.file?.name || 'فایل'}`
  const text = message.text || ''
  return text.length > REPLY_PREVIEW_CHARS ? `${text.slice(0, REPLY_PREVIEW_CHARS)}…` : text
}

function inSameGroup(a: SocialMessage | undefined, b: SocialMessage | undefined) {
  if (!a || !b) return false
  if (a.fromUserId !== b.fromUserId || !isSameDay(a.createdAt, b.createdAt)) return false
  return Math.abs(new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()) < GROUP_GAP_MS
}

/**
 * The messages of a chat: a line between days, then bubbles and invite cards in groups (close together, the
 * last one with the tail corner), and a "typing" bubble. The last item of a group carries, inside the bubble,
 * its time and, on my own, whether it was read. A card is coloured like its sender's bubbles and groups with
 * them. A message of one to three emoji has no bubble. Tapping a text bubble opens its menu (reactions above
 * it, actions below it); swiping its row (anywhere across the width) towards the middle
 * of the chat replies to it.
 */
export default function ChatMessageList({
  messages,
  replyTargets = [],
  myUserId,
  peerName,
  busy,
  peerTyping,
  dividerId,
  isUnread,
  peerReadAt,
  onReply,
  onEdit,
  onDelete,
  onReport,
  onReact,
  onRespondCard,
}: Props) {
  // The bubble whose menu (reactions and actions) is open, and the element the menu is placed around.
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null)
  const hold = useHold()
  // The photo or video open over the whole screen.
  // The album (or the one photo) it belongs to, and which of its items is showing.
  const [viewing, setViewing] = useState<{ items: ChatMedia[]; index: number } | null>(null)
  const closeViewer = useCallback(() => setViewing(null), [])

  // The day of the messages now at the top of the screen, held under the name capsule while the chat scrolls
  // (as Telegram does). It is the last day line that has gone up past that spot; while a day's own line is
  // still below it, nothing is held.
  const [pinnedDay, setPinnedDay] = useState<string | null>(null)
  useEffect(() => {
    let frame = 0
    const read = () => {
      frame = 0
      let label: string | null = null
      for (const line of document.querySelectorAll<HTMLElement>('.social-messages .social-day:not(.social-day-pinned)')) {
        if (line.getBoundingClientRect().top >= DAY_PIN_TOP_PX) break
        label = line.textContent
      }
      setPinnedDay(label)
    }
    // At most once a frame, however fast the scroll events come.
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [messages.length])
  const closeMenu = useCallback(() => setMenu(null), [])

  // Reactions that have just landed ("messageId:emoji"), so their chip plays once. Each message's reactions are
  // remembered from the last render; a difference is a landing. What was already there when the chat opened
  // does not play.
  const [landed, setLanded] = useState<Set<string>>(() => new Set())
  const knownReactions = useRef<Map<string, string> | null>(null)
  const playTimers = useRef(new Set<number>())
  useEffect(() => {
    const fresh: string[] = []
    const known = knownReactions.current
    const next = new Map<string, string>()
    for (const m of messages) {
      const now = JSON.stringify(m.reactions || {})
      next.set(m.id, now)
      const before = known?.get(m.id)
      if (known && before !== undefined && before !== now) {
        const was = JSON.parse(before) as Record<string, string>
        for (const [who, emoji] of Object.entries(m.reactions || {})) {
          if (was[who] !== emoji) fresh.push(`${m.id}:${emoji}`)
        }
      }
    }
    knownReactions.current = next
    if (fresh.length === 0) return
    setLanded((prev) => new Set([...prev, ...fresh]))
    // Each play ends on its own clock. The thread is re-read often, and tying this timer to the effect would
    // cancel it on the next read and leave the reaction playing forever; it is only dropped when the list goes.
    const timer = window.setTimeout(() => {
      playTimers.current.delete(timer)
      setLanded((prev) => new Set([...prev].filter((key) => !fresh.includes(key))))
    }, EMOJI_PLAY_MS)
    playTimers.current.add(timer)
  }, [messages])

  useEffect(() => {
    const timers = playTimers.current
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [])

  // A lone emoji plays once, when it is sent or arrives while the chat is open. The messages the chat opened
  // with are history and stay still, and so does a tap. The list mounts only once the thread has loaded.
  // Older pages read later are history too: anything not newer than the newest message at opening stays still.
  const [openedAt] = useState(() => messages[messages.length - 1]?.createdAt ?? '')
  const playsOnArrival = (m: SocialMessage) => m.createdAt > openedAt
  const byId = new Map([...replyTargets, ...messages].map((m) => [m.id, m]))
  const positions = new Map(messages.map((m, i) => [m.id, i]))
  // Whether the other person has read one of my messages: its own read time, or (for older messages) the point
  // they have read up to.
  const readByPeer = (m: SocialMessage) =>
    Boolean(m.readAt) || (peerReadAt !== null && new Date(m.createdAt) <= new Date(peerReadAt))
  // The ticks beside the time on my newest message of a group: one for sent, two orange ones for read.
  // Inside the bubble, on its last line: "edited", then on the last item of a group the read state (mine only,
  // first) and the time.
  const meta = (m: SocialMessage, mine: boolean, endsGroup: boolean) =>
    (endsGroup || m.editedAt) && (
      <span className="social-bubble-meta">
        {m.editedAt && <span>ویرایش‌شده</span>}
        {endsGroup && mine && ticks(m)}
        {endsGroup && <span>{formatTime(m.createdAt)}</span>}
      </span>
    )
  const ticks = (m: SocialMessage) => {
    const read = readByPeer(m)
    return (
      <span
        className={`social-read-ticks${read ? ' read' : ''}`}
        role="img"
        aria-label={read ? 'خوانده شد' : 'ارسال شد'}
      >
        {read ? '✓✓' : '✓'}
      </span>
    )
  }

  function jumpTo(messageId: string) {
    document.getElementById(`msg-${messageId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  return (
    <div className="social-messages">
      {pinnedDay && (
        <div className="social-day social-day-pinned" aria-hidden>
          <span>{pinnedDay}</span>
        </div>
      )}
      {albumRows(messages, dividerId).map((row) => {
        // A row is one message, or an album: photos and videos sent one after another (chatAlbums.ts).
        const msg = row[0]
        const index = positions.get(msg.id) ?? 0
        const mine = msg.fromUserId === myUserId
        const previous = messages[index - 1]
        const next = messages[index + row.length]
        const newDay = !previous || !isSameDay(previous.createdAt, msg.createdAt)
        const daySeparator = (
          <>
            {newDay && (
              <div className="social-day" role="separator">
                <span>{formatDaySeparator(msg.createdAt)}</span>
              </div>
            )}
            {msg.id === dividerId && (
              <div className="social-unread-divider" role="separator">
                <span>پیام‌های خوانده‌نشده</span>
              </div>
            )}
          </>
        )
        // Marks one of their unread messages for the page's "has it been on screen" watcher.
        const unreadTime = isUnread(msg) ? new Date(msg.createdAt).getTime() : undefined

        const startsGroup = newDay || msg.id === dividerId || !inSameGroup(previous, msg)
        const endsGroup = !inSameGroup(row[row.length - 1], next)

        if (row.length > 1) {
          const last = row[row.length - 1]
          const layout = albumLayout(row.map((m) => (m.media?.width && m.media.height ? m.media.width / m.media.height : 0)))
          const items = row.map((m) => m.media).filter((m): m is ChatMedia => Boolean(m))
          const open = menu ? row.find((m) => m.id === menu.id) : undefined
          return (
            <div key={msg.id} className={`social-row${startsGroup ? ' group-start' : ''}`}>
              {daySeparator}
              {/* A swipe on the album answers its first item, as in Belavo. */}
              <ReplySwipe mine={mine} onReply={() => onReply(msg)}>
                <div className={`social-album-wrap${mine ? ' mine' : ''}`}>
                  <div
                    className={`social-album${mine ? ' mine' : ''}`}
                    style={{ '--album-aspect': layout.aspect } as CSSProperties}
                    role="group"
                    aria-label={`${row.length.toLocaleString('fa-IR')} عکس و ویدیو از ${mine ? 'تو' : peerName}`}
                  >
                    {row.map((item, i) => {
                      const tile = layout.tiles[i]
                      const itemReactions = [...new Set(Object.values(item.reactions || {}))]
                      return (
                        <MediaTile
                          key={item.id}
                          id={`msg-${item.id}`}
                          media={item.media as ChatMedia}
                          position={i + 1}
                          count={row.length}
                          unreadTime={isUnread(item) ? new Date(item.createdAt).getTime() : undefined}
                          style={{
                            insetInlineStart: `${tile.x * 100}%`,
                            top: `${tile.y * 100}%`,
                            width: `${tile.w * 100}%`,
                            height: `${tile.h * 100}%`,
                          }}
                          reactions={itemReactions}
                          holdProps={hold.handlers((el) => setMenu({ id: item.id, anchor: el }))}
                          onOpen={() => {
                            if (hold.wasHeld()) return
                            setViewing({ items, index: i })
                          }}
                        />
                      )
                    })}
                  </div>
                  {endsGroup && (
                    <span className="social-bubble-meta social-album-meta">
                      {mine && ticks(last)}
                      <span>{formatTime(last.createdAt)}</span>
                    </span>
                  )}
                </div>
              </ReplySwipe>
              {open && menu && (
                <MessageMenu
                  anchor={menu.anchor}
                  mine={open.fromUserId === myUserId}
                  myReaction={open.reactions?.[myUserId]}
                  onReact={(value) => onReact(open, value)}
                  actions={[
                    { label: 'پاسخ', run: () => onReply(open) },
                    ...(open.fromUserId !== myUserId && onReport ? [{ label: 'گزارش', run: () => onReport(open) }] : []),
                    ...(open.fromUserId === myUserId
                      ? [{ label: 'حذف', destructive: true, disabled: busy, run: () => onDelete(open) }]
                      : []),
                  ]}
                  onClose={closeMenu}
                />
              )}
            </div>
          )
        }

        if (msg.type === 'card' && msg.card) {
          const pending =
            !mine &&
            (msg.card.status === 'pending' || msg.card.status === 'new' || msg.card.status === 'read')
          return (
            <div key={msg.id} className={`social-row${startsGroup ? ' group-start' : ''}`}>
              {daySeparator}
              <div className={`social-slot card${mine ? ' mine' : ''}`}>
                <article
                  id={`msg-${msg.id}`}
                  data-unread-time={unreadTime}
                  className={`social-card-msg${mine ? ' mine' : ''}${endsGroup ? ' group-end' : ''}`}
                >
                  <header>
                    <strong>{msg.card.title}</strong>
                    <span>{CARD_STATUS[msg.card.status || ''] || msg.card.status}</span>
                  </header>
                  {msg.card.message && <p>{msg.card.message}</p>}
                  {msg.card.kind === 'project_invite' && msg.card.meetAt && (
                    <div className="meeting-reserve">روز ملاقات: {formatDate(msg.card.meetAt)}</div>
                  )}
                  {pending && (
                    <div className="proposal-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => onRespondCard(msg, 'accepted')}
                      >
                        قبول
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => onRespondCard(msg, 'declined')}
                      >
                        رد
                      </button>
                    </div>
                  )}
                  {msg.card.kind !== 'collab_proposal' && (
                    <Link to="/projects" className="social-card-link">
                      مشاهده پروژه‌ها
                    </Link>
                  )}
                  {meta(msg, mine, endsGroup)}
                </article>
              </div>
            </div>
          )
        }

        const active = menu?.id === msg.id
        // One to three emoji and nothing else: no bubble, drawn large (the fewer, the larger).
        const emoji = msg.replyToId ? 0 : bareEmojiCount(msg.text)
        const repliedTo = msg.replyToId ? byId.get(msg.replyToId) : undefined
        // Reactions, grouped by emoji in the order they are offered; mine is marked and can be tapped off.
        const myReaction = msg.reactions?.[myUserId]
        const reacted = Object.values(msg.reactions || {})
        const chips = [...new Set(reacted)].map((value) => ({
          emoji: value,
          count: reacted.filter((r) => sameReaction(r, value)).length,
          mine: sameReaction(myReaction, value),
        }))
        const actions: MenuAction[] = [
          { label: 'پاسخ', run: () => onReply(msg) },
          // Text cannot be selected on a bubble (a hold opens this menu instead), so copying is offered here.
          ...(msg.text ? [{ label: 'کپی متن', run: () => copyText(msg.text || '') }] : []),
          ...(!mine && onReport ? [{ label: 'گزارش', run: () => onReport(msg) }] : []),
          ...(mine
            ? [
                ...(msg.type === 'media' || msg.type === 'voice' || msg.type === 'file'
                  ? []
                  : [{ label: 'ویرایش', disabled: busy, run: () => onEdit(msg) }]),
                { label: 'حذف', destructive: true, disabled: busy, run: () => onDelete(msg) },
              ]
            : []),
        ]
        return (
          <div key={msg.id} className={`social-row${startsGroup ? ' group-start' : ''}`}>
            {daySeparator}
            <ReplySwipe mine={mine} onReply={() => onReply(msg)}>
              <div
                id={`msg-${msg.id}`}
                data-unread-time={unreadTime}
                className={`social-bubble${mine ? ' mine' : ''}${endsGroup ? ' group-end' : ''}${chips.length ? ' has-reactions' : ''}${emoji ? ` bare-emoji emoji-${emoji}` : ''}${msg.media ? ' media' : ''}${msg.voice ? ' voice' : ''}${msg.file ? ' file' : ''}`}
                role="button"
                tabIndex={0}
                aria-haspopup="dialog"
                aria-expanded={active}
                // Holding a message (or right-clicking it) opens its reactions and options. A tap likes it, or
                // takes the like back; nobody likes their own message, so a tap on mine does nothing.
                {...hold.handlers((bubble) => setMenu({ id: msg.id, anchor: bubble }))}
                onClick={() => {
                  if (hold.wasHeld() || mine) return
                  onReact(msg, sameReaction(myReaction, LIKE) ? null : LIKE)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setMenu(active ? null : { id: msg.id, anchor: e.currentTarget })
                  }
                }}
              >
                {msg.replyToId && (
                  <button
                    type="button"
                    className="social-quote"
                    onClick={(e) => {
                      e.stopPropagation()
                      if (repliedTo) jumpTo(repliedTo.id)
                    }}
                  >
                    <strong>
                      {repliedTo ? (repliedTo.fromUserId === myUserId ? 'تو' : peerName) : ''}
                    </strong>
                    <span>{replyPreview(repliedTo)}</span>
                  </button>
                )}
                {msg.file ? (
                  <FileMessage file={msg.file} />
                ) : msg.voice ? (
                  <VoiceMessage voice={msg.voice} />
                ) : msg.media ? (
                  <MediaContent
                    media={msg.media}
                    onOpen={() => {
                      // A hold opens the menu instead; a tap shows it whole rather than liking it.
                      if (hold.wasHeld()) return
                      if (msg.media) setViewing({ items: [msg.media], index: 0 })
                    }}
                  />
                ) : emoji === 1 ? (
                  <p className={playsOnArrival(msg) ? `emoji-play ${emojiPlayKind(msg.text || '')}` : undefined}>
                    {msg.text}
                  </p>
                ) : (
                  <p>{msg.text}</p>
                )}
                {meta(msg, mine, endsGroup)}
                {/* Reactions sit on the bubble's bottom edge, at the corner away from its tail: just the emoji. */}
                {chips.length > 0 && (
                  <span className="social-reactions">
                    {chips.map((chip) => (
                      <button
                        key={chip.emoji}
                        type="button"
                        className={chip.mine ? 'mine' : ''}
                        aria-label={
                          chip.mine ? `واکنش تو ${chip.emoji}؛ برای برداشتن بزن` : `واکنش ${peerName} ${chip.emoji}`
                        }
                        onClick={(e) => {
                          // Tapping my own reaction takes it off; anyone else's just opens the menu as usual.
                          if (!chip.mine) return
                          e.stopPropagation()
                          onReact(msg, null)
                        }}
                      >
                        <span
                          className={
                            landed.has(`${msg.id}:${chip.emoji}`) ? `emoji-play ${emojiPlayKind(chip.emoji)}` : undefined
                          }
                        >
                          {chip.emoji}
                        </span>
                        {chip.count > 1 && <small>{chip.count.toLocaleString('fa-IR')}</small>}
                        {/* A landing reaction throws off a few small copies of itself. */}
                        {landed.has(`${msg.id}:${chip.emoji}`) && (
                          <span className="reaction-burst" aria-hidden>
                            {BURST.map((to, i) => (
                              <i key={i} style={{ '--to-x': `${to.x}em`, '--to-y': `${to.y}em` } as CSSProperties}>
                                {chip.emoji}
                              </i>
                            ))}
                          </span>
                        )}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            </ReplySwipe>
            {active && menu && (
              <MessageMenu
                anchor={menu.anchor}
                mine={mine}
                myReaction={myReaction}
                onReact={(value) => onReact(msg, value)}
                actions={actions}
                onClose={closeMenu}
              />
            )}
          </div>
        )
      })}
      {viewing && <MediaViewer items={viewing.items} start={viewing.index} onClose={closeViewer} />}
      {peerTyping && (
        <div className="social-row group-start">
          <div className="social-bubble group-end social-typing" role="status" aria-label={`${peerName} در حال نوشتن است`}>
            <i />
            <i />
            <i />
          </div>
        </div>
      )}
    </div>
  )
}
