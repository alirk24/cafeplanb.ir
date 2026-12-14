import { useEffect, useSyncExternalStore } from 'react'

/**
 * The games' sounds (product owner, 2026-11-25). Each is made on the spot with the Web Audio API (a few tones and
 * filtered noise), so there are no sound files to download. The member can turn them off with one tap; that choice
 * is kept on this device. A browser lets a page make sound only after a tap on it, so while a game is on screen
 * (`useGameSound`) the first tap anywhere starts the audio.
 */
export type Sound =
  | 'tap'
  | 'place'
  | 'drop'
  | 'roll'
  | 'land'
  | 'step'
  | 'ladder'
  | 'snake'
  | 'line'
  | 'box'
  | 'shake'
  | 'reveal'
  | 'count'
  | 'go'
  | 'bump'
  | 'dash'
  | 'fall'
  | 'spill'
  | 'gust'
  | 'level'
  | 'win'
  | 'lose'
  | 'draw'
  | 'kick'
  | 'clack'
  | 'whistle'
  | 'cheer'
  | 'snipe'
  | 'bolt'
  | 'headshot'
  | 'hit'
  | 'ricochet'
  | 'cue'
  | 'pocket'
  | 'farshot'
  | 'six'
  | 'thunk'
  | 'glass'
  | 'whiz'
  | 'boom'
  | 'flyby'
  | 'mag-out'
  | 'mag-in'
  | 'metal'
  | 'burst'
  | 'engine'
  | 'cannon'
  | 'shell'
  | 'crater'
  | 'cricket'
  | 'checker'
  | 'bear'
  | 'order'

const SETTING_KEY = 'planb.sound'
/** The loudness of every sound together, kept well under full so the games never blare. */
const VOLUME = 0.5

let context: AudioContext | null = null
let master: GainNode | null = null
let noiseBuffer: AudioBuffer | null = null
let soundOn = readSetting()
/** When a tap last woke the audio: a sound asked for just after may come while it is still waking. */
let wokenAt = -Infinity
const WAKING_MS = 1000
const listeners = new Set<() => void>()

function readSetting() {
  try {
    return localStorage.getItem(SETTING_KEY) !== 'off'
  } catch {
    return true
  }
}

/** The audio, made on first use and woken if the browser put it to sleep; null where there is none (or it is off). */
function audio(): AudioContext | null {
  if (!soundOn || typeof window === 'undefined') return null
  if (!context) {
    const Context = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) return null
    try {
      context = new Context()
    } catch {
      return null
    }
    master = context.createGain()
    master.gain.value = VOLUME
    master.connect(context.destination)
  }
  if (context.state === 'suspended') context.resume().catch(() => undefined)
  return context
}

/** One second of white noise, made once: the stuff of rattles, whooshes and hisses. */
function noiseOf(ctx: AudioContext) {
  if (!noiseBuffer) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
  }
  return noiseBuffer
}

type Tone = { freq: number; to?: number; start?: number; dur: number; type?: OscillatorType; vol?: number; attack?: number }

