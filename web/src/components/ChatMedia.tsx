import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { fetchMediaUrl } from '../api'
import { formatDuration } from '../chatMedia'
import type { ChatMedia } from '../types'
import { useNearScreen } from '../usePaging'

/** A photo or video's shape in its bubble: as sent, kept between very tall and very wide. */
function aspectOf(media: ChatMedia) {
  const ratio = media.width && media.height ? media.width / media.height : 4 / 3
  return Math.min(16 / 9, Math.max(9 / 16, ratio))
}

/** The file's address once fetched, or the reason it could not be; nothing is asked for while `wanted` is false. */
function useMediaUrl(id: string, wanted: boolean) {
  const [state, setState] = useState<{ id: string; url?: string; error?: string } | null>(null)
  useEffect(() => {
    if (!wanted) return
    let live = true
    fetchMediaUrl(id).then(
      (url) => live && setState({ id, url }),
      (e: unknown) => live && setState({ id, error: e instanceof Error ? e.message : 'بارگیری ناموفق بود' }),
    )
    return () => {
      live = false
    }
  }, [id, wanted])
  return state?.id === id ? state : null
}

/**
 * A photo or video inside its chat bubble. A photo loads when it comes near the screen. A video is not fetched
 * until it is opened (it can be tens of megabytes): its bubble is a dark tile with a play mark and its length.
 */
export function MediaContent({ media, onOpen }: { media: ChatMedia; onOpen: () => void }) {
  const [near, setNear] = useState(false)
  const watch = useNearScreen(near ? null : () => setNear(true), media.id)
  const isVideo = media.kind === 'video'
  const loaded = useMediaUrl(media.id, near && !isVideo)
  const style = { '--media-aspect': aspectOf(media) } as CSSProperties

  return (
    <button
      ref={watch}
      type="button"
      className={`social-media${isVideo ? ' video' : ''}${loaded?.url ? ' loaded' : ''}`}
      style={style}
      aria-label={isVideo ? `ویدیو، ${formatDuration(media.duration)}؛ برای پخش بزن` : 'عکس؛ برای دیدن بزن'}
      onClick={(e) => {
        // The bubble's own tap likes the message; a tap on the photo opens it instead.
        e.stopPropagation()
        onOpen()
      }}
    >
      {!isVideo && loaded?.url && <img src={loaded.url} alt="" draggable={false} />}
      {!isVideo && loaded?.error && <span className="social-media-note">{loaded.error}</span>}
      {isVideo && (
        <>
          <span className="social-media-play" aria-hidden>
            <svg viewBox="0 0 24 24">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
          </span>
          {media.duration ? <span className="social-media-duration">{formatDuration(media.duration)}</span> : null}
        </>
      )}
    </button>
  )
}

/**
 * One item of an album: its picture cropped to the tile, a play mark and length on a video, and its reactions on
 * the corner. A tap opens the album's viewer on it; holding it opens that item's own menu (each tile is its own
 * message), as in Belavo.
 */
export function MediaTile({
  id,
  media,
  position,
  count,
  unreadTime,
  style,
  reactions,
  holdProps,
  onOpen,
}: {
  id: string
  media: ChatMedia
  position: number
  count: number
  unreadTime?: number
  style: CSSProperties
  reactions: string[]
  holdProps: Record<string, unknown>
  onOpen: () => void
}) {
  const [near, setNear] = useState(false)
  const watch = useNearScreen(near ? null : () => setNear(true), media.id)
  const isVideo = media.kind === 'video'
  const loaded = useMediaUrl(media.id, near && !isVideo)
  const what = isVideo ? `ویدیو ${formatDuration(media.duration)}` : 'عکس'
  return (
    <button
      ref={watch}
      id={id}
      data-unread-time={unreadTime}
      type="button"
      className={`social-album-tile${isVideo ? ' video' : ''}${loaded?.url ? ' loaded' : ''}`}
      style={style}
      aria-label={`${what}، ${position.toLocaleString('fa-IR')} از ${count.toLocaleString('fa-IR')}`}
      {...holdProps}
      onClick={(e) => {
        e.stopPropagation()
        onOpen()
      }}
    >
      {!isVideo && loaded?.url && <img src={loaded.url} alt="" draggable={false} />}
      {isVideo && (
        <>
          <span className="social-media-play" aria-hidden>
            <svg viewBox="0 0 24 24">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
          </span>
          {media.duration ? <span className="social-media-duration">{formatDuration(media.duration)}</span> : null}
        </>
      )}
      {reactions.length > 0 && (
        <span className="social-album-reactions" aria-hidden>
          {reactions.join('')}
        </span>
      )}
    </button>
  )
}

/** The distance a finger must travel sideways for the viewer to move to the next or previous item. */
const SWIPE_PX = 50

/**
 * A photo or video over the whole screen; for an album, its items one at a time, moved through with the arrows,
 * a sideways swipe or the arrow keys. Closes with ×, a tap on the dark around it, or Escape.
 */
export function MediaViewer({ items, start, onClose }: { items: ChatMedia[]; start: number; onClose: () => void }) {
  const [index, setIndex] = useState(start)
  const media = items[Math.min(index, items.length - 1)]
  const loaded = useMediaUrl(media.id, true)
  const [touchX, setTouchX] = useState<number | null>(null)
  const many = items.length > 1
  // Right to left: the next item is to the left, as in the chat.
  const go = (step: number) => setIndex((i) => Math.min(items.length - 1, Math.max(0, i + step)))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') setIndex((i) => Math.min(items.length - 1, i + 1))
      if (e.key === 'ArrowRight') setIndex((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, items.length])

  return createPortal(
    <div
      className="media-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={media.kind === 'video' ? 'ویدیو' : 'عکس'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onTouchStart={(e) => setTouchX(e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        const end = e.changedTouches[0]?.clientX
        if (touchX === null || end === undefined || !many) return
        const moved = end - touchX
        // A swipe to the right brings the next item (it comes in from the left, in a right-to-left chat).
        if (moved > SWIPE_PX) go(1)
        else if (moved < -SWIPE_PX) go(-1)
        setTouchX(null)
      }}
    >
      <button type="button" className="media-viewer-close" aria-label="بستن" onClick={onClose}>
        <span aria-hidden>×</span>
      </button>
      {many && (
        <span className="media-viewer-count" aria-live="polite">
          {(index + 1).toLocaleString('fa-IR')} از {items.length.toLocaleString('fa-IR')}
        </span>
      )}
      {!loaded && (
        <div className="media-viewer-wait" role="status">
          <span className="media-viewer-spinner" aria-hidden />
          {media.kind === 'video' ? 'در حال بارگیری ویدیو…' : 'در حال بارگیری…'}
        </div>
      )}
      {loaded?.error && <p className="media-viewer-wait">{loaded.error}</p>}
      {loaded?.url &&
        (media.kind === 'video' ? (
          <video key={media.id} src={loaded.url} controls autoPlay playsInline />
        ) : (
          <img key={media.id} src={loaded.url} alt="" />
        ))}
      {many && index > 0 && (
        <button type="button" className="media-viewer-step prev" aria-label="قبلی" onClick={() => go(-1)}>
          <span aria-hidden>›</span>
        </button>
      )}
      {many && index < items.length - 1 && (
        <button type="button" className="media-viewer-step next" aria-label="بعدی" onClick={() => go(1)}>
          <span aria-hidden>‹</span>
        </button>
      )}
    </div>,
    document.body,
  )
}
