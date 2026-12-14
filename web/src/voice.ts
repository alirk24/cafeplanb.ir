import { useSyncExternalStore } from 'react'
import { fetchMediaUrl } from './api'

/**
 * Voice messages, as in Belavo (product owner, 2026-11-21: "exactly like Belavo"): the waveform's math
 * (VoiceWaveform.swift), the recorder's rules (VoiceRecorder.swift, VoiceMessages.swift) and one player for the
 * whole chat (VoiceMessageModel.swift).
 *
 * The microphone only opens on a secure page (HTTPS, or localhost while testing). On the café's plain-HTTP server
 * the browser refuses it, and the mic says so instead of recording.
 */

export const VOICE_MAX_SECONDS = 120
export const VOICE_MIN_SECONDS = 1
const VOICE_MAX_BYTES = 10 * 1024 * 1024
/** How often the microphone's loudness is read while recording. */
const TICK_MS = 60

// —— The waveform (VoiceWaveform.swift) ——

/** Under this a bar is still a visible dot: silence is part of the note, not a hole in the drawing. */
export const FLOOR = 0.08
/** How many bars the live recording strip keeps (a scrolling window of recent sound). */
const LIVE_BAR_LIMIT = 46
/** How many bars a recording keeps (sent with it). */
export const STORED_BARS = 46

/** Scales to the loudest bar and bends with a cube root, so quiet speech still reads as a row of bars. */
function normalize(values: number[]) {
  const peak = Math.max(0, ...values)
  if (peak <= 0) return values.map(() => FLOOR)
  return values.map((v) => Math.min(1, Math.max(FLOOR, Math.cbrt(Math.max(0, v) / peak))))
}

/** Averages `samples` into `count` RMS buckets, then normalizes against the loudest. */
export function barsFrom(samples: number[], count: number) {
  if (count <= 0 || samples.length === 0) return []
  const stride = samples.length / count
  const buckets: number[] = []
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * stride)
    const end = Math.max(start + 1, Math.min(samples.length, Math.floor((i + 1) * stride)))
    if (start >= samples.length) {
      buckets.push(0)
      continue
    }
    let sum = 0
    for (let j = start; j < end; j++) sum += samples[j] * samples[j]
    buckets.push(Math.sqrt(sum / (end - start)))
  }
  return normalize(buckets)
}

/** Folds an already measured row to `count` without bending it again. */
export function resample(values: number[], count: number) {
  if (count <= 0 || values.length === 0) return []
  if (values.length === count) return values
  const stride = values.length / count
  return Array.from({ length: count }, (_, i) => {
    const start = Math.floor(i * stride)
    const end = Math.max(start + 1, Math.min(values.length, Math.floor((i + 1) * stride)))
    if (start >= values.length) return FLOOR
    const slice = values.slice(start, end)
    return Math.min(1, Math.max(FLOOR, slice.reduce((a, b) => a + b, 0) / slice.length))
  })
}

/** The resting shape before samples exist: not flat, and not random (it would reshuffle every redraw). */
export function placeholder(count: number) {
  return Array.from({ length: count }, (_, i) => 0.32 + 0.2 * Math.abs(Math.sin((i / Math.max(1, count - 1)) * Math.PI * 3)))
}

/** The live strip: only the recent window, normalized on its own so quiet passages keep moving. */
function liveBars(samples: number[]) {
  const window = samples.slice(-LIVE_BAR_LIMIT * 3)
  if (window.length === 0) return placeholder(8)
  return barsFrom(window, Math.min(LIVE_BAR_LIMIT, Math.max(1, Math.floor(window.length / 3))))
}

/** "0:42" */
export function formatClock(seconds: number) {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

// —— Recording (VoiceRecorder.swift) ——

export type VoiceDraft = { blob: Blob; duration: number; bars: number[] }

export class VoiceError extends Error {}

/** What the browser records in: MP4/AAC where it can (Safari, newer Chrome; every phone plays it), else WebM. */
function recordingType() {
  for (const type of ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(type)) return type
  }
  return ''
}

export function microphoneAvailable() {
  return window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined'
}

/**
 * Whether the browser has already answered the microphone question. Belavo asks on a press of its own and never
 * inside a recording press (the prompt would cancel the hold underneath it); this tells the mic which press it is.
 */
export async function microphoneSettled() {
  try {
    const state = await navigator.permissions.query({ name: 'microphone' as PermissionName })
    return state.state !== 'prompt'
  } catch {
    // No way to ask (older Safari): known only after the first time it was granted on this page.
    return granted
  }
}

let granted = false

/** Shows the browser's microphone question; true when a later press may record. */
export async function askForMicrophone() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    stream.getTracks().forEach((t) => t.stop())
    granted = true
    return true
  } catch {
    return false
  }
}

/**
 * One recording: the microphone, its loudness read every TICK_MS for the live strip, and the clip at the end.
 * `onTick` hears the elapsed seconds and the live bars; it stops itself at the two-minute limit (`onLimit`).
 */
export class VoiceRecorder {
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private context: AudioContext | null = null
  private timer = 0
  private chunks: Blob[] = []
  private samples: number[] = []
  private startedAt = 0
  private stopped: Promise<Blob> | null = null

  private readonly onTick: (elapsed: number, bars: number[]) => void
  private readonly onLimit: () => void

