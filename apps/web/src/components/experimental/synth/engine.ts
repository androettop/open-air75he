import type { Magnet } from './detect'
import { DRUMS, LOOP_TRACKS, ROLES, type Control } from './keys'
import { EFFECTS, SOUNDS, type Effect, type Sound } from './sounds'

/** How far ahead the scheduler plans (s) and how often it runs (ms). */
const LOOKAHEAD = 0.12
const TICK_MS = 25
const MAX_VOICES = 24
/** Holding a loop key this long clears it (s). */
const HOLD_CLEAR = 0.7
/** A loop recorded this close after a bar starts begins at that bar (beats): the player was late. */
const LATE = 0.3
/** Recorded notes snap to sixteenths. */
const GRID = 0.25
const ARP_STEP = 0.25
const ARP_GATE = 0.2
/** Smoothing of the magnet's parameters (s). */
const SMOOTH = 0.035

export type TrackState = 'empty' | 'armed' | 'recording' | 'playing' | 'overdub'
export const ARP_MODES = ['up', 'down', 'upDown', 'random'] as const
export type ArpMode = (typeof ARP_MODES)[number]
/** The keyboard's lights: reacting to what is played, a spectrum of the sound, or its own effect. */
export const LIGHT_MODES = ['react', 'spectrum', 'keyboard'] as const
export type LightMode = (typeof LIGHT_MODES)[number]
const BARS = [1, 2, 4]
/** C major / A minor: chords stay in the key. */
const SCALE = [0, 2, 4, 5, 7, 9, 11]

/** Something that sounded (for the lights). */
export type Hit = { kind: 'note'; note: number; sound: number; time: number } | { kind: 'drum'; drum: number; time: number }

interface NoteEvent {
  kind: 'note'
  /** Beat within the loop. */
  pos: number
  dur: number
  /** MIDI note. */
  note: number
  velocity: number
  sound: number
  /** Not played before this transport beat (it was just played live). */
  after: number
}

interface DrumEvent {
  kind: 'drum'
  pos: number
  drum: number
  velocity: number
  after: number
}

type LoopEvent = NoteEvent | DrumEvent

interface Track {
  state: TrackState
  muted: boolean
  layers: LoopEvent[][]
  /** Transport beats of the recording pass. */
  from: number
  to: number
}

export interface TrackView {
  state: TrackState
  muted: boolean
  layers: number
  events: number
}

/** The synthesizer's settings and state, for the page (changes produce a new object). */
export interface SynthState {
  sound: number
  octave: number
  arp: boolean
  arpMode: ArpMode
  chord: boolean
  drone: boolean
  lights: LightMode
  latch: boolean
  sustain: boolean
  freeze: boolean
  bpm: number
  bars: number
  metronome: boolean
  quantize: boolean
  playing: boolean
  volume: number
  effects: { plus: Effect; minus: Effect }
  tracks: TrackView[]
}

interface Voice {
  id: number
  note: number
  started: number
  oscillators: OscillatorNode[]
  amp: GainNode
  expression: GainNode
  filter: BiquadFilterNode
  release: number
  ended: boolean
}

const midiHz = (note: number) => 440 * 2 ** ((note - 69) / 12)
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const pick = <T>(list: readonly T[], x: number) => list[Math.min(list.length - 1, Math.floor(clamp(x) * list.length))]

/** The magnet's sound parameters. */
export interface MagnetParams {
  cutoff: number
  q: number
  wobble: number
  wobbleRate: number
  gate: number
  gateRate: number
  delaySend: number
  feedback: number
  delayBeats: number
  reverb: number
  drive: number
  bend: number
  vibrato: number
  theremin: number
  thereminHz: number
}

const BASE: MagnetParams = {
  cutoff: 20000,
  q: 0.7,
  wobble: 0,
  wobbleRate: 2,
  gate: 0,
  gateRate: 4,
  delaySend: 0.08,
  feedback: 0.3,
  delayBeats: 0.75,
  reverb: 0.16,
  drive: 0,
  bend: 0,
  vibrato: 0,
  theremin: 0,
  thereminHz: 440,
}

/** What `effect` makes of the base parameters with the magnet at `m` (strength faded in). */
function shape(effect: Effect, m: Magnet, p: MagnetParams, bps: number): MagnetParams {
  const s = m.strength
  // Faded in over the lower part of the strength, so it starts gently at the edge.
  const f = clamp(s * 2.2)
  const out = { ...p }
  switch (effect) {
    case 'filter': {
      const target = 120 * 2 ** (m.x * 7)
      out.cutoff = Math.exp(Math.log(p.cutoff) + (Math.log(target) - Math.log(p.cutoff)) * f)
      out.q = 0.7 + 11 * s
      break
    }
    case 'wobble':
      out.cutoff = Math.exp(Math.log(p.cutoff) + (Math.log(900) - Math.log(p.cutoff)) * f)
      out.wobble = 850 * f
      out.q = 3 + 9 * s
      out.wobbleRate = bps / pick([2, 1, 0.5, 1 / 3, 0.25], m.x)
      break
    case 'echo':
      out.delaySend = p.delaySend + 0.6 * f
      out.feedback = 0.3 + 0.55 * s
      out.delayBeats = pick([0.25, 0.5, 0.75, 1, 1.5], m.x)
      out.reverb = p.reverb + 0.5 * f
      break
    case 'pitch':
      out.bend = (0.5 - m.y) * 2 * 1200 * f
      out.vibrato = 30 * f
      break
    case 'gate':
      out.gate = f
      out.gateRate = bps / pick([1, 0.5, 0.25, 0.125], m.x)
      break
    case 'drive':
      out.drive = f
      out.cutoff = Math.exp(Math.log(p.cutoff) + (Math.log(2500 * 2 ** (m.x * 3)) - Math.log(p.cutoff)) * f * 0.6)
      break
    case 'theremin':
      out.theremin = 0.3 * f
      out.thereminHz = 110 * 2 ** (m.x * 3)
      out.vibrato = 10 * f
      break
  }
  return out
}

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return b
}

