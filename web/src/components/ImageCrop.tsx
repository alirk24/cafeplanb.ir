import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'

/**
 * Cropping a photo before it is used (product owner, 2026-11-21), over the whole screen:
 *
 * - `circle` (a profile photo): the photo moves and zooms under a fixed round frame; a drag moves it, two fingers
 *   (or the slider, or the mouse wheel) zoom. What is inside the circle becomes a square of CIRCLE_SIDE pixels.
 * - `square` (a menu item's photo, product owner 2026-11-22): the same, under a square frame; the result is a square of
 *   SQUARE_SIDE pixels.
 * - `free` (a photo sent alone in a chat): a box over the whole photo; drag its corners to resize it, inside it
 *   to move it. What is inside is kept at the photo's own resolution (the chat shrinks it afterwards).
 *
 * The result is a JPEG; redrawing also leaves out the original's details (location, time, phone).
 */

const CIRCLE_SIDE = 512
const SQUARE_SIDE = 800
const MAX_ZOOM = 4
const MIN_BOX = 48
const FRAME_PAD = 24

type Props = {
  file: File
  mode: 'circle' | 'square' | 'free'
  /** The confirm button's words ("تایید", "ارسال"). */
  confirmLabel: string
  onDone: (cropped: File) => void
  onCancel: () => void
}

type Box = { x: number; y: number; w: number; h: number }

