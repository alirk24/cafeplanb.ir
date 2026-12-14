import { useEffect, useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'
import {
  VOICE_MAX_SECONDS,
  VoiceError,
  VoiceRecorder,
  askForMicrophone,
  formatClock,
  microphoneAvailable,
  microphoneSettled,
  stopVoice,
  type VoiceDraft,
} from '../voice'
import { WaveBars } from './VoiceMessage'

/**
 * Hold-to-record, as in Belavo (VoiceHoldSession.swift, VoiceComposer.swift):
 *
 * - Hold the mic and speak; let go to send. Slide towards the message box (left) past CANCEL_PX to arm the
 *   cancel, and let go to throw it away. Slide up past LOCK_PX to lock it hands-free.
 * - Only sliding up locks it (product owner, 2026-11-21: "don't lock until I slide it up"; Belavo also locks on a
 *   tap). A tap shorter than TAP_S throws the take away and says to hold. Locked: Stop opens the review, the bin
 *   throws it away.
 * - Review: the waveform and the length; Send, or the bin.
 * - At two minutes a held recording is sent, a locked one goes to review.
 * - The browser's microphone question is asked on a press of its own, never inside a recording press.
 *
 * The mic takes the send button's place while the message box is empty. While a recording is under way the
 * page hides the message box and the + (onActiveChange), and this draws the strip and the keys in their place.
 */

const CANCEL_PX = 70
const LOCK_PX = 64
const TAP_S = 0.35

type Phase = 'idle' | 'starting' | 'held' | 'locked' | 'review' | 'sending'

type Props = {
  /** The message box has text (or a message is being changed): the spot shows the send key, not the mic. */
  showSend: boolean
  /** The message's send key, on the back of the mic's spot. */
  sendKey: ReactNode
  send: (draft: VoiceDraft) => Promise<void>
  onError: (message: string) => void
  onActiveChange: (active: boolean) => void
  /** The microphone is recording (held or locked), not opening, in review or sending: the other person is told. */
  onRecordingChange?: (recording: boolean) => void
  /** Takes the keyboard down when a recording starts. */
  onStart: () => void
}

export default function VoiceCompose({
  showSend,
  sendKey,
  send,
  onError,
  onActiveChange,
  onRecordingChange,
  onStart,
}: Props) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [bars, setBars] = useState<number[]>([])
  const [cancelArmed, setCancelArmed] = useState(false)
  const [lockProgress, setLockProgress] = useState(0)
  const [draft, setDraft] = useState<VoiceDraft | null>(null)
  const [micReady, setMicReady] = useState(false)
  // After a tap too short to be a recording: "hold to record", for a moment.
  const [holdHint, setHoldHint] = useState(false)
  useEffect(() => {
    if (!holdHint) return
    const timer = window.setTimeout(() => setHoldHint(false), 2200)
    return () => window.clearTimeout(timer)
  }, [holdHint])
  const recorder = useRef<VoiceRecorder | null>(null)
  const phaseRef = useRef<Phase>('idle')
  const press = useRef<{ x: number; y: number; at: number } | null>(null)
  // A release that came while the microphone was still opening (seconds held), acted on once it is open.
  const releasedAfter = useRef<number | null>(null)

  const go = (next: Phase) => {
    phaseRef.current = next
    setPhase(next)
  }

  useEffect(() => {
    onActiveChange(phase !== 'idle')
  }, [phase, onActiveChange])

  const isRecording = phase === 'held' || phase === 'locked'
  useEffect(() => {
    onRecordingChange?.(isRecording)
  }, [isRecording, onRecordingChange])

  // Leaving the chat stops the microphone and any note playing.
  useEffect(
    () => () => {
      recorder.current?.cancel()
      stopVoice()
    },
    [],
  )

  function reset() {
    recorder.current = null
    press.current = null
    setCancelArmed(false)
    setLockProgress(0)
    setElapsed(0)
    setBars([])
    setDraft(null)
    go('idle')
  }

  function discard() {
    recorder.current?.cancel()
    reset()
  }

  /** A tap, not a hold: nothing is recorded, and the mic says how it works. */
  function tapped() {
    discard()
    setHoldHint(true)
  }

  function lock() {
    press.current = null
    setCancelArmed(false)
    setLockProgress(0)
    go('locked')
  }

  async function finish(): Promise<VoiceDraft | null> {
    const current = recorder.current
    if (!current) return null
    try {
      return await current.finish()
    } catch (e) {
      onError(e instanceof VoiceError ? e.message : 'ضبط ناموفق بود؛ دوباره امتحان کن')
      reset()
      return null
    }
  }

  async function deliver(ready?: VoiceDraft) {
    go('sending')
    setCancelArmed(false)
    setLockProgress(0)
    const take = ready ?? (await finish())
    if (!take) return
    setDraft(take)
    try {
      await send(take)
      reset()
    } catch (e) {
      // Kept for another try, as in Belavo: the review shows it with Send and the bin.
      onError(e instanceof Error ? e.message : 'ارسال پیام صوتی ناموفق بود')
      go('review')
    }
  }

  async function stopForReview() {
    const take = await finish()
    if (!take) return
    setDraft(take)
    go('review')
  }

  async function startRecording(latched: boolean) {
    if (!microphoneAvailable()) {
      onError('ضبط صدا فقط وقتی سایت با HTTPS باز شود ممکن است')
      return false
    }
    if (!(await microphoneSettled())) {
      // Its own press: the question only. The next press records.
      press.current = null
      const ok = await askForMicrophone()
      setMicReady(ok)
      if (!ok) onError('برای ضبط پیام صوتی، دسترسی میکروفون را در تنظیمات مرورگر روشن کن')
      return false
    }
    setMicReady(false)
    onStart()
    go('starting')
    const take = new VoiceRecorder(
      (seconds, live) => {
        setElapsed(seconds)
        setBars(live)
      },
      () => {
        // The two-minute limit: a held note is sent, a locked one waits in review.
        if (phaseRef.current === 'held') deliver()
        else if (phaseRef.current === 'locked') stopForReview()
      },
    )
    recorder.current = take
    try {
      await take.start()
    } catch (e) {
      onError(e instanceof VoiceError ? e.message : 'میکروفون باز نشد؛ دوباره امتحان کن')
      reset()
      return false
    }
    // Cancelled while opening (left the chat, or the bin).
    if (recorder.current !== take) {
      take.cancel()
      return false
    }
    if (latched) {
      lock()
      return true
    }
    go('held')
    const released = releasedAfter.current
    releasedAfter.current = null
    if (released !== null) {
      if (released < TAP_S) tapped()
      else deliver()
    }
    return true
  }

  function onPointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (phaseRef.current !== 'idle' || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    press.current = { x: e.clientX, y: e.clientY, at: performance.now() }
    releasedAfter.current = null
    startRecording(false)
  }

  function onPointerMove(e: PointerEvent<HTMLButtonElement>) {
    const start = press.current
    if (!start || phaseRef.current !== 'held') return
    const up = Math.max(0, start.y - e.clientY)
    setLockProgress(Math.min(1, up / LOCK_PX))
    if (up >= LOCK_PX) {
      lock()
      return
    }
    // Towards the message box, which is to the mic's left in this right-to-left chat (as in Belavo's).
    setCancelArmed(e.clientX - start.x < -CANCEL_PX)
  }

  function onPointerUp() {
    const start = press.current
    if (!start) return
    const held = (performance.now() - start.at) / 1000
    press.current = null
    setLockProgress(0)
    // Let go before the microphone was open (or before the browser said whether it may be): acted on once it is.
    if (phaseRef.current === 'starting' || phaseRef.current === 'idle') {
      releasedAfter.current = held
      return
    }
    if (phaseRef.current !== 'held') return
    if (cancelArmedRef.current) {
      discard()
      return
    }
    if (held < TAP_S) tapped()
    else deliver()
  }

  // The latest armed state for the release (state set in the same gesture is not yet in this closure).
  const cancelArmedRef = useRef(false)
  useEffect(() => {
    cancelArmedRef.current = cancelArmed
  }, [cancelArmed])

  const nearLimit = VOICE_MAX_SECONDS - elapsed <= 10
  const recording = phase === 'starting' || phase === 'held' || phase === 'locked'

  return (
    <>
      {/* One round spot, two faces: the voice keys in front, the message's send key behind. It turns over
          when text is typed or cleared (no turn while recording). The spot itself never changes, so the mic
          keeps the finger while a recording starts. */}
      <span className={`compose-slot${phase === 'idle' && showSend ? ' flipped' : ''}`}>
        <span className="compose-face front" inert={phase === 'idle' && showSend}>
          {/* Each key has its own `key`: were the mic's button reused for Stop, the finger lifting after a slide up
              (still captured by that button) would press Stop at once. */}
          {phase === 'locked' ? (
            <button key="stop" type="button" className="voice-key filled" aria-label="توقف ضبط" onClick={stopForReview}>
              <svg viewBox="0 0 24 24" aria-hidden>
                <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
              </svg>
            </button>
          ) : phase === 'review' || phase === 'sending' ? (
            <button
              key="send"
              type="button"
              className="voice-key filled"
              aria-label="ارسال پیام صوتی"
              disabled={phase === 'sending'}
              onClick={() => draft && deliver(draft)}
            >
              {phase === 'sending' ? (
                <span className="voice-spinner" aria-hidden />
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M3.5 12L20 4.5 14.5 20l-3-6.5L3.5 12z" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M11.5 13.5L20 4.5" strokeLinecap="round" />
                </svg>
              )}
            </button>
          ) : (
            <button
              key="mic"
              type="button"
              className={`voice-mic${recording ? ' recording' : ''}${cancelArmed ? ' cancel' : ''}`}
              aria-label={phase === 'held' ? 'در حال ضبط' : 'پیام صوتی'}
              title="برای ضبط نگه دار؛ برای قفل بالا بکش"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                // From the keyboard (or a screen reader), Enter records hands-free.
                if ((e.key === 'Enter' || e.key === ' ') && phaseRef.current === 'idle') {
                  e.preventDefault()
                  startRecording(true)
                }
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
                <rect x="9" y="3" width="6" height="11.5" rx="3" fill={recording ? 'currentColor' : 'none'} />
                <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" strokeLinecap="round" />
              </svg>
              {phase === 'held' && (
                <span className="voice-lock-hint" style={{ transform: `translate(-50%, ${-lockProgress * 8}px)` }} aria-hidden>
                  <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M7 10V8a5 5 0 0 1 10 0v2h.5A1.5 1.5 0 0 1 19 11.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-8A1.5 1.5 0 0 1 6.5 10zm2 0h6V8a3 3 0 0 0-6 0z" />
                  </svg>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" style={{ opacity: 0.5 + lockProgress * 0.5 }}>
                    <path d="M6 15l6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              )}
              {(micReady || holdHint) && phase === 'idle' && (
                <span className="voice-ready" role="status">
                  {micReady ? 'میکروفون آماده است؛ نگه دار و حرف بزن' : 'برای ضبط نگه دار؛ برای قفل بالا بکش'}
                </span>
              )}
            </button>
          )}
        </span>
        <span className="compose-face back" inert={!(phase === 'idle' && showSend)}>
          {sendKey}
        </span>
      </span>

      {phase !== 'idle' && (
        <div
          className={`voice-strip${cancelArmed ? ' cancel' : ''}`}
          role="status"
          aria-label={
            cancelArmed ? 'رها کن تا لغو شود' : phase === 'locked' ? 'ضبط بدون دست' : recording ? 'در حال ضبط' : 'پیام صوتی آماده'
          }
        >
          {recording ? (
            <>
              <span className="voice-dot" aria-hidden />
              <span className={`voice-clock${cancelArmed || nearLimit ? ' alert' : ''}`}>{formatClock(elapsed)}</span>
              {cancelArmed ? (
                <span className="voice-cancel-note">رها کن تا لغو شود ←</span>
              ) : (
                <span className="voice-live">
                  <WaveBars bars={bars} className={nearLimit ? 'alert' : ''} />
                  {phase !== 'locked' && <span className="voice-slide">برای لغو بکش ←</span>}
                </span>
              )}
            </>
          ) : (
            <>
              <span className="voice-live" dir="ltr">
                <WaveBars bars={draft?.bars || []} />
              </span>
              <span className="voice-clock">{formatClock(draft?.duration || 0)}</span>
            </>
          )}
        </div>
      )}

      {(phase === 'locked' || phase === 'review') && (
        <button type="button" className="voice-key" aria-label="دور انداختن" onClick={discard}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
            <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </>
  )
}
