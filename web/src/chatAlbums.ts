import type { SocialMessage } from './types'
import { isSameDay } from './utils'

/**
 * Photos and videos sent one after another, shown as one album (product owner, 2026-11-21: "as in Belavo"). Each
 * item stays its own message on the server; an album is only a way of drawing neighbouring media messages. The
 * rules and the arrangement are Belavo's (ChatAlbums.swift, ChatAlbumLayout.swift):
 *
 * Two neighbours join only when both are a photo or video without a reply, they come from the same person on the
 * same day at most ALBUM_WINDOW_MS apart (measured from one item to the next, so ten photos on a slow connection
 * still join), and the "unread messages" line does not fall between them. An album holds at most ALBUM_MAX items.
 */

export const ALBUM_MAX = 10
const ALBUM_WINDOW_MS = 60_000

const canBeTile = (m: SocialMessage) => m.type === 'media' && Boolean(m.media) && !m.replyToId

function joins(previous: SocialMessage, next: SocialMessage) {
  if (!canBeTile(previous) || !canBeTile(next) || previous.fromUserId !== next.fromUserId) return false
  if (!isSameDay(previous.createdAt, next.createdAt)) return false
  return Math.abs(new Date(next.createdAt).getTime() - new Date(previous.createdAt).getTime()) <= ALBUM_WINDOW_MS
}

/** The chat's messages as rows: each row one message, or an album's items oldest first. */
export function albumRows(messages: SocialMessage[], dividerId: string | null) {
  const rows: SocialMessage[][] = []
  for (const message of messages) {
    const last = rows[rows.length - 1]
    const previous = last?.[last.length - 1]
    if (last && previous && last.length < ALBUM_MAX && message.id !== dividerId && joins(previous, message)) {
      last.push(message)
    } else {
      rows.push([message])
    }
  }
  return rows
}

/** Where an album's tiles go, as fractions of the album's width and height (so it scales with the screen). */
export type AlbumLayout = {
  tiles: { x: number; y: number; w: number; h: number }[]
  /** The album's width over its height. */
  aspect: number
}

// Belavo's album values, in its points: the width of a photo, the gap, and the limits on rows and the whole.
const WIDTH = 255
const GAP = 2
const MIN_ROW = 80
const MAX_ROW = 220
const MAX_HEIGHT = 420
const MIN_TILE = 60
const UNKNOWN_RATIO = 4 / 5
const WIDE = 1.2
const NARROWEST = 0.5
const WIDEST = 2
const LARGEST_ROW = 3
const LEADING_SHARE = 0.62

type Rect = { x: number; y: number; w: number; h: number }

const normalized = (ratio: number) =>
  Number.isFinite(ratio) && ratio > 0 ? Math.min(Math.max(ratio, NARROWEST), WIDEST) : UNKNOWN_RATIO
const isWide = (ratio: number) => ratio >= WIDE

/** Rows of three, with rows of two first when the count is not a multiple of three (5 = 2+3, 7 = 2+2+3). */
function rowCounts(count: number) {
  if (count <= LARGEST_ROW) return [count]
  const rows = Math.ceil(count / LARGEST_ROW)
  const shortRows = rows * LARGEST_ROW - count
  return Array.from({ length: rows }, (_, i) => (i < shortRows ? LARGEST_ROW - 1 : LARGEST_ROW))
}

/** The row's width shared in proportion to the pictures, no tile narrower than MIN_TILE. */
function widths(ratios: number[], available: number) {
  const floor = Math.min(MIN_TILE, available / ratios.length)
  const out = ratios.map(() => 0)
  const free = new Set(ratios.map((_, i) => i))
  let remaining = available
  for (let pass = 0; pass < ratios.length; pass++) {
    const total = [...free].reduce((sum, i) => sum + ratios[i], 0)
    const narrow = [...free].filter((i) => (remaining * ratios[i]) / total < floor)
    if (narrow.length === 0) {
      for (const i of free) out[i] = (remaining * ratios[i]) / total
      return out
    }
    for (const i of narrow) {
      out[i] = floor
      remaining -= floor
      free.delete(i)
    }
    if (free.size === 0) return out
  }
  return out
}

/** One row across the width, as tall as makes the pictures fill it (within the row limits). */
function row(ratios: number[], y: number): Rect[] {
  const available = WIDTH - GAP * (ratios.length - 1)
  const total = ratios.reduce((a, b) => a + b, 0)
  const h = Math.min(Math.max(available / total, MIN_ROW), MAX_ROW)
  let x = 0
  return widths(ratios, available).map((w) => {
    const rect = { x, y, w, h }
    x += w + GAP
    return rect
  })
}

function stacked(counts: number[], ratios: number[]) {
  const rows: Rect[][] = []
  let start = 0
  let y = 0
  for (const count of counts) {
    const frames = row(ratios.slice(start, start + count), y)
    rows.push(frames)
    y += (frames[0]?.h ?? 0) + GAP
    start += count
  }
  return rows
}

/** The first item tall on the leading side, the rest stacked beside it. */
function leadingColumn(ratios: number[]) {
  const rest = ratios.length - 1
  const leadingWidth = (WIDTH - GAP) * LEADING_SHARE
  const sideWidth = WIDTH - GAP - leadingWidth
  const least = MIN_ROW * rest + GAP * (rest - 1)
  const height = Math.min(Math.max(leadingWidth / ratios[0], least), MAX_HEIGHT)
  const sideHeight = (height - GAP * (rest - 1)) / rest
  const frames: Rect[] = [{ x: 0, y: 0, w: leadingWidth, h: height }]
  for (let i = 0; i < rest; i++) {
    frames.push({ x: leadingWidth + GAP, y: i * (sideHeight + GAP), w: sideWidth, h: sideHeight })
  }
  return { frames, height }
}

/** The rows as one; taller than allowed, every row shrinks by the same share. */
function fitted(rows: Rect[][]) {
  const gaps = GAP * (rows.length - 1)
  const heights = rows.map((r) => r[0]?.h ?? 0)
  const total = heights.reduce((a, b) => a + b, 0) + gaps
  const scale = total > MAX_HEIGHT ? (MAX_HEIGHT - gaps) / (total - gaps) : 1
  const frames: Rect[] = []
  let y = 0
  rows.forEach((r, i) => {
    const h = heights[i] * scale
    for (const f of r) frames.push({ x: f.x, y, w: f.w, h })
    y += h + GAP
  })
  return { frames, height: y - GAP }
}

/**
 * Two items side by side, or one above the other when both are wide. Three and four: a wide first item across
 * the top with the rest in a row under it, otherwise the first tall on the leading side and the rest beside it.
 * Five to ten fill rows of two and three. Pictures are cropped to their tiles; the viewer shows them whole.
 */
export function albumLayout(rawRatios: number[]): AlbumLayout {
  const ratios = rawRatios.map(normalized)
  let result: { frames: Rect[]; height: number }
  if (ratios.length === 2 && ratios.every(isWide)) result = fitted(stacked([1, 1], ratios))
  else if (ratios.length === 3 || ratios.length === 4) {
    result = isWide(ratios[0])
      ? fitted(stacked([1, ratios.length - 1], ratios))
      : leadingColumn(ratios)
  } else result = fitted(stacked(rowCounts(ratios.length), ratios))
  const { frames, height } = result
  return {
    tiles: frames.map((f) => ({ x: f.x / WIDTH, y: f.y / height, w: f.w / WIDTH, h: f.h / height })),
    aspect: WIDTH / height,
  }
}