function impulse(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const b = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6
  }
  return b
}

function driveCurve(): Float32Array<ArrayBuffer> {
  const n = 1024
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    c[i] = Math.tanh(4 * x) / Math.tanh(4)
  }
  return c
}

/**
 * The synthesizer: Web Audio voices, drums and the magnet's effects, plus a transport with four
 * loop tracks and an arpeggiator. Keys come in by index (`press`, `release`, `pressure`) and the
 * magnet with `setMagnet`.
 */
export class Synth {
  readonly ctx: AudioContext
  readonly analyser: AnalyserNode
  private readonly noise: AudioBuffer
  private readonly synthBus: GainNode
  private readonly drumBus: GainNode
  private readonly filters: BiquadFilterNode[]
  private readonly wobbleGain: GainNode
  private readonly wobbleLfo: OscillatorNode
  private readonly driveDry: GainNode
  private readonly driveWet: GainNode
  private readonly gate: GainNode
  private readonly gateLfo: OscillatorNode
  private readonly gateDepth: GainNode
  private readonly delaySend: GainNode
  private readonly delay: DelayNode
  private readonly feedback: GainNode
  private readonly reverbSend: GainNode
  private readonly master: GainNode
  private readonly bend: ConstantSourceNode
  private readonly vibrato: GainNode
  private readonly vibratoLfo: OscillatorNode
  private readonly thereminOsc: OscillatorNode
  private readonly thereminGain: GainNode
  private readonly timer: ReturnType<typeof setInterval>

  private voices = new Map<number, Voice>()
  private nextVoice = 1
  private openHat: { gain: GainNode; at: number } | null = null

  private state: SynthState = {
    sound: 0,
    octave: 4,
    arp: false,
    arpMode: 'up',
    chord: false,
    drone: false,
    lights: 'react',
    latch: false,
    sustain: false,
    freeze: false,
    bpm: 100,
    bars: 2,
    metronome: false,
    quantize: true,
    playing: false,
    volume: 0.8,
    effects: { plus: 'echo', minus: 'filter' },
    tracks: [],
  }
  private readonly listeners = new Set<() => void>()
  private tracks: Track[] = Array.from({ length: LOOP_TRACKS }, () => ({ state: 'empty', muted: false, layers: [], from: 0, to: 0 }))
  /** Last track recorded on (for undo). */
  private lastTrack = -1

  /** Transport: time of beat 0, and how far the scheduler has planned (beats). */
  private origin: number
  private planned: number

  /** Live keys: what each one plays (a voice, or a note for the arpeggiator). */
  private live = new Map<number, LiveNote>()
  /** Notes let go but held by the sustain pedal or the latch. */
  private held: LiveNote[] = []
  private arpIndex = 0
  /** Keys that act when held (a loop key clears its track, Delete every track). */
  private holds = new Map<number, { at: number; done: boolean; action: () => void }>()
  /** Told of every note and drum, when it sounds. */
  onHit: ((hit: Hit) => void) | null = null
  private taps: number[] = []

  /** The drone's voices (a low C and its fifth), while on. */
  private droneVoices: number[] = []
  private magnet: Magnet | null = null
  private frozen: Magnet | null = null

