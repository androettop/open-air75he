/** A synthesizer sound: oscillators through a filter with its own envelope. */
export interface Sound {
  id: 'lead' | 'bass' | 'pad' | 'pluck' | 'bell' | 'organ'
  oscillators: { type: OscillatorType; /** Semitones. */ pitch: number; /** Cents. */ detune: number; gain: number }[]
  /** Frequency modulation (a bell): modulator at `ratio` × the note, `index` × the note deep. */
  fm?: { ratio: number; index: number; decay: number }
  /** Semitones added to every note. */
  transpose: number
  attack: number
  decay: number
  sustain: number
  release: number
  /** Filter cutoff (Hz) at rest and how many octaves its envelope opens it, decaying in `filterDecay` s. */
  cutoff: number
  q: number
  filterEnv: number
  filterDecay: number
  gain: number
}

export const SOUNDS: readonly Sound[] = [
  {
    id: 'lead',
    oscillators: [
      { type: 'sawtooth', pitch: 0, detune: -7, gain: 0.5 },
      { type: 'sawtooth', pitch: 0, detune: 7, gain: 0.5 },
      { type: 'square', pitch: -12, detune: 0, gain: 0.25 },
    ],
    transpose: 0,
    attack: 0.005,
    decay: 0.25,
    sustain: 0.7,
    release: 0.25,
    cutoff: 1400,
    q: 4,
    filterEnv: 2,
    filterDecay: 0.3,
    gain: 0.32,
  },
  {
    id: 'bass',
    oscillators: [
      { type: 'sawtooth', pitch: 0, detune: 0, gain: 0.6 },
      { type: 'square', pitch: -12, detune: 0, gain: 0.5 },
    ],
    transpose: -12,
    attack: 0.003,
    decay: 0.2,
    sustain: 0.55,
    release: 0.12,
    cutoff: 260,
    q: 6,
    filterEnv: 3,
    filterDecay: 0.18,
    gain: 0.5,
  },
  {
    id: 'pad',
    oscillators: [
      { type: 'sawtooth', pitch: 0, detune: -12, gain: 0.4 },
      { type: 'sawtooth', pitch: 0, detune: 12, gain: 0.4 },
      { type: 'triangle', pitch: 12, detune: 0, gain: 0.3 },
    ],
    transpose: 0,
    attack: 0.35,
    decay: 0.8,
    sustain: 0.8,
    release: 1.2,
    cutoff: 1100,
    q: 1,
    filterEnv: 0.7,
    filterDecay: 1.2,
    gain: 0.2,
  },
  {
    id: 'pluck',
    oscillators: [
      { type: 'square', pitch: 0, detune: 0, gain: 0.45 },
      { type: 'triangle', pitch: 12, detune: 3, gain: 0.4 },
    ],
    transpose: 12,
    attack: 0.002,
    decay: 0.28,
    sustain: 0,
    release: 0.2,
    cutoff: 900,
    q: 3,
    filterEnv: 3.2,
    filterDecay: 0.14,
    gain: 0.3,
  },
  {
    id: 'bell',
    oscillators: [{ type: 'sine', pitch: 0, detune: 0, gain: 1 }],
    fm: { ratio: 3.5, index: 4, decay: 0.9 },
    transpose: 12,
    attack: 0.002,
    decay: 1.6,
    sustain: 0,
    release: 1.2,
    cutoff: 9000,
    q: 0.7,
    filterEnv: 0,
    filterDecay: 0.1,
    gain: 0.35,
  },
  {
    id: 'organ',
    oscillators: [
      { type: 'sine', pitch: 0, detune: 0, gain: 0.5 },
      { type: 'sine', pitch: 12, detune: 2, gain: 0.35 },
      { type: 'sine', pitch: 19, detune: -2, gain: 0.2 },
      { type: 'sine', pitch: -12, detune: 0, gain: 0.3 },
    ],
    transpose: 0,
    attack: 0.01,
    decay: 0.1,
    sustain: 1,
    release: 0.08,
    cutoff: 6000,
    q: 0.7,
    filterEnv: 0,
    filterDecay: 0.1,
    gain: 0.28,
  },
]

/** What the magnet does, one per face. */
export const EFFECTS = ['filter', 'wobble', 'echo', 'pitch', 'gate', 'drive', 'theremin'] as const
export type Effect = (typeof EFFECTS)[number]