export default function ImageCrop({ file, mode, confirmLabel, onDone, onCancel }: Props) {
  const area = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState('')
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [error, setError] = useState('')
  const [size, setSize] = useState({ w: 0, h: 0 })
  // circle: zoom (1 = the photo just covers the circle) and the photo's offset from the circle's centre (px)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  // free: the box, in screen pixels relative to the shown photo's top-left corner
  const [box, setBox] = useState<Box | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ kind: string; start: { x: number; y: number }; box?: Box; offset?: { x: number; y: number }; pinch?: number; zoom?: number } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    let live = true
    createImageBitmap(file, { imageOrientation: 'from-image' }).then(
      (b) => (live ? setBitmap(b) : b.close()),
      () => live && setError('این عکس باز نشد؛ عکس دیگری را امتحان کن'),
    )
    return () => {
      live = false
      URL.revokeObjectURL(objectUrl)
    }
  }, [file])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // circle and square: the photo moves and zooms under a fixed frame.
  const framed = mode !== 'free'
  const W = bitmap?.width || 0
  const H = bitmap?.height || 0
  const ready = W > 0 && size.w > 0

  // —— framed geometry (circle, square) ——
  const D = Math.max(80, Math.min(size.w, size.h) - FRAME_PAD * 2)
  const baseScale = ready ? Math.max(D / W, D / H) : 1
  const scale = baseScale * zoom
  const clampOffset = (o: { x: number; y: number }, s = scale) => {
    const mx = Math.max(0, (W * s - D) / 2)
    const my = Math.max(0, (H * s - D) / 2)
    return { x: Math.min(mx, Math.max(-mx, o.x)), y: Math.min(my, Math.max(-my, o.y)) }
  }

  // —— free geometry: the photo fitted inside the area ——
  const fit = ready ? Math.min((size.w - FRAME_PAD * 2) / W, (size.h - FRAME_PAD * 2) / H) : 1
  const shown = { w: W * fit, h: H * fit, left: (size.w - W * fit) / 2, top: (size.h - H * fit) / 2 }
  useEffect(() => {
    if (mode === 'free' && ready) setBox({ x: 0, y: 0, w: shown.w, h: shown.h })
    // Only when the photo or the room for it changes: the whole photo to start with.
  }, [mode, ready, shown.w, shown.h])

  function setZoomTo(next: number) {
    const z = Math.min(MAX_ZOOM, Math.max(1, next))
    setZoom(z)
    setOffset((o) => clampOffset(o, baseScale * z))
  }

  const point = (e: ReactPointerEvent) => ({ x: e.clientX, y: e.clientY })
  const distance = () => {
    const [a, b] = [...pointers.current.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }

  function onDown(e: ReactPointerEvent<HTMLElement>, kind: string) {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, point(e))
    if (framed && pointers.current.size === 2) {
      gesture.current = { kind: 'pinch', start: point(e), pinch: distance(), zoom, offset }
      return
    }
    gesture.current = { kind, start: point(e), box: box || undefined, offset }
  }

  function onMove(e: ReactPointerEvent<HTMLElement>) {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, point(e))
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch' && g.pinch && g.zoom) {
      setZoomTo((g.zoom * distance()) / g.pinch)
      return
    }
    const dx = e.clientX - g.start.x
    const dy = e.clientY - g.start.y
    if (framed && g.offset) {
      setOffset(clampOffset({ x: g.offset.x + dx, y: g.offset.y + dy }))
      return
    }
    const b = g.box
    if (!b) return
    let { x, y, w, h } = b
    if (g.kind === 'move') {
      x = Math.min(shown.w - w, Math.max(0, x + dx))
      y = Math.min(shown.h - h, Math.max(0, y + dy))
    } else {
      // A corner: its two sides follow the finger; the opposite corner stays.
      if (g.kind.includes('l')) {
        const nx = Math.min(x + w - MIN_BOX, Math.max(0, x + dx))
        w += x - nx
        x = nx
      }
      if (g.kind.includes('r')) w = Math.min(shown.w - x, Math.max(MIN_BOX, w + dx))
      if (g.kind.includes('t')) {
        const ny = Math.min(y + h - MIN_BOX, Math.max(0, y + dy))
        h += y - ny
        y = ny
      }
      if (g.kind.includes('b')) h = Math.min(shown.h - y, Math.max(MIN_BOX, h + dy))
    }
    setBox({ x, y, w, h })
  }

  function onUp(e: ReactPointerEvent<HTMLElement>) {
    pointers.current.delete(e.pointerId)
    gesture.current = null
  }

  async function confirm() {
    if (!bitmap || busy) return
    setBusy(true)
    const canvas = document.createElement('canvas')
    let sx: number, sy: number, sw: number, sh: number
    if (framed) {
      sw = sh = D / scale
      sx = W / 2 - offset.x / scale - sw / 2
      sy = H / 2 - offset.y / scale - sh / 2
      canvas.width = canvas.height = Math.min(mode === 'circle' ? CIRCLE_SIDE : SQUARE_SIDE, Math.round(sw))
    } else {
      const b = box || { x: 0, y: 0, w: shown.w, h: shown.h }
      sx = b.x / fit
      sy = b.y / fit
      sw = b.w / fit
      sh = b.h / fit
      canvas.width = Math.max(1, Math.round(sw))
      canvas.height = Math.max(1, Math.round(sh))
    }
    const context = canvas.getContext('2d')
    if (!context) {
      setBusy(false)
      setError('این عکس آماده نشد؛ دوباره امتحان کن')
      return
    }
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    setBusy(false)
    if (!blob) {
      setError('این عکس آماده نشد؛ دوباره امتحان کن')
      return
    }
    onDone(new File([blob], 'photo.jpg', { type: 'image/jpeg' }))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return createPortal(
    <div className="image-crop" role="dialog" aria-modal="true" aria-label="برش عکس">
      <header className="image-crop-bar">
        <button type="button" className="image-crop-text" onClick={onCancel}>
          انصراف
        </button>
        <strong>{mode === 'circle' ? 'عکس پروفایل' : mode === 'square' ? 'عکس آیتم منو' : 'برش عکس'}</strong>
        <button type="button" className="image-crop-text strong" disabled={!ready || busy} onClick={confirm}>
          {busy ? '…' : confirmLabel}
        </button>
      </header>

      <div
        ref={area}
        className="image-crop-area"
        onWheel={(e) => framed && setZoomTo(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
      >
        {error && <p className="image-crop-error">{error}</p>}
        {ready && url && framed && (
          <div
            className="image-crop-stage"
            onPointerDown={(e) => onDown(e, 'pan')}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <img
              src={url}
              alt=""
              draggable={false}
              style={{
                width: W * scale,
                height: H * scale,
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
              }}
            />
            {/* The frame: clear inside, the rest dimmed. */}
            <span className={`image-crop-circle${mode === 'square' ? ' square' : ''}`} style={{ width: D, height: D }} aria-hidden />
          </div>
        )}
        {ready && url && mode === 'free' && box && (
          <div className="image-crop-free" style={{ left: shown.left, top: shown.top, width: shown.w, height: shown.h }}>
            <img src={url} alt="" draggable={false} />
            <div
              className="image-crop-box"
              style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
              onPointerDown={(e) => onDown(e, 'move')}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <i className="grid" aria-hidden />
              {['tl', 'tr', 'bl', 'br'].map((corner) => (
                <span
                  key={corner}
                  className={`image-crop-handle ${corner}`}
                  onPointerDown={(e) => onDown(e, corner)}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={onUp}
                  aria-hidden
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {framed && (
        <footer className="image-crop-foot">
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            aria-label="بزرگ‌نمایی"
            onChange={(e) => setZoomTo(Number(e.target.value))}
          />
        </footer>
      )}
      {mode === 'free' && (
        <footer className="image-crop-foot">
          <button
            type="button"
            className="image-crop-text"
            disabled={!ready}
            onClick={() => setBox({ x: 0, y: 0, w: shown.w, h: shown.h })}
          >
            کل عکس
          </button>
        </footer>
      )}
    </div>,
    document.body,
  )
}