/** A note: `freq` (sliding to `to`, if given) for `dur` seconds, `start` seconds from now, rising fast and fading out. */
function tone(ctx: AudioContext, { freq, to, start = 0, dur, type = 'sine', vol = 0.3, attack = 0.006 }: Tone) {
  if (!master) return
  const t = ctx.currentTime + start
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(vol, t + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(gain).connect(master)
  osc.start(t)
  osc.stop(t + dur + 0.03)
}

type Noise = { start?: number; dur: number; vol?: number; filter?: BiquadFilterType; freq: number; to?: number; q?: number; attack?: number }

/** A burst of noise through a filter (its centre sliding to `to`, if given). */
function noise(ctx: AudioContext, { start = 0, dur, vol = 0.3, filter = 'bandpass', freq, to, q = 1, attack = 0.004 }: Noise) {
  if (!master) return
  const t = ctx.currentTime + start
  const source = ctx.createBufferSource()
  source.buffer = noiseOf(ctx)
  const shape = ctx.createBiquadFilter()
  shape.type = filter
  shape.Q.value = q
  shape.frequency.setValueAtTime(freq, t)
  if (to) shape.frequency.exponentialRampToValueAtTime(to, t + dur)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(vol, t + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  source.connect(shape).connect(gain).connect(master)
  // A different stretch of the noise each time, so repeats do not sound the same.
  source.start(t, Math.random() * 0.5)
  source.stop(t + dur + 0.03)
}

// Notes used below (Hz): C5 E5 G5 C6 and their neighbours.
const C5 = 523.25
const E5 = 659.25
const G5 = 783.99
const C6 = 1046.5

/**
 * Plays one of the games' sounds. `pitch` raises or lowers it (1 is as made): a disc landing lower, each step of
 * a piece a little higher. Nothing happens with the sound off or before the first tap.
 */
export function playSound(sound: Sound, pitch = 1) {
  const ctx = audio()
  // Still asleep with no tap to wake it: nothing, rather than a pile of sounds all at once on the next tap.
  if (!ctx || (ctx.state !== 'running' && performance.now() - wokenAt > WAKING_MS)) return
  const p = pitch
  switch (sound) {
    case 'tap':
      tone(ctx, { freq: 700 * p, dur: 0.06, type: 'triangle', vol: 0.12 })
      break
    case 'place':
      noise(ctx, { dur: 0.04, freq: 2500, q: 2, vol: 0.18 })
      tone(ctx, { freq: 520 * p, to: 700 * p, dur: 0.11, type: 'triangle', vol: 0.22 })
      break
    case 'drop':
      // A disc landing: a knock and a low thud.
      noise(ctx, { dur: 0.07, filter: 'lowpass', freq: 1400, vol: 0.3 })
      tone(ctx, { freq: 190 * p, to: 95 * p, dur: 0.16, vol: 0.4 })
      break
    case 'roll':
      // A die rattling in a cup: a dozen clicks, closer together at first.
      for (let i = 0; i < 12; i += 1) {
        const at = 0.05 * i + Math.random() * 0.025
        noise(ctx, { start: at, dur: 0.035, freq: 1800 + Math.random() * 1600, q: 3, vol: 0.22 })
      }
      break
    case 'land':
      noise(ctx, { dur: 0.05, freq: 1400, q: 1.5, vol: 0.3 })
      tone(ctx, { freq: 240, to: 120, dur: 0.12, vol: 0.3 })
      break
    case 'step':
      tone(ctx, { freq: 620 * p, dur: 0.07, type: 'triangle', vol: 0.15 })
      break
    case 'ladder':
      ;[C5, E5, G5, C6, C6 * 1.26].forEach((f, i) => tone(ctx, { freq: f, start: i * 0.08, dur: 0.16, type: 'triangle', vol: 0.2 }))
      break
    case 'snake':
      noise(ctx, { dur: 0.55, filter: 'highpass', freq: 4000, vol: 0.08, attack: 0.05 })
      tone(ctx, { freq: 880, to: 140, dur: 0.75, type: 'sawtooth', vol: 0.09 })
      tone(ctx, { freq: 440, to: 70, dur: 0.75, vol: 0.2 })
      break
    case 'line':
      // A pen stroke.
      noise(ctx, { dur: 0.09, freq: 3200, to: 2200, q: 1.5, vol: 0.2 })
      tone(ctx, { freq: 900 * p, dur: 0.05, type: 'triangle', vol: 0.08 })
      break
    case 'box':
      tone(ctx, { freq: C6 * p, dur: 0.35, vol: 0.18 })
      tone(ctx, { freq: C6 * 1.5 * p, start: 0.07, dur: 0.4, vol: 0.14 })
      break
    case 'shake':
      noise(ctx, { dur: 0.14, filter: 'lowpass', freq: 600, to: 1500, vol: 0.25, attack: 0.03 })
      break
    case 'reveal':
      tone(ctx, { freq: G5 * p, dur: 0.18, type: 'triangle', vol: 0.22 })
      tone(ctx, { freq: C6 * p, start: 0.06, dur: 0.22, type: 'triangle', vol: 0.18 })
      break
    case 'count':
      tone(ctx, { freq: 660, dur: 0.14, vol: 0.25 })
      break
    case 'go':
      tone(ctx, { freq: 990, dur: 0.35, vol: 0.28 })
      tone(ctx, { freq: 1485, dur: 0.3, vol: 0.1 })
      break
    case 'bump':
      noise(ctx, { dur: 0.1, filter: 'lowpass', freq: 700, vol: 0.45 * Math.min(1.5, p) })
      tone(ctx, { freq: 150, to: 65, dur: 0.16, vol: 0.45 * Math.min(1.5, p) })
      break
    case 'dash':
      noise(ctx, { dur: 0.28, freq: 400, to: 2600, q: 1.2, vol: 0.3, attack: 0.02 })
      break
    case 'fall':
      tone(ctx, { freq: 600, to: 90, dur: 0.8, type: 'triangle', vol: 0.22 })
      noise(ctx, { start: 0.7, dur: 0.18, filter: 'lowpass', freq: 500, vol: 0.35 })
      break
    case 'spill':
      // A cup over the edge: a slide down, a clatter, a splash.
      tone(ctx, { freq: 500, to: 160, dur: 0.35, type: 'triangle', vol: 0.18 })
      noise(ctx, { start: 0.3, dur: 0.06, freq: 3000, q: 4, vol: 0.3 })
      noise(ctx, { start: 0.36, dur: 0.05, freq: 2400, q: 4, vol: 0.25 })
      noise(ctx, { start: 0.42, dur: 0.5, filter: 'lowpass', freq: 3000, to: 400, vol: 0.3, attack: 0.02 })
      break
    case 'gust':
      noise(ctx, { dur: 0.9, freq: 350, to: 900, q: 0.8, vol: 0.12 * p, attack: 0.25 })
      break
    case 'level':
      ;[E5, G5, C6].forEach((f, i) => tone(ctx, { freq: f, start: i * 0.09, dur: 0.2, type: 'triangle', vol: 0.2 }))
      break
    case 'win':
      ;[C5, E5, G5].forEach((f, i) => tone(ctx, { freq: f, start: i * 0.11, dur: 0.16, type: 'square', vol: 0.08 }))
      tone(ctx, { freq: C6, start: 0.33, dur: 0.6, type: 'square', vol: 0.09 })
      tone(ctx, { freq: C6, start: 0.33, dur: 0.6, type: 'triangle', vol: 0.2 })
      break
    case 'lose':
      ;[G5 / 2, E5 / 2, C5 / 2].forEach((f, i) => tone(ctx, { freq: f, start: i * 0.2, dur: 0.3, type: 'triangle', vol: 0.22 }))
      tone(ctx, { freq: C5 / 2, to: C5 / 2.2, start: 0.6, dur: 0.6, type: 'triangle', vol: 0.2 })
      break
    case 'kick':
      // A flick: a sharp tap and a soft low knock.
      noise(ctx, { dur: 0.05, freq: 2800, q: 1.5, vol: 0.28 })
      tone(ctx, { freq: 210, to: 110, dur: 0.12, vol: 0.3 })
      break
    case 'clack':
      // Two hard discs knocking: a short bright click, as loud as they hit.
      noise(ctx, { dur: 0.04, freq: 3400 * p, q: 5, vol: Math.min(0.35, 0.1 + p * 0.1) })
      tone(ctx, { freq: 1400 * p, dur: 0.04, type: 'triangle', vol: Math.min(0.18, 0.05 + p * 0.06) })
      break
    case 'whistle': {
      // A referee's whistle: a high note trilling (a second, slow note shaking its pitch).
      if (!master) break
      const t = ctx.currentTime
      const osc = ctx.createOscillator()
      osc.frequency.value = 2400
      const trill = ctx.createOscillator()
      trill.frequency.value = 28
      const depth = ctx.createGain()
      depth.gain.value = 120
      trill.connect(depth).connect(osc.frequency)
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.02)
      gain.gain.setValueAtTime(0.16, t + 0.32 * p)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4 * p)
      osc.connect(gain).connect(master)
      osc.start(t)
      trill.start(t)
      osc.stop(t + 0.45 * p)
      trill.stop(t + 0.45 * p)
      break
    }
    case 'cheer':
      // A crowd: a wide roar swelling and dying away, a few higher shouts in it.
      noise(ctx, { dur: 2.2, freq: 900, q: 0.4, vol: 0.32, attack: 0.35 })
      noise(ctx, { dur: 1.8, filter: 'lowpass', freq: 500, vol: 0.2, attack: 0.3 })
      for (let i = 0; i < 6; i += 1) noise(ctx, { start: 0.2 + Math.random() * 1.2, dur: 0.25, freq: 1600 + Math.random() * 900, q: 6, vol: 0.06 })
      break
    case 'snipe':
      // A rifle's crack, its thump, and the echo rolling off the buildings.
      noise(ctx, { dur: 0.09, filter: 'highpass', freq: 1800, vol: 0.55, attack: 0.002 })
      tone(ctx, { freq: 140, to: 40, dur: 0.35, vol: 0.55, attack: 0.002 })
      noise(ctx, { dur: 0.25, filter: 'lowpass', freq: 1200, to: 300, vol: 0.45, attack: 0.003 })
      noise(ctx, { start: 0.12, dur: 1.2, filter: 'lowpass', freq: 700, to: 150, vol: 0.18, attack: 0.05 })
      noise(ctx, { start: 0.35, dur: 0.9, filter: 'lowpass', freq: 500, to: 120, vol: 0.08, attack: 0.05 })
      break
    case 'bolt':
      // The bolt worked: back, then home, two metal clicks.
      noise(ctx, { dur: 0.04, freq: 3800, q: 6, vol: 0.25 })
      tone(ctx, { freq: 900, dur: 0.05, type: 'square', vol: 0.05 })
      noise(ctx, { start: 0.22, dur: 0.05, freq: 3000, q: 6, vol: 0.3 })
      tone(ctx, { freq: 700, start: 0.22, dur: 0.06, type: 'square', vol: 0.06 })
      break
    case 'headshot':
      // A skull giving way and blood thrown out: a hard crack, a wet crunch, the splatter, and a deep drop under it.
      noise(ctx, { dur: 0.025, filter: 'highpass', freq: 2500, vol: 0.5, attack: 0.001 })
      for (let i = 0; i < 5; i += 1) noise(ctx, { start: 0.01 + i * 0.018, dur: 0.03, freq: 900 + Math.random() * 1400, q: 2.5, vol: 0.35 - i * 0.04, attack: 0.001 })
      noise(ctx, { start: 0.02, dur: 0.22, filter: 'lowpass', freq: 700, to: 180, vol: 0.55, attack: 0.003 })
      tone(ctx, { freq: 90, to: 28, dur: 0.6, vol: 0.55, attack: 0.003 })
      for (let i = 0; i < 10; i += 1) noise(ctx, { start: 0.12 + Math.random() * 0.45, dur: 0.04, filter: 'lowpass', freq: 500 + Math.random() * 700, vol: 0.12, attack: 0.002 })
      break
    case 'hit':
      noise(ctx, { dur: 0.12, filter: 'lowpass', freq: 900, vol: 0.4, attack: 0.003 })
      tone(ctx, { freq: 160, to: 70, dur: 0.18, vol: 0.35 })
      break
    case 'ricochet':
      // A bullet off stone: a whine falling away.
      noise(ctx, { dur: 0.05, freq: 2500, q: 2, vol: 0.2 })
      tone(ctx, { freq: 2600, to: 900, start: 0.02, dur: 0.45, type: 'sine', vol: 0.09 })
      break
    case 'cue':
      // The cue's leather tip on the cue ball: a short woody knock.
      noise(ctx, { dur: 0.035, freq: 2000, q: 2, vol: 0.3 * Math.min(1.3, p) })
      tone(ctx, { freq: 420, to: 260, dur: 0.07, type: 'triangle', vol: 0.2 * Math.min(1.3, p) })
      break
    case 'pocket':
      // A ball dropping into a pocket: a soft thud and a short rattle down the leather.
      tone(ctx, { freq: 180, to: 80, dur: 0.18, vol: 0.4 })
      noise(ctx, { dur: 0.12, filter: 'lowpass', freq: 700, vol: 0.3 })
      for (let i = 0; i < 3; i += 1) noise(ctx, { start: 0.1 + i * 0.07, dur: 0.04, freq: 1400 - i * 200, q: 3, vol: 0.12 - i * 0.03 })
      break
    case 'farshot':
      // The other sniper's rifle, across the valley: a dull crack and its echo, quieter than one's own.
      noise(ctx, { dur: 0.06, filter: 'bandpass', freq: 1400, q: 0.8, vol: 0.2, attack: 0.002 })
      tone(ctx, { freq: 110, to: 45, dur: 0.25, vol: 0.18 })
      noise(ctx, { start: 0.1, dur: 0.9, filter: 'lowpass', freq: 500, to: 140, vol: 0.08, attack: 0.05 })
      break
    case 'six':
      // A six: a quick bright run up and a sparkle, the die's own small fanfare.
      noise(ctx, { dur: 0.05, freq: 1400, q: 1.5, vol: 0.25 })
      ;[G5, C6, E5 * 2, G5 * 2].forEach((f, i) => tone(ctx, { freq: f, start: 0.04 + i * 0.07, dur: 0.22, type: 'triangle', vol: 0.2 }))
      noise(ctx, { start: 0.3, dur: 0.4, filter: 'highpass', freq: 6000, vol: 0.06, attack: 0.02 })
      break
    case 'thunk':
      // A bullet going into a wall, softly: a short dull knock and a crumble of plaster.
      tone(ctx, { freq: 140, to: 70, dur: 0.1, vol: 0.18 })
      noise(ctx, { dur: 0.06, filter: 'lowpass', freq: 1100, vol: 0.14, attack: 0.002 })
      noise(ctx, { start: 0.05, dur: 0.18, freq: 2200, to: 1200, q: 0.8, vol: 0.05, attack: 0.01 })
      break
    case 'glass':
      // A pane shattering: a sharp crack, then pieces ringing as they fall.
      noise(ctx, { dur: 0.08, filter: 'highpass', freq: 3500, vol: 0.35, attack: 0.001 })
      for (let i = 0; i < 9; i += 1) {
        const at = 0.04 + Math.random() * 0.55
        noise(ctx, { start: at, dur: 0.05, freq: 4000 + Math.random() * 3000, q: 8, vol: 0.08 + Math.random() * 0.06 })
        tone(ctx, { freq: 2500 + Math.random() * 2500, start: at, dur: 0.12, type: 'sine', vol: 0.03 + Math.random() * 0.03 })
      }
      break
    case 'whiz':
      // A bullet flying on through the air: a thin whine falling away.
      noise(ctx, { dur: 0.35, freq: 3200, to: 700, q: 3, vol: 0.1, attack: 0.01 })
      tone(ctx, { freq: 1900, to: 600, dur: 0.3, vol: 0.035 })
      break
    case 'boom':
      // An explosion: a crack, a huge low blast rolling away, and debris raining down after.
      noise(ctx, { dur: 0.08, filter: 'highpass', freq: 1500, vol: 0.6, attack: 0.001 })
      tone(ctx, { freq: 70, to: 22, dur: 1.2, vol: 0.8, attack: 0.004 })
      noise(ctx, { dur: 1.4, filter: 'lowpass', freq: 900, to: 90, vol: 0.7, attack: 0.004 })
      noise(ctx, { start: 0.15, dur: 1.6, filter: 'lowpass', freq: 300, to: 60, vol: 0.35, attack: 0.1 })
      for (let i = 0; i < 12; i += 1) noise(ctx, { start: 0.35 + Math.random() * 1.1, dur: 0.04, freq: 1500 + Math.random() * 2500, q: 4, vol: 0.06 })
      break
    case 'flyby':
      // The bullet on its way: a thin hiss travelling off, longer for a longer flight (`pitch` is the seconds).
      noise(ctx, { dur: Math.max(0.12, p), freq: 2600, to: 900, q: 2.5, vol: 0.12, attack: 0.01 })
      break
    case 'mag-out':
      // The magazine released and pulled out: a click, a metal slide.
      noise(ctx, { dur: 0.035, freq: 3200, q: 6, vol: 0.3 })
      noise(ctx, { start: 0.12, dur: 0.18, freq: 1800, to: 1200, q: 3, vol: 0.12 })
      break
    case 'mag-in':
      // A full one pushed home, and the bolt worked to load it.
      noise(ctx, { dur: 0.05, freq: 2400, q: 4, vol: 0.32 })
      tone(ctx, { freq: 600, dur: 0.05, type: 'square', vol: 0.05 })
      noise(ctx, { start: 0.25, dur: 0.04, freq: 3800, q: 6, vol: 0.25 })
      noise(ctx, { start: 0.45, dur: 0.05, freq: 3000, q: 6, vol: 0.3 })
      break
    case 'metal':
      // A bullet off a car's body: a hard ring.
      tone(ctx, { freq: 1300, dur: 0.35, type: 'triangle', vol: 0.12 })
      tone(ctx, { freq: 2100, dur: 0.25, type: 'triangle', vol: 0.07 })
      noise(ctx, { dur: 0.03, freq: 3000, q: 3, vol: 0.25 })
      break
    case 'burst':
      // A round bursting on a wall: a small sharp pop and grit falling.
      noise(ctx, { dur: 0.05, filter: 'highpass', freq: 1800, vol: 0.28, attack: 0.001 })
      tone(ctx, { freq: 220, to: 90, dur: 0.12, vol: 0.18 })
      noise(ctx, { start: 0.06, dur: 0.25, freq: 1800, to: 900, q: 0.8, vol: 0.06, attack: 0.01 })
      break
    case 'engine':
      // A tank's engine and tracks for a moment: a low throb and the clatter of the links.
      tone(ctx, { freq: 52, to: 58, dur: 0.26, type: 'sawtooth', vol: 0.12, attack: 0.03 })
      noise(ctx, { dur: 0.26, filter: 'lowpass', freq: 260, vol: 0.18, attack: 0.03 })
      for (let i = 0; i < 4; i += 1) noise(ctx, { start: i * 0.06, dur: 0.025, freq: 1700, q: 5, vol: 0.05 })
      break
    case 'cannon':
      // A tank's gun: a sharp crack, a huge low thud, the blast rolling away over the hills.
      noise(ctx, { dur: 0.07, filter: 'highpass', freq: 1200, vol: 0.55, attack: 0.001 })
      tone(ctx, { freq: 95, to: 30, dur: 0.6, vol: 0.7, attack: 0.002 })
      noise(ctx, { dur: 0.5, filter: 'lowpass', freq: 1100, to: 140, vol: 0.55, attack: 0.002 })
      noise(ctx, { start: 0.25, dur: 1.3, filter: 'lowpass', freq: 380, to: 90, vol: 0.18, attack: 0.08 })
      break
    case 'shell':
      // A shell in flight (`pitch` is how long it flies): a whistle falling as it comes down.
      tone(ctx, { freq: 1500, to: 520, dur: Math.max(0.3, p), type: 'sine', vol: 0.06, attack: 0.15 })
      noise(ctx, { dur: Math.max(0.3, p), freq: 2400, to: 900, q: 3, vol: 0.05, attack: 0.2 })
      break
    case 'crater':
      // A shell bursting in the ground: a deep thump, earth thrown up and pattering down.
      tone(ctx, { freq: 80, to: 26, dur: 0.8, vol: 0.65, attack: 0.003 })
      noise(ctx, { dur: 0.6, filter: 'lowpass', freq: 800, to: 120, vol: 0.55, attack: 0.003 })
      for (let i = 0; i < 14; i += 1) noise(ctx, { start: 0.2 + Math.random() * 0.9, dur: 0.03, filter: 'lowpass', freq: 600 + Math.random() * 900, vol: 0.06 })
      break
    case 'checker':
      // A backgammon checker set down on the wooden board: a dull knock, a little brighter when it lands on another.
      tone(ctx, { freq: 320 * p, to: 180 * p, dur: 0.07, type: 'triangle', vol: 0.22 })
      noise(ctx, { dur: 0.035, filter: 'bandpass', freq: 1800 * p, q: 2.5, vol: 0.2, attack: 0.001 })
      break
    case 'bear':
      // A checker borne off: slid across the rim and dropped into the tray.
      noise(ctx, { dur: 0.16, filter: 'bandpass', freq: 900, to: 1600, q: 1.2, vol: 0.1, attack: 0.02 })
      tone(ctx, { freq: 260, to: 150, start: 0.15, dur: 0.08, type: 'triangle', vol: 0.2 })
      break
    case 'cricket':
      // A cricket in the grass at night, far off: a few quick high chirps.
      for (let i = 0; i < 3; i += 1) tone(ctx, { freq: 4300 * p, start: i * 0.07, dur: 0.045, type: 'sine', vol: 0.018 })
      break
    case 'order': {
      // A loud caf? counter alarm: several bright bell strikes in quick succession, high volume,
      // so it is heard across the caf? even if nobody is watching the panel. Repeats until dismissed.
      const strike = (at: number) => {
        tone(ctx, { freq: C6 * 1.5, start: at, dur: 0.5, type: 'triangle', vol: 0.5, attack: 0.001 })
        tone(ctx, { freq: C6 * 2.25, start: at + 0.04, dur: 0.45, type: 'sine', vol: 0.35, attack: 0.001 })
        noise(ctx, { start: at, dur: 0.02, filter: 'highpass', freq: 6000, vol: 0.2, attack: 0.001 })
      }
      for (let i = 0; i < 5; i += 1) strike(i * 0.35)
      break
    }
    case 'draw':
      tone(ctx, { freq: G5 / 2, dur: 0.22, type: 'triangle', vol: 0.2 })
      tone(ctx, { freq: G5 / 2, start: 0.25, dur: 0.3, type: 'triangle', vol: 0.2 })
      break
  }
}

