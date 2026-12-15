import { KEY_LAYOUT } from '@open-air75he/protocol'
import type { MagnetParams, Synth, SynthState, TrackState } from './engine'
import { DRUM_KEYS, NOTE_KEYS, ROLES, isBlack, type Control } from './keys'
import { SOUNDS, type Effect } from './sounds'

export type RGB = readonly [number, number, number]

/** Keys 0..83, then the left bar (84..89) and the right bar (90..95), top to bottom. */
export const LED_COUNT = 96
const KEYS = KEY_LAYOUT.length
const BAR = 6

/** Colour of each sound (also on the page). */
export const SOUND_COLORS: Record<(typeof SOUNDS)[number]['id'], RGB> = {
  lead: [40, 200, 255],
  bass: [150, 60, 255],
  pad: [40, 120, 255],
  pluck: [150, 255, 40],
  bell: [255, 70, 180],
  organ: [255, 170, 30],
}
export const DRUM_COLOR: RGB = [255, 90, 10]
/** The magnet's faces: like the keys' magnets (−) and the other one (+). */
export const MINUS_COLOR: RGB = [40, 130, 255]
export const PLUS_COLOR: RGB = [255, 40, 90]
/** Colour of each magnet effect (on the keys it reaches, and on the keys that pick the effects). */
export const EFFECT_COLORS: Record<Effect, RGB> = {
  filter: [40, 130, 255],
  wobble: [170, 40, 255],
  echo: [0, 230, 200],
  pitch: [255, 230, 0],
  gate: [255, 255, 255],
  drive: [255, 50, 0],
  theremin: [255, 0, 200],
}
export const TRACK_COLORS: Record<TrackState, RGB> = {
  empty: [10, 10, 10],
  armed: [255, 200, 0],
  recording: [255, 0, 0],
  playing: [0, 220, 60],
  overdub: [255, 110, 0],
}

/** Controls whose key stays lit while on. */
const TOGGLES: Partial<Record<Control, (s: SynthState) => boolean>> = {
  transport: (s) => s.playing,
  metronome: (s) => s.metronome,
  arp: (s) => s.arp,
  arpMode: (s) => s.arp,
  chord: (s) => s.chord,
  drone: (s) => s.drone,
  latch: (s) => s.latch,
  sustain: (s) => s.sustain,
  freeze: (s) => s.freeze,
  quantize: (s) => s.quantize,
}

/** Colour of a loop key's legend when the track is empty (visible on the page). */
export const EMPTY_TRACK = '#8a8f98'

const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k]

/**
 * Draws the keyboard's LEDs from the synthesizer: in `react`, each key's function dimly, what
 * sounds flashing on its key (also notes played by the loops and the arpeggiator), the pressed
 * keys and the magnet's field; in `spectrum`, the sound's spectrum across the keys. The bars show
 * the loop's progress (left) and the level (right).
 */
export class Lights {
  private readonly glow = new Float32Array(KEYS)
  private readonly glowColor: RGB[] = Array.from({ length: KEYS }, () => [0, 0, 0] as RGB)
  private pending: { keys: number[]; color: RGB; time: number }[] = []
  private lastTime = 0
  private readonly wave: Uint8Array<ArrayBuffer>
  private readonly bins: Uint8Array<ArrayBuffer>
  private level = 0

  private readonly synth: Synth

  constructor(synth: Synth) {
    this.synth = synth
    this.wave = new Uint8Array(synth.analyser.fftSize)
    this.bins = new Uint8Array(synth.analyser.frequencyBinCount)
    synth.onHit = (hit) => {
      const s = synth.getState()
      if (hit.kind === 'drum') {
        this.pending.push({ keys: [DRUM_KEYS[hit.drum]], color: DRUM_COLOR, time: hit.time })
        return
      }
      const sound = SOUNDS[hit.sound] ?? SOUNDS[0]
      const semitone = hit.note - 12 * (s.octave + 1) - sound.transpose
      this.pending.push({ keys: NOTE_KEYS[semitone] ?? [], color: SOUND_COLORS[sound.id], time: hit.time })
    }
  }

  dispose() {
    this.synth.onHit = null
  }