  constructor(onTick: (elapsed: number, bars: number[]) => void, onLimit: () => void) {
    this.onTick = onTick
    this.onLimit = onLimit
  }

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
    } catch {
      throw new VoiceError('برای ضبط پیام صوتی، دسترسی میکروفون را در تنظیمات مرورگر روشن کن')
    }
    granted = true
    const type = recordingType()
    this.recorder = new MediaRecorder(this.stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 64_000 })
    this.chunks = []
    this.recorder.ondataavailable = (e) => {
      if (e.data.size) this.chunks.push(e.data)
    }
    this.stopped = new Promise((resolve) => {
      if (this.recorder) this.recorder.onstop = () => resolve(new Blob(this.chunks, { type: this.recorder?.mimeType || type }))
    })
    // Loudness for the waveform, read from the same microphone.
    const Context = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    this.context = new Context()
    const analyser = this.context.createAnalyser()
    analyser.fftSize = 1024
    this.context.createMediaStreamSource(this.stream).connect(analyser)
    const buffer = new Float32Array(analyser.fftSize)
    this.recorder.start(250)
    this.startedAt = performance.now()
    this.samples = []
    this.timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buffer)
      let sum = 0
      for (const v of buffer) sum += v * v
      this.samples.push(Math.sqrt(sum / buffer.length))
      const elapsed = this.elapsed()
      this.onTick(elapsed, liveBars(this.samples))
      if (elapsed >= VOICE_MAX_SECONDS) this.onLimit()
    }, TICK_MS)
  }

  elapsed() {
    return this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0
  }

  /** Stops into a draft to send or review. Throws when it is under a second or could not be recorded. */
  async finish(): Promise<VoiceDraft> {
    const duration = Math.min(this.elapsed(), VOICE_MAX_SECONDS)
    const samples = this.samples
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    const blob = (await this.stopped) || new Blob()
    this.release()
    if (duration < VOICE_MIN_SECONDS || blob.size === 0 || blob.size > VOICE_MAX_BYTES) {
      throw new VoiceError('پیام صوتی باید بین یک ثانیه و دو دقیقه باشد')
    }
    return { blob, duration, bars: barsFrom(samples, Math.min(STORED_BARS, Math.max(8, samples.length))) }
  }

  /** Stops the microphone and throws the recording away. */
  cancel() {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    this.release()
  }

  private release() {
    window.clearInterval(this.timer)
    this.timer = 0
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.context?.close().catch(() => {})
    this.context = null
    this.startedAt = 0
  }
}

// —— Playing (VoiceMessageModel.swift): one clip at a time in the whole chat ——

/** The clip loaded (playing or paused), how far along it is, and which clip last failed to load, and why. */
type PlayerState = {
  id: string | null
  playing: boolean
  progress: number
  loading: boolean
  failed: string | null
  error: string
}

let state: PlayerState = { id: null, playing: false, progress: 0, loading: false, failed: null, error: '' }
const listeners = new Set<() => void>()
const audio = typeof Audio !== 'undefined' ? new Audio() : null
/** The loaded clip's length as sent with the message: a browser's WebM recording often carries none of its own. */
let length = 0

function set(next: Partial<PlayerState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

if (audio) {
  audio.preload = 'auto'
  audio.addEventListener('timeupdate', () => {
    if (length > 0) set({ progress: Math.min(1, audio.currentTime / length) })
  })
  audio.addEventListener('play', () => set({ playing: true }))
  audio.addEventListener('pause', () => set({ playing: false }))
  // At the end the playhead goes back to the start, as in Belavo.
  audio.addEventListener('ended', () => set({ playing: false, progress: 0, id: null }))
}

/** Plays a voice message, or pauses / resumes it when it is the one loaded; `from` (0–1) seeks first. */
export async function playVoice(id: string, duration: number, from?: number) {
  if (!audio) return
  if (state.id === id && from === undefined) {
    if (audio.paused) await audio.play().catch(() => {})
    else audio.pause()
    return
  }
  if (state.id !== id) {
    audio.pause()
    length = duration
    set({ id, playing: false, progress: from ?? 0, loading: true, failed: null, error: '' })
    try {
      audio.src = await fetchMediaUrl(id)
      // Another message may have been started while this one was loading.
      if (state.id !== id) return
      await new Promise<void>((resolve, reject) => {
        audio.onloadedmetadata = () => resolve()
        audio.onerror = () => reject(new Error('پخش نشد'))
      })
    } catch (e) {
      if (state.id === id) {
        set({ id: null, loading: false, failed: id, error: e instanceof Error ? e.message : 'پخش نشد' })
      }
      return
    }
    set({ loading: false })
  }
  if (from !== undefined) seekVoice(from)
  await audio.play().catch(() => set({ playing: false }))
}

/** Moves the playhead of the loaded clip (playing or paused); play stays as it was. */
export function seekVoice(fraction: number) {
  if (!audio || length <= 0) return
  audio.currentTime = Math.min(1, Math.max(0, fraction)) * length
  set({ progress: Math.min(1, Math.max(0, fraction)) })
}

/** Stops whatever plays (leaving the chat). */
export function stopVoice() {
  audio?.pause()
  set({ id: null, playing: false, progress: 0, loading: false })
}

export function useVoicePlayer() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}