  constructor() {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.ctx = ctx
    this.noise = noiseBuffer(ctx)

    this.synthBus = ctx.createGain()
    this.drumBus = ctx.createGain()
    this.drumBus.gain.value = 0.9
    const fxIn = ctx.createGain()
    this.synthBus.connect(fxIn)
    this.drumBus.connect(fxIn)

    // Two low-pass filters in a row (24 dB/oct), moved together by the magnet and the wobble.
    this.filters = [0, 1].map(() => {
      const f = ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = BASE.cutoff
      f.Q.value = BASE.q
      return f
    })
    fxIn.connect(this.filters[0]).connect(this.filters[1])
    this.wobbleLfo = ctx.createOscillator()
    this.wobbleLfo.type = 'sine'
    this.wobbleGain = ctx.createGain()
    this.wobbleGain.gain.value = 0
    this.wobbleLfo.connect(this.wobbleGain)
    for (const f of this.filters) this.wobbleGain.connect(f.frequency)

    // Drive: dry and distorted mixed.
    this.driveDry = ctx.createGain()
    this.driveWet = ctx.createGain()
    this.driveWet.gain.value = 0
    const shaper = ctx.createWaveShaper()
    shaper.curve = driveCurve()
    shaper.oversample = '2x'
    const shaperIn = ctx.createGain()
    shaperIn.gain.value = 2.5
    this.filters[1].connect(this.driveDry)
    this.filters[1].connect(shaperIn).connect(shaper).connect(this.driveWet)

    // Gate (stutter): a square wave on the volume.
    this.gate = ctx.createGain()
    this.driveDry.connect(this.gate)
    this.driveWet.connect(this.gate)
    this.gateLfo = ctx.createOscillator()
    this.gateLfo.type = 'square'
    this.gateDepth = ctx.createGain()
    this.gateDepth.gain.value = 0
    this.gateLfo.connect(this.gateDepth).connect(this.gate.gain)

    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    this.master = ctx.createGain()
    this.master.gain.value = this.state.volume
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 2048
    this.gate.connect(comp)

    // Echo, with its repeats darkened.
    this.delaySend = ctx.createGain()
    this.delaySend.gain.value = BASE.delaySend
    this.delay = ctx.createDelay(4)
    this.delay.delayTime.value = (BASE.delayBeats * 60) / this.state.bpm
    this.feedback = ctx.createGain()
    this.feedback.gain.value = BASE.feedback
    const tone = ctx.createBiquadFilter()
    tone.frequency.value = 3500
    this.gate.connect(this.delaySend).connect(this.delay).connect(tone).connect(this.feedback).connect(this.delay)
    tone.connect(comp)

    this.reverbSend = ctx.createGain()
    this.reverbSend.gain.value = BASE.reverb
    const reverb = ctx.createConvolver()
    reverb.buffer = impulse(ctx, 2.6)
    this.gate.connect(this.reverbSend).connect(reverb).connect(comp)

    comp.connect(this.master).connect(this.analyser).connect(ctx.destination)

    // Pitch bend and vibrato, shared by every voice (cents).
    this.bend = ctx.createConstantSource()
    this.bend.offset.value = 0
    this.vibratoLfo = ctx.createOscillator()
    this.vibratoLfo.frequency.value = 5.5
    this.vibrato = ctx.createGain()
    this.vibrato.gain.value = 0
    this.vibratoLfo.connect(this.vibrato)

    // The theremin: the magnet itself sings.
    this.thereminOsc = ctx.createOscillator()
    this.thereminOsc.type = 'triangle'
    this.thereminGain = ctx.createGain()
    this.thereminGain.gain.value = 0
    this.vibrato.connect(this.thereminOsc.detune)
    this.thereminOsc.connect(this.thereminGain).connect(this.synthBus)

    for (const n of [this.wobbleLfo, this.gateLfo, this.bend, this.vibratoLfo, this.thereminOsc]) n.start()

    this.origin = ctx.currentTime
    this.planned = 0
    this.state.tracks = this.trackViews()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  close() {
    clearInterval(this.timer)
    void this.ctx.close()
  }

  // Page state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = () => this.state

  private emit(change: Partial<SynthState> = {}) {
    this.state = { ...this.state, ...change, tracks: this.trackViews() }
    for (const l of this.listeners) l()
  }

  private trackViews(): TrackView[] {
    return this.tracks.map((t) => ({ state: t.state, muted: t.muted, layers: t.layers.length, events: t.layers.reduce((n, l) => n + l.length, 0) }))
  }

  /** The magnet as it acts now (frozen or live). */
  get activeMagnet(): Magnet | null {
    return this.state.freeze ? this.frozen : this.magnet
  }

  /** Where the transport is in the loop, 0..1 (0 when stopped). */
  loopPhase(): number {
    if (!this.state.playing) return 0
    const len = this.loopBeats
    return (((this.beatAt(this.ctx.currentTime) % len) + len) % len) / len
  }

  /** Progress of each track's recording pass (0..1), or null. */
  recordProgress(track: number): number | null {
    const t = this.tracks[track]
    if (t.state !== 'recording') return null
    return clamp((this.beatAt(this.ctx.currentTime) - t.from) / (t.to - t.from))
  }

  setSound(sound: number) {
    this.emit({ sound: (sound + SOUNDS.length) % SOUNDS.length })
  }

  setOctave(octave: number) {
    this.emit({ octave: clamp(octave, 1, 7) })
  }

  setVolume(volume: number) {
    this.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02)
    this.emit({ volume })
  }

  setBpm(bpm: number) {
    const now = this.ctx.currentTime
    const beat = this.beatAt(now)
    const planned = this.planned - beat
    const next = Math.round(clamp(bpm, 50, 200))
    // Same beat now, at the new speed.
    this.origin = now - (beat * 60) / next
    this.state = { ...this.state, bpm: next }
    this.planned = beat + planned
    this.emit()
    this.applyMagnet()
  }

  /** Loop length; only while every track is empty. */
  setBars(bars: number) {
    if (this.tracks.some((t) => t.state !== 'empty')) return
    this.emit({ bars })
  }

  setMetronome(metronome: boolean) {
    this.emit({ metronome })
  }

  setQuantize(quantize: boolean) {
    this.emit({ quantize })
  }

  setEffect(face: 'plus' | 'minus', effect: Effect) {
    this.emit({ effects: { ...this.state.effects, [face]: effect } })
    this.applyMagnet()
  }

