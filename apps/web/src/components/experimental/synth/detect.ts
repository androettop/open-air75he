import { KEY_LAYOUT } from '@open-air75he/protocol'

/**
 * Tells key presses from a magnet in the keyboard's field readings (ADC counts relative to rest,
 * negative as when a key goes down, ~−1400 bottomed out).
 *
 * - A press moves one key's own magnet: a big negative reading on that key alone, its neighbours
 *   (beyond a pressed neighbour) near zero.
 * - A magnet over the keys is weaker than a press and always reaches several keys, falling off
 *   smoothly around its centre, with either polarity.
 */

/** Full travel in counts (depth 1). */
const FULL_PRESS = 1400
/** A press: at least this deep (counts, ~30 % of the travel; a magnet reads less)… */
const PRESS_ON = 420
/** …and this many times stronger than what its neighbours read (a magnet falls off far slower). */
const PRESS_RATIO = 3
/** Released when it comes back above this (counts). */
const PRESS_OFF = 220
/** A magnet must reach at least this many keys. */
const MAGNET_KEYS = 2
/** Readings in a row a magnet must be seen before it counts (a key on its way down is not one). */
const MAGNET_SETTLE = 3
/** Readings without a magnet before it is gone (readings are ~20 ms apart). */
const MAGNET_LINGER = 3
/** A key pressed or let go this recently (ms) is still moving: not the magnet. */
const MOVING_MS = 120

interface Neighbour {
  index: number
  /** Key centres, in key units (x) and rows (y). */
  x: number
  y: number
  near: number[]
}

const KEYS: readonly Neighbour[] = KEY_LAYOUT.map((k) => ({ index: k.index, x: k.x + k.w / 2, y: k.row + 0.5, near: [] }))
for (const a of KEYS) {
  for (const b of KEYS) {
    if (a === b) continue
    const dy = Math.abs(a.y - b.y)
    // Next to it on its row, or over and under it (wide keys reach further).
    const reach = (KEY_LAYOUT[a.index].w + KEY_LAYOUT[b.index].w) / 2 + 0.35
    if (dy < 1.5 && Math.abs(a.x - b.x) <= reach) a.near.push(b.index)
  }
}