  /**
   * The LEDs now. `pressed`: depth of each pressed key; `field`: the magnet's field (counts) and
   * `full`, the counts for full colour.
   */
  frame(pressed: ReadonlyMap<number, number>, field: readonly number[], threshold: number, full: number): RGB[] {
    const s = this.synth.getState()
    const now = this.synth.ctx.currentTime
    const dt = Math.max(0, now - this.lastTime)
    this.lastTime = now

    // Flashes that are due.
    const decay = Math.exp(-dt / 0.2)
    for (let i = 0; i < KEYS; i++) this.glow[i] *= decay
    this.pending = this.pending.filter((p) => {
      if (p.time > now) return true
      for (const k of p.keys) {
        this.glow[k] = 1
        this.glowColor[k] = p.color
      }
      return false
    })

    this.synth.analyser.getByteTimeDomainData(this.wave)
    let sum = 0
    for (const v of this.wave) sum += ((v - 128) / 128) ** 2
    const rms = Math.sqrt(sum / this.wave.length)
    this.level = Math.max(rms, this.level * 0.85)

    const out: [number, number, number][] = Array.from({ length: LED_COUNT }, () => [0, 0, 0])
    if (s.lights === 'spectrum') this.spectrum(out)
    else this.base(out, s, now)

    const color = SOUND_COLORS[SOUNDS[s.sound].id]
    const params = this.synth.params()
    for (let i = 0; i < KEYS; i++) {
      const g = this.glow[i]
      if (g > 0.01) add(out[i], scale(this.glowColor[i], g))
      const d = pressed.get(i)
      if (d !== undefined) {
        const role = ROLES[i]
        add(out[i], scale(role?.kind === 'drum' ? DRUM_COLOR : role?.kind === 'note' ? color : [255, 255, 255], 0.35 + 0.65 * d))
      }
      // The magnet, in the colour and the rhythm of the effect of its face.
      const v = field[i] ?? 0
      const m = Math.min(1, Math.max(0, (Math.abs(v) - threshold) / (full - threshold)))
      if (m > 0 && d === undefined) {
        const effect = v > 0 ? s.effects.plus : s.effects.minus
        add(out[i], scale(effectColor(effect, now, params, KEY_LAYOUT[i].x / 16), m ** 0.8 * effectPulse(effect, now, params, i)))
      }
    }

    // Left bar: the loop's progress; right bar: the level.
    const phase = this.synth.loopPhase()
    const recording = s.tracks.some((t) => t.state === 'recording' || t.state === 'overdub')
    for (let k = 0; k < BAR; k++) {
      const lit = s.playing && phase * BAR >= k
      out[KEYS + k] = lit ? [...scale(recording ? TRACK_COLORS.recording : TRACK_COLORS.playing, k === Math.floor(phase * BAR) ? 1 : 0.35)] : [0, 0, 0]
      // Bottom up.
      const on = Math.min(1, this.level * 4) * BAR > BAR - 1 - k
      out[KEYS + BAR + k] = on ? (k < 2 ? [255, 30, 0] : k < 3 ? [255, 180, 0] : [0, 220, 80]) : [0, 0, 0]
    }
    return out.map((c) => [clamp8(c[0]), clamp8(c[1]), clamp8(c[2])] as const)
  }

  /** Each key's function, dimly; loop keys in their state, controls brighter while on. */
  private base(out: [number, number, number][], s: SynthState, now: number) {
    const beat = ((now * s.bpm) / 60) % 1
    const blink = beat < 0.5 ? 1 : 0.25
    for (let i = 0; i < KEYS; i++) {
      const role = ROLES[i]
      if (!role) continue
      switch (role.kind) {
        case 'note':
          out[i] = isBlack(role.semitone) ? [4, 6, 22] : [16, 16, 20]
          break
        case 'drum':
          out[i] = [...scale(DRUM_COLOR, 0.1)]
          break
        case 'loop': {
          const t = s.tracks[role.track]
          const k = t.state === 'armed' ? blink : t.state === 'recording' || t.state === 'overdub' ? 0.5 + 0.5 * blink : t.muted ? 0.08 : 0.7
          out[i] = [...scale(TRACK_COLORS[t.state], k)]
          break
        }
        case 'mute': {
          const t = s.tracks[role.track]
          out[i] = t.state === 'empty' ? [3, 3, 3] : t.muted ? [180, 0, 0] : [0, 40, 10]
          break
        }
        case 'control':
          out[i] = this.control(role.control, s, beat, blink)
          break
      }
    }
  }