  setArpMode(arpMode: ArpMode) {
    this.emit({ arpMode })
  }

  setChord(chord: boolean) {
    this.emit({ chord })
  }

  setLights(lights: LightMode) {
    this.emit({ lights })
  }

  clearAll() {
    for (let i = 0; i < this.tracks.length; i++) this.tracks[i] = { state: 'empty', muted: false, layers: [], from: 0, to: 0 }
    this.emit()
  }

  /** Mutes every playing track, or unmutes them all if they already are. */
  muteAll() {
    const used = this.tracks.filter((t) => t.state !== 'empty')
    const mute = used.some((t) => !t.muted)
    for (const t of used) t.muted = mute
    this.emit()
  }

  /** Silence: every note off, the latch and the pedal let go. */
  panic() {
    this.allNotesOff()
    this.droneVoices = []
    this.emit({ sustain: false, drone: false })
  }

  /** A low C and its fifth held on, in the current sound: something for the magnet to shape. */
  setDrone(drone: boolean) {
    const now = this.ctx.currentTime
    for (const v of this.droneVoices) this.noteOff(v, now)
    this.droneVoices = []
    if (drone) {
      const root = 12 * this.state.octave + SOUNDS[this.state.sound].transpose
      this.droneVoices = [root, root + 7].map((n) => this.noteOn(n, 0.6, this.state.sound, now))
    }
    this.emit({ drone })
  }

  setArp(arp: boolean) {
    if (!arp) this.arpIndex = 0
    this.emit({ arp })
  }

  setLatch(latch: boolean) {
    if (!latch && !this.state.sustain) this.releaseHeld()
    this.emit({ latch })
  }

  setFreeze(freeze: boolean) {
    this.frozen = freeze ? this.magnet : null
    this.emit({ freeze })
    this.applyMagnet()
  }

  setMuted(track: number, muted: boolean) {
    this.tracks[track].muted = muted
    this.emit()
  }

  clearTrack(track: number) {
    this.tracks[track] = { state: 'empty', muted: false, layers: [], from: 0, to: 0 }
    this.emit()
  }

  /** Removes the last pass recorded on the last track played into. */
  undo() {
    const t = this.tracks[this.lastTrack]
    if (!t || !t.layers.length) return
    t.layers.pop()
    if (t.state === 'overdub') t.state = 'playing'
    if (!t.layers.length || t.state === 'recording' || t.state === 'armed') this.clearTrack(this.lastTrack)
    else this.emit()
  }

  // Transport

  private get loopBeats() {
    return this.state.bars * 4
  }

  private beatAt(time: number) {
    return ((time - this.origin) * this.state.bpm) / 60
  }

  private timeAt(beat: number) {
    return this.origin + (beat * 60) / this.state.bpm
  }

  play() {
    if (this.state.playing) return
    // Beat 0 now: loops start at their beginning.
    this.origin = this.ctx.currentTime + 0.03
    this.planned = 0
    this.emit({ playing: true })
  }

  stop() {
    if (!this.state.playing) return
    for (const [i, t] of this.tracks.entries()) {
      if (t.state === 'armed') this.tracks[i] = { ...t, state: 'empty' }
      else if (t.state === 'recording') t.state = t.layers.some((l) => l.length) ? 'playing' : 'empty'
      else if (t.state === 'overdub') t.state = 'playing'
      if (t.state === 'empty') t.layers = []
    }
    this.allNotesOff()
    this.emit({ playing: false })
  }

  /** A loop key: record, close, overdub or stop overdubbing (holding it clears the track). */
  tapTrack(track: number) {
    const t = this.tracks[track]
    const now = this.ctx.currentTime
    this.lastTrack = track
    switch (t.state) {
      case 'empty': {
        if (!this.state.playing) this.play()
        const beat = Math.max(0, this.beatAt(now))
        const bar = Math.floor(beat / 4) * 4
        const from = !this.state.playing || beat - bar < LATE ? bar : bar + 4
        t.from = from
        t.to = from + this.loopBeats
        t.layers = [[]]
        t.state = beat >= from - GRID / 2 ? 'recording' : 'armed'
        break
      }
      case 'armed':
        t.state = 'empty'
        t.layers = []
        break
      case 'recording':
        t.state = t.layers.some((l) => l.length) ? 'playing' : 'empty'
        if (t.state === 'empty') t.layers = []
        break
      case 'playing':
        t.layers.push([])
        t.muted = false
        t.state = 'overdub'
        break
      case 'overdub':
        if (!t.layers[t.layers.length - 1]?.length) t.layers.pop()
        t.state = 'playing'
        break
    }
    this.emit()
  }

