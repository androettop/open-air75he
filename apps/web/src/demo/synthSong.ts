// What the demo keyboard's sensors read while the synthesizer is open: a song played on its keys
// (drums, bass and chords recorded into loops, then a melody and an arpeggio over them) and a
// magnet passed over the keys now and then. The synthesizer hears it as it would a real keyboard.

import { KEY_LAYOUT } from '@open-air75he/protocol'

/** Tempo the song is played at (the synthesizer's default). */
export const SONG_BPM = 100
/** Counts of a key bottomed out, and of the magnet at its closest (a few centimetres over the keys). */
const PRESS = 1400
const MAGNET = 280

interface Hit {
  key: number
  /** Beat it goes down at, and for how many beats. */
  at: number
  len: number
  velocity: number
}

interface Pass {
  from: number
  to: number
  /** −1 like the keys' magnets, +1 the other face. */
  polarity: 1 | -1
  /** Where it is (key units, rows) at `u` 0..1 of the pass. */
  path: (u: number) => { x: number; y: number }
}

const INDEX = new Map(KEY_LAYOUT.map((k) => [k.name, k.index]))
const hits: Hit[] = []
const press = (name: string, at: number, len = 0.3, velocity = 0.8) => hits.push({ key: INDEX.get(name) ?? 0, at, len, velocity })
const chord = (names: string[], at: number, len: number, velocity = 0.7) => names.forEach((n) => press(n, at, len, velocity))

// Loop 1 (from beat 0): drums. The loop key goes first: it starts the transport.
press('F9', -0.12)
for (let b = 0; b < 8; b += 0.5) press(b % 4 === 3.5 ? 'F5' : 'F4', b + 0.01, 0.1, b % 1 ? 0.45 : 0.7)
for (const b of [0, 1.5, 2.5, 4, 5.5, 6.5]) press('F1', b + 0.01, 0.12, 1)
for (const b of [1, 3, 5, 7]) press('F2', b + 0.01, 0.12, 0.85)
press('F3', 7.01, 0.12, 0.8)

// Loop 2 (bar 3): bass, Am F C G.
press('Right Arrow', 6.6, 0.3)
press('F10', 7.8)
for (const [i, key] of ['N', 'V', 'Z', 'B'].entries()) {
  const at = 8 + 2 * i
  press(key, at, 0.5, 0.95)
  press(key, at + 0.75, 0.4, 0.6)
  press(key, at + 1.5, 0.35, 0.75)
}

// Loop 3 (bar 5): pad chords.
press('Right Arrow', 14.6, 0.3)
press('F11', 15.8)
const CHORDS = [
  ['N', ',', '/'],
  ['V', 'N', ','],
  ['Z', 'C', 'B'],
  ['B', 'M', '.'],
]
CHORDS.forEach((c, i) => chord(c, 16 + 2 * i, 1.85, 0.6))

// A melody on the pluck, live (not recorded), three times.
press('Right Arrow', 22.6, 0.3)
const MELODY: [string, number, number][] = [
  ['Y', 0, 0.4], ['I', 0.5, 0.4], ['Y', 1, 0.4], ['T', 1.5, 0.4], ['E', 2, 0.9], ['W', 3, 0.4], ['E', 3.5, 0.4],
  ['T', 4, 1.3], ['E', 5.5, 0.4], ['W', 6, 0.4], ['Q', 6.5, 0.4], ['W', 7, 0.9],
]
for (const start of [24, 32, 48]) {
  for (const [key, at, len] of MELODY) press(key, start + at, len, 0.6 + 0.3 * Math.sin(at * 2.1) ** 2)
}

// An arpeggio of the chords (arpeggiator on with Tab).
press('Tab', 39.7, 0.3)
CHORDS.forEach((c, i) => chord(c, 40 + 2 * i, 1.9, 0.7))
press('Tab', 47.9, 0.3)

// The end: stop, hold each loop key to clear it, back to the first sound.
press('Esc', 64)
press('F9', 65, 1.8)
press('F10', 67, 1.8)
press('F11', 69, 1.8)
for (const b of [71, 71.6, 72.2]) press('Left Arrow', b, 0.3)

/** The song's length (beats): it starts over after it. */
const LENGTH = 75

const smooth = (u: number) => u * u * (3 - 2 * u)

const PASSES: Pass[] = [
  // Over the melody: the filter, opening as it goes from left to right.
  { from: 32, to: 40, polarity: -1, path: (u) => ({ x: 1.5 + 13 * smooth(u), y: 3.6 }) },
  // Over the arpeggio: the other face, the echo, from right to left.
  { from: 43.5, to: 48.5, polarity: 1, path: (u) => ({ x: 13 - 8 * u, y: 2.4 + 0.5 * Math.sin(u * 6) }) },
  // Over the last melody: the filter swept back and forth.
  { from: 48, to: 56, polarity: -1, path: (u) => ({ x: 7.5 + 5 * Math.sin(u * Math.PI * 4), y: 3.2 }) },
]

const CENTRES = KEY_LAYOUT.map((k) => ({ x: k.x + k.w / 2, y: k.row + 0.5 }))

/** Depth (0..1) of a hit at beat `b`; it goes down faster the harder it is played. */
function depth(h: Hit, b: number, beatMs: number) {
  const ms = (b - h.at) * beatMs
  if (ms < 0) return 0
  const down = 10 + (1 - h.velocity) * 55
  const held = h.len * beatMs
  if (ms < held) return Math.min(1, ms / down)
  return Math.max(0, 1 - (ms - held) / 35)
}

/** What each key's sensor reads `ms` after the song started (ADC counts, as `getField`). */
export function songField(ms: number, keys: number): number[] {
  const beatMs = 60_000 / SONG_BPM
  const b = ((ms / beatMs + 1) % LENGTH) - 1
  const field = Array.from({ length: keys }, () => (Math.random() - 0.5) * 4)
  for (const h of hits) {
    if (b < h.at || b > h.at + h.len + 0.2) continue
    field[h.key] -= PRESS * depth(h, b, beatMs)
  }
  for (const p of PASSES) {
    if (b < p.from || b > p.to) continue
    const u = (b - p.from) / (p.to - p.from)
    // It comes close and goes away at both ends of the pass.
    const strength = Math.min(1, u * 6, (1 - u) * 6)
    const { x, y } = p.path(u)
    for (const [i, c] of CENTRES.entries()) {
      if (i >= keys) break
      const d2 = (c.x - x) ** 2 + (c.y - y) ** 2
      field[i] += p.polarity * strength * (MAGNET * Math.exp(-d2 / 1.8) - 30 * Math.exp(-d2 / 8))
    }
  }
  return field.map(Math.round)
}