  /** A control's key: lit while on, the beat on the tempo keys, the current choice in its colour. */
  private control(c: Control, s: SynthState, beat: number, blink: number): [number, number, number] {
    const pulse = Math.exp(-beat * 6)
    switch (c) {
      case 'transport': {
        if (!s.playing) return [30, 0, 0]
        // Every beat, the first of the bar brighter.
        const bar = Math.floor(((this.synth.loopPhase() * s.bars * 4) % 4) + 1e-6) === 0
        return [...scale(bar ? [255, 255, 255] : [0, 255, 80], 0.15 + 0.85 * pulse)]
      }
      case 'tap':
      case 'tempoUp':
      case 'tempoDown':
        return [...scale([255, 180, 0], 0.08 + (c === 'tap' ? 0.9 : 0.4) * pulse)]
      case 'metronome':
        return s.metronome ? [...scale([0, 200, 255], blink)] : [6, 10, 14]
      case 'soundPrev':
      case 'soundNext':
        return [...scale(SOUND_COLORS[SOUNDS[s.sound].id], 0.5)]
      case 'octaveDown':
      case 'octaveUp': {
        // Brighter the further from the middle octave, on the side it went.
        const k = (s.octave - 4) * (c === 'octaveUp' ? 1 : -1)
        return k > 0 ? [...scale([0, 200, 255], 0.25 + 0.25 * k)] : [6, 10, 14]
      }
      case 'effectMinus':
        return [...scale(EFFECT_COLORS[s.effects.minus], 0.6)]
      case 'effectPlus':
        return [...scale(EFFECT_COLORS[s.effects.plus], 0.6)]
      case 'effectsSwap':
        return [...scale(blink > 0.5 ? EFFECT_COLORS[s.effects.minus] : EFFECT_COLORS[s.effects.plus], 0.25)]
      case 'bars':
        return [...scale([0, 200, 255], s.bars / 4)]
      case 'volumeDown':
      case 'volumeUp':
        return [...scale([0, 220, 80], 0.1 + 0.6 * s.volume)]
      case 'lights':
        return s.lights === 'spectrum' ? [255, 0, 200] : [0, 200, 255]
      case 'muteAll':
        return s.tracks.some((t) => t.state !== 'empty') && s.tracks.every((t) => t.state === 'empty' || t.muted) ? [180, 0, 0] : [6, 10, 14]
      case 'undo':
      case 'clearAll':
        return s.tracks.some((t) => t.state !== 'empty') ? [40, 8, 0] : [6, 10, 14]
      case 'panic':
        return [30, 0, 0]
      default:
        return TOGGLES[c]?.(s) ? [0, 200, 255] : [6, 10, 14]
    }
  }

  /** The spectrum across the keyboard: low notes left, columns as high as they are loud. */
  private spectrum(out: [number, number, number][]) {
    this.synth.analyser.getByteFrequencyData(this.bins)
    const nyquist = this.synth.ctx.sampleRate / 2
    const columns = 16
    const levels = Array.from({ length: columns }, (_, c) => {
      const lo = 50 * 2 ** ((c / columns) * 8)
      const hi = 50 * 2 ** (((c + 1) / columns) * 8)
      const a = Math.floor((lo / nyquist) * this.bins.length)
      const b = Math.max(a + 1, Math.floor((hi / nyquist) * this.bins.length))
      let m = 0
      for (let k = a; k < b && k < this.bins.length; k++) m = Math.max(m, this.bins[k])
      return Math.max(0, (m - 90) / 150)
    })
    for (const k of KEY_LAYOUT) {
      const level = levels[Math.min(columns - 1, Math.floor(k.x + k.w / 2))]
      // Rows from the bottom (5) up.
      const height = (6 - k.row) / 6
      if (level * 1.05 < height - 1 / 6) continue
      const hue = (1 - height) * 0.33
      out[k.index] = hsv(hue, 1, Math.min(1, (level - (height - 1 / 6)) * 6) * 200)
    }
  }
}

function add(c: [number, number, number], d: RGB) {
  c[0] += d[0]
  c[1] += d[1]
  c[2] += d[2]
}

const clamp8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)))

function hsv(h: number, s: number, v: number): [number, number, number] {
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)
  switch (((i % 6) + 6) % 6) {
    case 0:
      return [v, t, p]
    case 1:
      return [q, v, p]
    case 2:
      return [p, v, t]
    case 3:
      return [p, q, v]
    case 4:
      return [t, p, v]
    default:
      return [v, p, q]
  }
}

/** The effect's colour; the pitch and the theremin change hue with the note. */
export function effectColor(effect: Effect, now: number, p: MagnetParams, x: number): RGB {
  if (effect === 'theremin') return hsv((Math.log2(p.thereminHz / 110) / 3) % 1, 1, 255)
  if (effect === 'pitch') return hsv(((p.bend / 2400 + 0.5 + x * 0.2) % 1 + 1) % 1, 1, 255)
  if (effect === 'echo') return hsv(0.48 + 0.04 * Math.sin(now * 3 - x * 12), 1, 255)
  return EFFECT_COLORS[effect]
}

/** The effect's rhythm on the keys: the wobble breathes, the gate strobes, the echo ripples. */
export function effectPulse(effect: Effect, now: number, p: MagnetParams, key: number): number {
  switch (effect) {
    case 'wobble':
      return 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(2 * Math.PI * p.wobbleRate * now))
    case 'gate':
      return (now * p.gateRate) % 1 < 0.5 ? 1 : 0.08
    case 'echo':
      return 0.5 + 0.5 * Math.sin(now * 8 - (KEY_LAYOUT[key].x + KEY_LAYOUT[key].row) * 0.9) ** 2
    case 'drive':
      return 0.7 + 0.3 * Math.random()
    default:
      return 1
  }
}