  private tick() {
    const now = this.ctx.currentTime
    const beat = this.beatAt(now)
    let changed = false

    // Keys held long enough.
    for (const k of this.holds.values()) {
      if (!k.done && now - k.at >= HOLD_CLEAR) {
        k.done = true
        k.action()
      }
    }

    if (this.state.playing) {
      for (const t of this.tracks) {
        if (t.state === 'armed' && beat >= t.from - GRID / 2) {
          t.state = 'recording'
          changed = true
        }
        if (t.state === 'recording' && beat >= t.to - GRID / 2) {
          t.state = t.layers.some((l) => l.length) ? 'playing' : 'empty'
          if (t.state === 'empty') t.layers = []
          changed = true
        }
      }
    }

    const until = this.beatAt(now + LOOKAHEAD)
    const from = Math.max(this.planned, beat - 0.05)
    if (until > from) {
      if (this.state.playing) {
        this.planLoops(from, until)
        if (this.state.metronome) this.planClicks(from, until)
      }
      if (this.state.arp) this.planArp(from, until)
      this.planned = until
    }
    if (changed) this.emit()
  }

  private planLoops(from: number, until: number) {
    const len = this.loopBeats
    for (const t of this.tracks) {
      if (t.muted || (t.state !== 'playing' && t.state !== 'overdub')) continue
      for (const layer of t.layers) {
        for (const e of layer) {
          let at = Math.floor(from / len) * len + e.pos
          if (at < from) at += len
          for (; at < until; at += len) {
            if (at < e.after) continue
            const time = this.timeAt(at)
            if (e.kind === 'drum') this.drum(e.drum, e.velocity, time)
            else {
              const v = this.noteOn(e.note, e.velocity, e.sound, time)
              this.noteOff(v, this.timeAt(at + e.dur))
            }
          }
        }
      }
    }
  }

  private planClicks(from: number, until: number) {
    for (let b = Math.ceil(from); b < until; b++) this.click(b % 4 === 0, this.timeAt(b))
  }

  /** The arpeggiator: the held notes going up, over two octaves, one per sixteenth. */
  private planArp(from: number, until: number) {
    const notes = [...new Set([...this.live.values(), ...this.held].flatMap((n) => n.notes))].sort((a, b) => a - b)
    if (!notes.length) {
      this.arpIndex = 0
      return
    }
    const up = [...notes, ...notes.map((n) => n + 12)]
    const run = { up, down: [...up].reverse(), upDown: [...up, ...up.slice(1, -1).reverse()], random: up }[this.state.arpMode]
    for (let b = Math.ceil(from / ARP_STEP) * ARP_STEP; b < until; b += ARP_STEP) {
      const note = this.state.arpMode === 'random' ? run[Math.floor(Math.random() * run.length)] : run[this.arpIndex++ % run.length]
      const time = this.timeAt(b)
      const accent = Math.round(b / ARP_STEP) % 4 === 0
      const velocity = accent ? 0.85 : 0.6
      const v = this.noteOn(note, velocity, this.state.sound, time)
      this.noteOff(v, this.timeAt(b + ARP_GATE))
      this.recordNote(note, velocity, b)?.close(b + ARP_GATE)
    }
  }

  // Recording

  /** Tracks recording now (at transport beat `beat`). */
  private recording(beat: number) {
    if (!this.state.playing) return []
    return this.tracks.filter((t) => t.state === 'overdub' || (t.state === 'recording' && beat >= t.from - GRID / 2) || (t.state === 'armed' && beat >= t.from - GRID / 2))
  }

  private snap(beat: number) {
    return this.state.quantize ? Math.round(beat / GRID) * GRID : beat
  }

  private recordNote(note: number, velocity: number, beat: number): RecordingNote | null {
    const tracks = this.recording(beat)
    if (!tracks.length) return null
    const len = this.loopBeats
    const at = this.snap(beat)
    const events = tracks.map((t) => {
      const e: NoteEvent = { kind: 'note', pos: ((at % len) + len) % len, dur: GRID, note, velocity, sound: this.state.sound, after: at + len / 2 }
      t.layers[t.layers.length - 1].push(e)
      return e
    })
    this.emit()
    return {
      close: (end: number) => {
        for (const e of events) e.dur = clamp(end - at, 0.05, len - 0.05)
      },
    }
  }

  private recordDrum(drum: number, velocity: number, beat: number) {
    const tracks = this.recording(beat)
    if (!tracks.length) return
    const len = this.loopBeats
    const at = this.snap(beat)
    for (const t of tracks) t.layers[t.layers.length - 1].push({ kind: 'drum', pos: ((at % len) + len) % len, drum, velocity, after: at + len / 2 })
    this.emit()
  }

  // Keys

  press(index: number, velocity: number) {
    const role = ROLES[index]
    if (!role) return
    const now = this.ctx.currentTime
    switch (role.kind) {
      case 'note': {
        const root = 12 * (this.state.octave + 1) + role.semitone + SOUNDS[this.state.sound].transpose
        const notes = this.state.chord ? triad(root, role.semitone) : [root]
        // A new chord after letting go replaces what the latch held.
        if (this.state.latch && this.live.size === 0) this.releaseHeld()
        const beat = this.beatAt(now)
        if (this.state.arp) {
          this.live.set(index, { notes, voices: [], record: [] })
        } else {
          const voices = notes.map((n) => this.noteOn(n, velocity, this.state.sound, now))
          const record = notes.map((n) => this.recordNote(n, velocity, beat)).filter((x) => x !== null)
          this.live.set(index, { notes, voices, record })
        }
        break
      }
      case 'drum':
        this.drum(role.drum, velocity, now)
        this.recordDrum(role.drum, velocity, this.beatAt(now))
        break
      case 'loop':
        this.holds.set(index, { at: now, done: false, action: () => this.clearTrack(role.track) })
        this.tapTrack(role.track)
        break
      case 'mute':
        if (this.tracks[role.track].state !== 'empty') this.setMuted(role.track, !this.tracks[role.track].muted)
        break
      case 'control':
        if (role.control === 'clearAll') this.holds.set(index, { at: now, done: false, action: () => this.clearAll() })
        else this.control(role.control, true)
        break
    }
  }