/**
 * Says `text` aloud with the device's own voice (the browser's speech), deep and a little slow, as a game's announcer:
 * "Headshot!". Nothing with the sound off or where the device has no voice.
 */
export function say(text: string) {
  if (!soundOn || typeof speechSynthesis === 'undefined') return
  try {
    speechSynthesis.cancel()
    const words = new SpeechSynthesisUtterance(text)
    words.lang = 'en-US'
    words.rate = 0.9
    words.pitch = 0.5
    words.volume = 1
    speechSynthesis.speak(words)
  } catch {
    // No voice on this device: the game's other sounds still play.
  }
}

/** Speech on iPhone works only after it is first used in a tap: a silent word on the first one. */
let voiceWoken = false
function wakeVoice() {
  if (voiceWoken || typeof speechSynthesis === 'undefined') return
  voiceWoken = true
  try {
    const silent = new SpeechSynthesisUtterance(' ')
    silent.volume = 0
    speechSynthesis.speak(silent)
  } catch {
    // No voice on this device.
  }
}

function setSoundOn(next: boolean) {
  soundOn = next
  try {
    localStorage.setItem(SETTING_KEY, next ? 'on' : 'off')
  } catch {
    // Private browsing: the choice holds for this visit only.
  }
  if (!next) context?.suspend().catch(() => undefined)
  else audio()
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * For a game on screen: whether its sounds are on, and the switch. While it is mounted, the first tap or key press
 * anywhere starts the audio (browsers allow sound only after one).
 */
/** Wakes the audio on the first tap or key while mounted: a browser only plays sound after one. */
export function useAudioUnlock() {
  useEffect(() => {
    const unlock = () => {
      if (audio()) wokenAt = performance.now()
      wakeVoice()
    }
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
  }, [])
}

/** For a game on screen: whether its sounds are on, and the switch. While it is mounted, the first tap or key press
 * anywhere starts the audio (browsers allow sound only after one). */
export function useGameSound() {
  const on = useSyncExternalStore(subscribe, () => soundOn)
  useAudioUnlock()
  return { on, toggle: () => setSoundOn(!soundOn) }
}
