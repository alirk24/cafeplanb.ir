import { randomUUID } from 'crypto'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

/**
 * Photos and videos sent in chats. Each file sits in data/media under a random id, next to the database (so the
 * backup and the deploy's trial copy find it), and a chat message names it by that id. Only the two people in
 * the chat can fetch it (the route in index.js checks), and a file no message names any more is deleted.
 *
 * The browser shrinks a photo before sending it (which also drops its location and camera details); videos come
 * as they are, within VIDEO_MAX_BYTES. What a file is comes from its first bytes, never from its name or the
 * type the browser claims.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = process.env.PLANB_DATA_DIR || path.join(__dirname, '..', 'data')
export const MEDIA_DIR = path.join(DATA_DIR, 'media')

export const IMAGE_MAX_BYTES = 8 * 1024 * 1024
export const VIDEO_MAX_BYTES = 30 * 1024 * 1024
/** How long a video may be, in seconds; the browser checks before sending, the server trusts no longer value. */
export const VIDEO_MAX_SECONDS = 60
/** What one member may send in a day, so one account cannot fill the server's disk. */
const DAILY_BYTES_PER_MEMBER = 300 * 1024 * 1024

const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/webm': 'weba',
  'audio/ogg': 'ogg',
  // Documents (chat "file" messages): kept under one extension whatever they are; their type and name are in the
  // message, and they are only ever sent back as a download.
  'application/octet-stream': 'bin',
}

/** Documents a chat takes, by extension, with the type they are sent back as. Nothing that a browser would run. */
export const DOCUMENT_TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  pages: 'application/vnd.apple.pages',
  numbers: 'application/vnd.apple.numbers',
  key: 'application/vnd.apple.keynote',
  epub: 'application/epub+zip',
  psd: 'image/vnd.adobe.photoshop',
  ai: 'application/postscript',
  fig: 'application/octet-stream',
  sketch: 'application/octet-stream',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
}
export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024

/** A voice message: as Belavo's (VoiceMessages.swift), one second to two minutes, at most 10 MB. */
export const VOICE_MAX_BYTES = 10 * 1024 * 1024
export const VOICE_MAX_SECONDS = 120
export const VOICE_MIN_SECONDS = 1

/**
 * The type of a voice recording from its first bytes: what browsers record (Safari MP4/AAC, Chrome and Firefox
 * WebM or Ogg with Opus), or null.
 */
export function sniffVoice(buffer) {
  if (!buffer || buffer.length < 12) return null
  const ascii = (from, to) => buffer.toString('latin1', from, to)
  if (ascii(4, 8) === 'ftyp') return 'audio/mp4'
  if (buffer.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm'
  if (ascii(0, 4) === 'OggS') return 'audio/ogg'
  return null
}
const ID = /^[0-9a-f-]{36}$/

/** The type of a photo or video from its first bytes, or null when it is neither of the kinds taken. */
export function sniffMedia(buffer) {
  if (!buffer || buffer.length < 12) return null
  const ascii = (from, to) => buffer.toString('latin1', from, to)
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (buffer.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm'
  if (ascii(4, 8) === 'ftyp') return ascii(8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4'
  return null
}

export const kindOf = (mime) => (mime.startsWith('video/') ? 'video' : 'image')

const sentToday = new Map() // userId -> { day, bytes }

/** Whether `userId` may still send `bytes` today; counts them when so. Kept in memory: a restart forgives. */
export function mayStore(userId, bytes) {
  const day = new Date().toISOString().slice(0, 10)
  const seen = sentToday.get(userId)
  const used = seen?.day === day ? seen.bytes : 0
  if (used + bytes > DAILY_BYTES_PER_MEMBER) return false
  sentToday.set(userId, { day, bytes: used + bytes })
  return true
}

/** Writes the file and returns its id. */
export async function storeMedia(buffer, mime) {
  await fs.promises.mkdir(MEDIA_DIR, { recursive: true })
  const id = randomUUID()
  await fs.promises.writeFile(path.join(MEDIA_DIR, `${id}.${EXT[mime]}`), buffer, { flag: 'wx' })
  return id
}

/** Where the file of a media message is on disk, or null when the id is malformed or the file is gone. */
export function mediaPath(media) {
  if (!media || !ID.test(String(media.id))) return null
  // A document is stored as .bin whatever its type; photos, videos and voices by theirs.
  const ext = media.ext ? 'bin' : EXT[media.mime]
  if (!ext) return null
  const file = path.join(MEDIA_DIR, `${media.id}.${ext}`)
  return fs.existsSync(file) ? file : null
}

/** Every file id something still names: a chat message, a member's profile photo or a menu item's photo. */
/** Every media id something still shows (exported for the tests). */
export function namedIds(db) {
  const ids = new Set()
  // Members' profile photos and the menu's photos live in the same folder.
  for (const user of db.users || []) if (user.photo?.id) ids.add(user.photo.id)
  for (const item of db.menu || []) if (item.photo?.id) ids.add(item.photo.id)
  // The screenshots members sent for missions (missions.js), kept with the staff's decision.
  for (const s of db.missionSubmissions || []) if (s.photo?.id) ids.add(s.photo.id)
  // The receipts and bills attached to the café's expenses (the panel's هزینه‌ها).
  for (const e of db.expenses || []) if (e.photo?.id) ids.add(e.photo.id)
  for (const conv of db.conversations || []) {
    for (const m of conv.messages || []) {
      if (m.media?.id) ids.add(m.media.id)
      if (m.voice?.id) ids.add(m.voice.id)
      if (m.file?.id) ids.add(m.file.id)
    }
  }
  return ids
}

/**
 * Deletes the files of `ids` that no message names any more (after a message or a chat was deleted). Called
 * after the change is in the in-memory database, so a file is never removed while a message still shows it.
 */
export function dropUnnamedMedia(db, ids) {
  if (!ids.length) return
  const named = namedIds(db)
  for (const id of ids) {
    if (named.has(id) || !ID.test(id)) continue
    for (const ext of new Set(Object.values(EXT))) {
      fs.promises.rm(path.join(MEDIA_DIR, `${id}.${ext}`), { force: true }).catch(() => {})
    }
  }
}

/**
 * At start: deletes files no message names that are over an hour old (left by a member or chat removed some
 * other way, or by a send that failed after the file was written). Newer ones are left alone.
 */
export function sweepMedia(db) {
  let names
  try {
    names = fs.readdirSync(MEDIA_DIR)
  } catch {
    return 0
  }
  const named = namedIds(db)
  const hourAgo = Date.now() - 60 * 60 * 1000
  let removed = 0
  for (const name of names) {
    const id = name.split('.')[0]
    if (named.has(id)) continue
    const file = path.join(MEDIA_DIR, name)
    try {
      if (fs.statSync(file).mtimeMs > hourAgo) continue
      fs.rmSync(file, { force: true })
      removed += 1
    } catch (error) {
      console.error(`Media sweep could not remove ${name}: ${error.message}`)
    }
  }
  return removed
}