  release(index: number) {
    const role = ROLES[index]
    if (!role) return
    this.holds.delete(index)
    if (role.kind === 'control') this.control(role.control, false)
    if (role.kind !== 'note') return
    const n = this.live.get(index)
    if (!n) return
    this.live.delete(index)
    if (this.state.latch || this.state.sustain) {
      this.held.push(n)
      return
    }
    this.end(n)
  }

  /** How deep a held key is (0..1): a lighter touch is softer and darker. */
  pressure(index: number, depth: number) {
    const t = this.ctx.currentTime
    for (const id of this.live.get(index)?.voices ?? []) {
      const v = this.voices.get(id)
      if (!v || v.ended) continue
      v.expression.gain.setTargetAtTime(0.45 + 0.55 * depth, t, 0.03)
      v.filter.detune.setTargetAtTime((depth - 1) * 2000, t, 0.03)
    }
  }

  /** Every key up (the readings stopped). */
  releaseAll() {
    for (const i of [...this.live.keys()]) this.release(i)
    this.holds.clear()
    if (this.state.sustain) this.emit({ sustain: false })
    if (!this.state.latch) this.releaseHeld()
  }

  private end(n: LiveNote) {
    const now = this.ctx.currentTime
    for (const v of n.voices) this.noteOff(v, now)
    const beat = this.beatAt(now)
    for (const r of n.record) r.close(beat)
  }

  private releaseHeld() {
    for (const n of this.held) this.end(n)
    this.held = []
  }

  private control(c: Control, down: boolean) {
    if (c === 'sustain') {
      this.emit({ sustain: down })
      if (!down && !this.state.latch) this.releaseHeld()
      return
    }
    if (!down) return
    switch (c) {
      case 'transport':
        if (this.state.playing) this.stop()
        else this.play()
        break
      case 'metronome':
        this.setMetronome(!this.state.metronome)
        break
      case 'tap': {
        const now = this.ctx.currentTime
        this.taps = [...this.taps.filter((t) => now - t < 2.5), now].slice(-5)
        if (this.taps.length >= 3) {
          const gaps = this.taps.slice(1).map((t, i) => t - this.taps[i])
          this.setBpm(60 / (gaps.reduce((a, b) => a + b, 0) / gaps.length))
        }
        this.click(this.taps.length === 1, now)
        break
      }
      case 'arp':
        this.setArp(!this.state.arp)
        break
      case 'latch':
        this.setLatch(!this.state.latch)
        break
      case 'octaveDown':
        this.setOctave(this.state.octave - 1)
        break
      case 'octaveUp':
        this.setOctave(this.state.octave + 1)
        break
      case 'soundPrev':
        this.setSound(this.state.sound - 1)
        break
      case 'soundNext':
        this.setSound(this.state.sound + 1)
        break
      case 'freeze':
        this.setFreeze(!this.state.freeze)
        break
      case 'undo':
        this.undo()
        break
      case 'arpMode':
        this.setArpMode(ARP_MODES[(ARP_MODES.indexOf(this.state.arpMode) + 1) % ARP_MODES.length])
        break
      case 'chord':
        this.setChord(!this.state.chord)
        break
      case 'drone':
        this.setDrone(!this.state.drone)
        break
      case 'effectMinus':
      case 'effectPlus': {
        const face = c === 'effectPlus' ? 'plus' : 'minus'
        this.setEffect(face, EFFECTS[(EFFECTS.indexOf(this.state.effects[face]) + 1) % EFFECTS.length])
        break
      }
      case 'effectsSwap':
        this.emit({ effects: { plus: this.state.effects.minus, minus: this.state.effects.plus } })
        this.applyMagnet()
        break
      case 'muteAll':
        this.muteAll()
        break
      case 'tempoUp':
        this.setBpm(this.state.bpm + 5)
        break
      case 'tempoDown':
        this.setBpm(this.state.bpm - 5)
        break
      case 'bars':
        this.setBars(BARS[(BARS.indexOf(this.state.bars) + 1) % BARS.length])
        break
      case 'quantize':
        this.setQuantize(!this.state.quantize)
        break
      case 'volumeDown':
        this.setVolume(Math.round(clamp(this.state.volume - 0.1) * 10) / 10)
        break
      case 'volumeUp':
        this.setVolume(Math.round(clamp(this.state.volume + 0.1) * 10) / 10)
        break
      case 'lights':
        this.setLights(LIGHT_MODES[(LIGHT_MODES.indexOf(this.state.lights) + 1) % LIGHT_MODES.length])
        break
      case 'panic':
        this.panic()
        break
      case 'clearAll':
        this.clearAll()
        break
    }
  }

  // The magnet

  setMagnet(m: Magnet | null) {
    this.magnet = m
    if (!this.state.freeze) this.applyMagnet()
  }