const median = (values: number[]) => {
  if (!values.length) return 0
  const s = [...values].sort((p, q) => p - q)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface Magnet {
  /** Centre over the keyboard, 0..1 left to right and top to bottom. */
  x: number
  y: number
  /** 0..1 (1 at the sensitivity's full scale). */
  strength: number
  /** +1: opposite to the keys' magnets; −1: like them. */
  polarity: 1 | -1
  /** Keys it reaches. */
  keys: number
}

const EMPTY: readonly number[] = []

type Found = Magnet & { reached: Set<number> }

export interface Frame {
  /** Keys that went down in this reading, with how hard (0..1, from how fast). */
  down: { index: number; velocity: number }[]
  /** Keys that came back up. */
  up: number[]
  /** Depth of every pressed key, 0..1. */
  depth: Map<number, number>
  /** What the magnet does now (null: no magnet). */
  magnet: Magnet | null
  /** The magnet's field on the keys it reaches (0 elsewhere, all 0 without a magnet), for drawing. */
  field: readonly number[]
}

export class Detector {
  private pressed = new Map<number, number>()
  private last: readonly number[] = []
  private lastAt = 0
  private magnet: Magnet | null = null
  private missing = 0
  private seen = 0
  /** When each key last went down or up. */
  private moved = new Map<number, number>()

  /** Counts for full magnet strength. */
  full = 400
  /** Counts below which a key isn't reached by the magnet (above sensor noise and press crosstalk). */
  threshold = 30

  setFull(full: number) {
    this.full = full
  }

  /** Releases every key (readings stopped). */
  reset(): number[] {
    const up = [...this.pressed.keys()]
    this.pressed.clear()
    this.magnet = null
    this.seen = 0
    this.moved.clear()
    this.last = []
    return up
  }

  read(field: readonly number[], now: number): Frame {
    const dt = Math.max(4, now - this.lastAt)
    const down: Frame['down'] = []
    const up: number[] = []
    const local: number[] = []
    // Under a magnet like the keys' own, a press must go deeper than the magnet reads.
    const m = this.magnet?.polarity === -1 ? this.magnet : null
    const under = (k: Neighbour) => m !== null && (k.x - m.x * 16) ** 2 + (k.y - m.y * 6) ** 2 < 2.5 ** 2

    for (const k of KEYS) {
      const v = field[k.index] ?? 0
      // What its neighbours read, without other pressed keys (a chord).
      const around = median(k.near.filter((j) => !this.pressed.has(j) && (field[j] ?? 0) > -PRESS_ON * 1.5).map((j) => field[j] ?? 0))
      local[k.index] = around
      const excess = v - Math.min(0, around)
      if (this.pressed.has(k.index)) {
        if (v > -PRESS_OFF || excess > -PRESS_OFF) {
          this.pressed.delete(k.index)
          this.moved.set(k.index, now)
          up.push(k.index)
        } else {
          this.pressed.set(k.index, Math.min(1, -excess / FULL_PRESS))
        }
      } else if (v < -PRESS_ON * (under(k) ? 2 : 1) && excess < -PRESS_ON && -v > PRESS_RATIO * Math.abs(around)) {
        const depth = Math.min(1, -excess / FULL_PRESS)
        const before = Math.min(1, Math.max(0, -((this.last[k.index] ?? 0) - Math.min(0, around)) / FULL_PRESS))
        // Travel per ms: a hard press goes all the way between two readings.
        const speed = (depth - before) / dt
        down.push({ index: k.index, velocity: Math.min(1, 0.3 + (0.7 * speed) / 0.05) })
        this.pressed.set(k.index, depth)
        this.moved.set(k.index, now)
      }
    }

    // The magnet: the field with the pressed keys replaced by their surroundings.
    const rest = field.map((v, i) => (this.pressed.has(i) ? (local[i] ?? 0) : v))
    const found = this.findMagnet(rest, now)
    if (found) {
      this.seen++
      this.missing = 0
      if (this.magnet || this.seen >= MAGNET_SETTLE) this.magnet = { x: found.x, y: found.y, strength: found.strength, polarity: found.polarity, keys: found.keys }
    } else {
      this.seen = 0
      if (this.magnet && ++this.missing > MAGNET_LINGER) this.magnet = null
    }
    this.last = field
    this.lastAt = now
    // Only a magnet is drawn: nothing while there is none, and only the keys it reaches.
    const shown = this.magnet && found ? rest.map((v, i) => (found.reached.has(i) ? v : 0)) : EMPTY
    return { down, up, depth: new Map(this.pressed), magnet: this.magnet, field: shown }
  }

  private findMagnet(field: readonly number[], now: number): Found | null {
    const pressedNear = (i: number) => KEYS[i].near.some((j) => this.pressed.has(j))
    const moving = (i: number) => now - (this.moved.get(i) ?? -Infinity) < MOVING_MS
    let pos = 0
    let neg = 0
    const reached: number[] = []
    for (const k of KEYS) {
      const v = field[k.index] ?? 0
      if (moving(k.index)) continue
      // Next to a pressed key it takes more, so the press itself doesn't look like a magnet.
      if (Math.abs(v) < this.threshold * (pressedNear(k.index) ? 2 : 1)) continue
      reached.push(k.index)
      if (v > 0) pos += v
      else neg -= v
    }
    if (reached.length < MAGNET_KEYS) return null
    const polarity: 1 | -1 = pos >= neg ? 1 : -1
    let w = 0
    let x = 0
    let y = 0
    let peak = 0
    let count = 0
    const keys = new Set<number>()
    for (const i of reached) {
      const v = (field[i] ?? 0) * polarity
      if (v <= 0) continue
      keys.add(i)
      count++
      w += v
      x += v * KEYS[i].x
      y += v * KEYS[i].y
      peak = Math.max(peak, v)
    }
    if (count < MAGNET_KEYS || w <= 0) return null
    return {
      x: Math.min(1, Math.max(0, x / w / 16)),
      y: Math.min(1, Math.max(0, y / w / 6)),
      strength: Math.min(1, Math.max(0, (peak - this.threshold) / (this.full - this.threshold))),
      polarity,
      keys: count,
      reached: keys,
    }
  }
}
