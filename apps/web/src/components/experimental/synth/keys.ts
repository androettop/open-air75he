import { KEY_LAYOUT } from '@open-air75he/protocol'

/** What a key does in the synthesizer. */
export type KeyRole =
  | { kind: 'note'; /** Semitones above the current octave's C. */ semitone: number }
  | { kind: 'drum'; drum: number }
  | { kind: 'loop'; track: number }
  | { kind: 'mute'; track: number }
  | { kind: 'control'; control: Control }

export type Control =
  | 'transport'
  | 'metronome'
  | 'tap'
  | 'arp'
  | 'arpMode'
  | 'chord'
  | 'latch'
  | 'sustain'
  | 'octaveDown'
  | 'octaveUp'
  | 'soundPrev'
  | 'soundNext'
  | 'freeze'
  | 'undo'
  | 'effectMinus'
  | 'effectPlus'
  | 'effectsSwap'
  | 'clearAll'
  | 'muteAll'
  | 'tempoUp'
  | 'tempoDown'
  | 'bars'
  | 'quantize'
  | 'volumeDown'
  | 'volumeUp'
  | 'lights'
  | 'panic'
  | 'drone'

const INDEX = new Map(KEY_LAYOUT.map((k) => [k.name, k.index]))
const at = (name: string) => INDEX.get(name) ?? -1

/**
 * Two octaves laid out as a piano on the letters (as music trackers do): the bottom row and the
 * home row are the lower octave (white and black keys), the top letters and the numbers the upper.
 */
const NOTES: readonly [string, number][] = [
  ['Z', 0], ['S', 1], ['X', 2], ['D', 3], ['C', 4], ['V', 5], ['G', 6], ['B', 7], ['H', 8], ['N', 9], ['J', 10], ['M', 11],
  [',', 12], ['L', 13], ['.', 14], [';', 15], ['/', 16],
  ['Q', 12], ['2', 13], ['W', 14], ['3', 15], ['E', 16], ['R', 17], ['5', 18], ['T', 19], ['6', 20], ['Y', 21], ['7', 22], ['U', 23],
  ['I', 24], ['9', 25], ['O', 26], ['0', 27], ['P', 28], ['[', 29], ['=', 30], [']', 31],
]

/** Kick, snare, clap, closed hat, open hat, low tom, high tom, cowbell. */
export const DRUMS = ['kick', 'snare', 'clap', 'hat', 'openHat', 'tomLow', 'tomHigh', 'cowbell'] as const
export type Drum = (typeof DRUMS)[number]

export const LOOP_TRACKS = 4

const CONTROLS: readonly [string, Control][] = [
  ['Esc', 'transport'],
  ['`', 'metronome'],
  ['1', 'tap'],
  ['Tab', 'arp'],
  ['CapsLock', 'latch'],
  ['Space', 'sustain'],
  ['Left Shift', 'octaveDown'],
  ['Right Shift', 'octaveUp'],
  ['Down Arrow', 'octaveDown'],
  ['Up Arrow', 'octaveUp'],
  ['Left Arrow', 'soundPrev'],
  ['Right Arrow', 'soundNext'],
  ['Enter', 'freeze'],
  ['Backspace', 'undo'],
  ['A', 'arpMode'],
  ['K', 'chord'],
  ['F', 'drone'],
  ['PrintScreen', 'effectMinus'],
  ['Insert', 'effectPlus'],
  ["'", 'effectsSwap'],
  ['Delete', 'clearAll'],
  ['-', 'muteAll'],
  ['PageUp', 'tempoUp'],
  ['PageDown', 'tempoDown'],
  ['Home', 'bars'],
  ['End', 'quantize'],
  ['4', 'volumeDown'],
  ['8', 'volumeUp'],
  ['\\', 'lights'],
  ['Right Ctrl', 'lights'],
  ['Fn', 'panic'],
]

/** Keys that mute or unmute each loop track. */
const MUTES = ['Left Ctrl', 'Left Win', 'Left Alt', 'Right Alt']

/** The role of each key (by index), `undefined` for keys that do nothing. */
export const ROLES: readonly (KeyRole | undefined)[] = (() => {
  const roles: (KeyRole | undefined)[] = KEY_LAYOUT.map(() => undefined)
  for (const [name, semitone] of NOTES) roles[at(name)] = { kind: 'note', semitone }
  DRUMS.forEach((_, drum) => (roles[at(`F${drum + 1}`)] = { kind: 'drum', drum }))
  for (let track = 0; track < LOOP_TRACKS; track++) roles[at(`F${track + 9}`)] = { kind: 'loop', track }
  MUTES.forEach((name, track) => (roles[at(name)] = { kind: 'mute', track }))
  for (const [name, control] of CONTROLS) roles[at(name)] = { kind: 'control', control }
  return roles
})()

/** Keys that play each semitone above the octave's C (0..31). */
export const NOTE_KEYS: readonly number[][] = (() => {
  const keys: number[][] = Array.from({ length: 32 }, () => [])
  ROLES.forEach((r, i) => r?.kind === 'note' && keys[r.semitone].push(i))
  return keys
})()

/** Keys of each loop track. */
export const LOOP_KEYS = Array.from({ length: LOOP_TRACKS }, (_, t) => at(`F${t + 9}`))
export const MUTE_KEYS = MUTES.map(at)
export const DRUM_KEYS = DRUMS.map((_, d) => at(`F${d + 1}`))

export const isBlack = (semitone: number) => [1, 3, 6, 8, 10].includes(((semitone % 12) + 12) % 12)