  /** The parameters the magnet leads to now. */
  params(): MagnetParams {
    const m = this.activeMagnet
    if (!m) return BASE
    return shape(m.polarity > 0 ? this.state.effects.plus : this.state.effects.minus, m, BASE, this.state.bpm / 60)
  }

  private applyMagnet() {
    const p = this.params()
    const t = this.ctx.currentTime
    const set = (param: AudioParam, v: number, smooth = SMOOTH) => param.setTargetAtTime(v, t, smooth)
    for (const f of this.filters) {
      set(f.frequency, p.cutoff)
      set(f.Q, p.q / 2)
    }
    set(this.wobbleGain.gain, p.wobble)
    set(this.wobbleLfo.frequency, p.wobbleRate, 0.1)
    // Gate: a square between full and (1 − depth).
    set(this.gate.gain, 1 - p.gate / 2)
    set(this.gateDepth.gain, p.gate / 2)
    set(this.gateLfo.frequency, p.gateRate, 0.1)
    set(this.delaySend.gain, p.delaySend)
    set(this.feedback.gain, p.feedback)
    set(this.delay.delayTime, (p.delayBeats * 60) / this.state.bpm, 0.15)
    set(this.reverbSend.gain, p.reverb)
    set(this.driveDry.gain, 1 - 0.6 * p.drive)
    set(this.driveWet.gain, 0.7 * p.drive)
    set(this.bend.offset, p.bend)
    set(this.vibrato.gain, p.vibrato)
    set(this.thereminGain.gain, p.theremin, 0.05)
    set(this.thereminOsc.frequency, p.thereminHz, 0.06)
  }

  // Sound

  private noteOn(note: number, velocity: number, soundIndex: number, time: number): number {
    const ctx = this.ctx
    const s: Sound = SOUNDS[soundIndex] ?? SOUNDS[0]
    const at = Math.max(time, ctx.currentTime)
    if (this.voices.size >= MAX_VOICES) {
      const oldest = [...this.voices.values()].sort((a, b) => a.started - b.started)[0]
      this.kill(oldest, at)
    }
    const hz = midiHz(note)
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = s.q
    const top = Math.min(18000, s.cutoff * 2 ** (s.filterEnv * (0.4 + 0.6 * velocity)))
    filter.frequency.setValueAtTime(top, at)
    filter.frequency.setTargetAtTime(s.cutoff * (0.7 + 0.6 * velocity), at + s.attack, s.filterDecay / 3)
    const amp = ctx.createGain()
    const peak = s.gain * (0.25 + 0.75 * velocity * velocity)
    amp.gain.setValueAtTime(0, at)
    amp.gain.linearRampToValueAtTime(peak, at + s.attack)
    amp.gain.setTargetAtTime(peak * s.sustain, at + s.attack, s.decay / 3)
    const expression = ctx.createGain()
    filter.connect(amp).connect(expression).connect(this.synthBus)

    const oscillators = s.oscillators.map((o) => {
      const osc = ctx.createOscillator()
      osc.type = o.type
      osc.frequency.value = hz * 2 ** (o.pitch / 12)
      osc.detune.value = o.detune
      this.bend.connect(osc.detune)
      this.vibrato.connect(osc.detune)
      const g = ctx.createGain()
      g.gain.value = o.gain
      osc.connect(g).connect(filter)
      osc.start(at)
      return osc
    })
    if (s.fm) {
      const mod = ctx.createOscillator()
      mod.frequency.value = hz * s.fm.ratio
      const depth = ctx.createGain()
      depth.gain.setValueAtTime(hz * s.fm.index * (0.5 + velocity), at)
      depth.gain.setTargetAtTime(hz * 0.2, at, s.fm.decay / 3)
      mod.connect(depth)
      for (const o of oscillators) depth.connect(o.frequency)
      mod.start(at)
      oscillators.push(mod)
    }
    this.onHit?.({ kind: 'note', note, sound: soundIndex, time: at })
    const id = this.nextVoice++
    const voice: Voice = { id, note, started: at, oscillators, amp, expression, filter, release: s.release, ended: false }
    this.voices.set(id, voice)
    oscillators[0].onended = () => this.cleanup(voice)
    if (s.sustain === 0) {
      // Plucked: it dies away on its own.
      const end = at + s.attack + s.decay * 2.5
      for (const o of oscillators) o.stop(end + 0.05)
    }
    return id
  }

  private noteOff(id: number, time: number) {
    const v = this.voices.get(id)
    if (!v || v.ended) return
    const at = Math.max(time, this.ctx.currentTime)
    v.ended = true
    v.amp.gain.cancelScheduledValues(at)
    v.amp.gain.setTargetAtTime(0, at, v.release / 4)
    const end = at + v.release * 1.6 + 0.05
    for (const o of v.oscillators) {
      try {
        o.stop(end)
      } catch {
        // Already stopped (a pluck).
      }
    }
  }

  /** Unhooks a finished voice from the shared pitch controls. */
  private cleanup(v: Voice) {
    this.voices.delete(v.id)
    for (const o of v.oscillators) {
      try {
        this.bend.disconnect(o.detune)
        this.vibrato.disconnect(o.detune)
      } catch {
        // Not connected (the bell's modulator).
      }
    }
  }

