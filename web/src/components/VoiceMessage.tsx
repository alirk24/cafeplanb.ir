import { useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { ChatVoice } from '../types'
import { formatClock, placeholder, playVoice, resample, seekVoice, useVoicePlayer } from '../voice'

const BAR_PX = 3
const GAP_PX = 2

/** How many bars fit the element's width (Belavo's barCount(forWidth:)), following it as it changes. */
function useBarCount(fallback: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) setCount(Math.max(1, Math.min(96, Math.floor((width + GAP_PX) / (BAR_PX + GAP_PX)))))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, count }
}

/**
 * A row of rounded bars, each as tall as the note is loud there (VoiceWaveformBars.swift). Everything before
 * `progress` (0–1) is drawn in the played colour; the rest is faint. Never shorter than wide, so silence still
 * shows as dots.
 */
export function WaveBars({ bars, progress = 1, className = '' }: { bars: number[]; progress?: number; className?: string }) {
  const { ref, count } = useBarCount(24)
  const drawn = bars.length ? resample(bars, count) : placeholder(count)
  return (
    <div ref={ref} className={`wave-bars ${className}`} aria-hidden>
      {drawn.map((value, i) => (
        <i
          key={i}
          className={(i + 0.5) / drawn.length <= progress ? 'played' : undefined}
          style={{ height: `max(${BAR_PX}px, ${value * 100}%)` }}
        />
      ))}
    </div>
  )
}

/**
 * A voice message in its bubble (VoiceMessageBubble in VoiceComposer.swift): play / pause, the waveform, and the
 * time left. A tap or a drag on the waveform moves the playhead; starting one on a stopped note plays it from
 * there. One note plays at a time in the whole chat.
 */
export function VoiceMessage({ voice }: { voice: ChatVoice }) {
  const player = useVoicePlayer()
  const loaded = player.id === voice.id
  const playing = loaded && player.playing
  // The finger's place while scrubbing (0–1); null when the playhead follows the player.
  const [scrub, setScrub] = useState<number | null>(null)
  const progress = scrub ?? (loaded ? player.progress : 0)
  const remaining = loaded || scrub !== null ? voice.duration * (1 - progress) : voice.duration
  const bars = (voice.bars || []).map((v) => v / 99)

  const fraction = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    // The waveform reads left to right like the sound, also in this right-to-left chat (as in Belavo's).
    return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
  }

  return (
    <div className="voice-message" dir="ltr">
      <button
        type="button"
        className="voice-play"
        aria-label={playing ? 'توقف پیام صوتی' : 'پخش پیام صوتی'}
        onClick={(e) => {
          e.stopPropagation()
          playVoice(voice.id, voice.duration)
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {loaded && player.loading ? (
          <span className="voice-spinner" aria-hidden />
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden>
            {playing ? (
              <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
            ) : (
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            )}
          </svg>
        )}
      </button>
      <div
        className="voice-wave"
        role="slider"
        tabIndex={0}
        aria-label="موج صدا"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-valuetext={formatClock(remaining)}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          // A press here is scrubbing, not the bubble's hold for its menu.
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          setScrub(fraction(e))
        }}
        onPointerMove={(e) => {
          if (scrub !== null) setScrub(fraction(e))
        }}
        onPointerUp={(e) => {
          e.stopPropagation()
          const target = fraction(e)
          setScrub(null)
          if (loaded) seekVoice(target)
          else playVoice(voice.id, voice.duration, target)
        }}
        onPointerCancel={() => setScrub(null)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.1 : 0
          if (!step) return
          e.preventDefault()
          e.stopPropagation()
          const next = Math.min(1, Math.max(0, progress + step))
          if (loaded) seekVoice(next)
          else playVoice(voice.id, voice.duration, next)
        }}
      >
        <WaveBars bars={bars} progress={progress} />
      </div>
      <span className="voice-time" aria-hidden>
        {formatClock(remaining)}
      </span>
      {player.failed === voice.id && <span className="voice-error">{player.error}</span>}
    </div>
  )
}
