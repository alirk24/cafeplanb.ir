import type { MediaUpload } from './api'

/**
 * Getting a photo or video ready to send in a chat.
 *
 * A photo is drawn again at most PHOTO_MAX_SIDE pixels on its longer side and saved as JPEG: a phone's 4–12 MB
 * picture becomes a few hundred kilobytes, and the copy carries none of the original's details (where and when
 * it was taken, the phone). A video is sent as it is, within the length and size the server takes (media.js).
 */

const PHOTO_MAX_SIDE = 1600
const PHOTO_QUALITY = 0.82
export const VIDEO_MAX_SECONDS = 60
export const VIDEO_MAX_BYTES = 30 * 1024 * 1024
/** A photo the browser cannot redraw (rare) still goes as it is when it is no bigger than the server takes. */
const PHOTO_MAX_BYTES = 8 * 1024 * 1024

const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm']

export class MediaRejected extends Error {}

export async function prepareMedia(file: File): Promise<MediaUpload> {
  const type = file.type.toLowerCase()
  if (VIDEO_TYPES.includes(type)) return prepareVideo(file)
  // iPhones hand over HEIC photos; Safari can draw them, and the redrawn copy is a JPEG the server takes. A GIF
  // would lose its movement as a JPEG, so it is not taken.
  if (type.startsWith('image/') && type !== 'image/gif') return preparePhoto(file)
  throw new MediaRejected('فقط عکس یا ویدیو (MP4 یا MOV) می‌شود فرستاد')
}

async function preparePhoto(file: File): Promise<MediaUpload> {
  let bitmap: ImageBitmap
  try {
    // from-image: a phone photo taken sideways is drawn the way it was meant to be seen.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size <= PHOTO_MAX_BYTES) {
      return { blob: file }
    }
    throw new MediaRejected('این عکس باز نشد؛ عکس دیگری را امتحان کن')
  }
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new MediaRejected('این عکس آماده نشد؛ دوباره امتحان کن')
  // A transparent PNG would turn black as a JPEG; it sits on white instead.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_QUALITY))
  if (!blob) throw new MediaRejected('این عکس آماده نشد؛ دوباره امتحان کن')
  return { blob, width, height }
}

async function prepareVideo(file: File): Promise<MediaUpload> {
  if (file.size > VIDEO_MAX_BYTES) {
    throw new MediaRejected(`ویدیو حداکثر ${VIDEO_MAX_BYTES / 1024 / 1024} مگابایت می‌تواند باشد`)
  }
  const info = await videoInfo(file)
  if (info && info.duration > VIDEO_MAX_SECONDS + 0.5) {
    throw new MediaRejected(`ویدیو حداکثر ${VIDEO_MAX_SECONDS} ثانیه می‌تواند باشد`)
  }
  return { blob: file, ...(info || {}) }
}

/** A video's size and length, read by the browser without playing it; null when it cannot tell. */
function videoInfo(file: File) {
  return new Promise<{ width: number; height: number; duration: number } | null>((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    const done = (value: { width: number; height: number; duration: number } | null) => {
      URL.revokeObjectURL(url)
      resolve(value)
    }
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () =>
      done({
        width: video.videoWidth,
        height: video.videoHeight,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
      })
    video.onerror = () => done(null)
    video.src = url
  })
}

/** "0:42" for a video's length. */
export function formatDuration(seconds: number | undefined) {
  const total = Math.max(0, Math.round(seconds || 0))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