  private kill(v: Voice, at: number) {
    v.amp.gain.cancelScheduledValues(at)
    v.amp.gain.setTargetAtTime(0, at, 0.005)
    for (const o of v.oscillators) {
      try {
        o.stop(at + 0.03)
      } catch {
        // Already stopped.
      }
    }
    this.voices.delete(v.id)
  }

  allNotesOff() {
    const now = this.ctx.currentTime
    for (const v of this.voices.values()) this.kill(v, now)
    this.voices.clear()
    this.live.clear()
    this.held = []
  }

  private noiseSource(at: number, dur: number) {
    const src = this.ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    src.start(at, Math.random() * 0.5)
    src.stop(at + dur)
    return src
  }

  private env(at: number, peak: number, decay: number) {
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(peak, at)
    g.gain.exponentialRampToValueAtTime(0.001, at + decay)
    g.connect(this.drumBus)
    return g
  }

  private tone(type: OscillatorType, at: number, from: number, to: number, sweep: number, out: AudioNode, dur: number) {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(from, at)
    o.frequency.exponentialRampToValueAtTime(to, at + sweep)
    o.connect(out)
    o.start(at)
    o.stop(at + dur)
  }

  drum(drum: number, velocity: number, time: number) {
    const ctx = this.ctx
    const at = Math.max(time, ctx.currentTime)
    const v = 0.3 + 0.7 * velocity
    const name = DRUMS[drum]
    this.onHit?.({ kind: 'drum', drum, time: at })
    const filtered = (type: BiquadFilterType, hz: number, q: number, out: AudioNode) => {
      const f = ctx.createBiquadFilter()
      f.type = type
      f.frequency.value = hz
      f.Q.value = q
      f.connect(out)
      return f
    }
    switch (name) {
      case 'kick':
        this.tone('sine', at, 160, 42, 0.12, this.env(at, 1.1 * v, 0.45), 0.5)
        this.noiseSource(at, 0.01).connect(filtered('lowpass', 2000, 0.7, this.env(at, 0.3 * v, 0.01)))
        break
      case 'snare':
        this.tone('triangle', at, 220, 160, 0.05, this.env(at, 0.5 * v, 0.12), 0.15)
        this.noiseSource(at, 0.25).connect(filtered('highpass', 1200, 0.7, this.env(at, 0.6 * v, 0.2)))
        break
      case 'clap': {
        const out = this.env(at + 0.02, 0.7 * v, 0.25)
        const band = filtered('bandpass', 1400, 1.2, out)
        this.noiseSource(at + 0.02, 0.3).connect(band)
        for (const d of [0, 0.01]) this.noiseSource(at + d, 0.008).connect(filtered('bandpass', 1400, 1.2, this.env(at + d, 0.6 * v, 0.01)))
        break
      }
      case 'hat':
        this.chokeHat(at)
        this.noiseSource(at, 0.08).connect(filtered('highpass', 7000, 0.7, this.env(at, 0.35 * v, 0.05)))
        break
      case 'openHat': {
        this.chokeHat(at)
        const g = this.env(at, 0.3 * v, 0.4)
        this.noiseSource(at, 0.45).connect(filtered('highpass', 6500, 0.7, g))
        this.openHat = { gain: g, at }
        break
      }
      case 'tomLow':
      case 'tomHigh': {
        const hz = name === 'tomLow' ? 110 : 170
        this.tone('sine', at, hz * 1.6, hz, 0.08, this.env(at, 0.8 * v, 0.35), 0.4)
        break
      }
      case 'cowbell': {
        const out = filtered('bandpass', 800, 2, this.env(at, 0.35 * v, 0.3))
        this.tone('square', at, 540, 540, 0.3, out, 0.32)
        this.tone('square', at, 800, 800, 0.3, out, 0.32)
        break
      }
    }
  }

  /** A closed hat cuts the open one. */
  private chokeHat(at: number) {
    if (!this.openHat || at < this.openHat.at) return
    this.openHat.gain.gain.cancelScheduledValues(at)
    this.openHat.gain.gain.setTargetAtTime(0, at, 0.01)
    this.openHat = null
  }

  private click(accent: boolean, time: number) {
    const at = Math.max(time, this.ctx.currentTime)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(accent ? 0.35 : 0.2, at)
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.05)
    g.connect(this.master)
    this.tone('square', at, accent ? 1760 : 1320, accent ? 1760 : 1320, 0.05, g, 0.06)
  }
}

interface RecordingNote {
  close: (endBeat: number) => void
}

/** A key's notes (one, or a chord): their voices (none under the arpeggiator) and what records them. */
interface LiveNote {
  notes: number[]
  voices: number[]
  record: RecordingNote[]
}

/** The chord of the scale on `semitone` (a major one on the black keys), from `root`. */
function triad(root: number, semitone: number): number[] {
  const degree = SCALE.indexOf(((semitone % 12) + 12) % 12)
  if (degree < 0) return [root, root + 4, root + 7]
  const step = (k: number) => SCALE[(degree + k) % 7] + 12 * Math.floor((degree + k) / 7) - SCALE[degree]
  return [root, root + step(2), root + step(4)]
}

