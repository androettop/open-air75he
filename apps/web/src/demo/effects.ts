// The firmware's lighting effects (firmware/src/effects.rs), ported line by line so the demo
// keyboard lights up exactly like the real one. Keep it in step with the Rust code; the tables
// come from the firmware through tools/codegen/gen_web_effect_tables.py.
//
// Integer types are emulated: `u8` values are kept in 0..255 with `& 0xff` where Rust wraps or
// truncates (wrapping_add, `<<` on a u8).

import { BREATH, FIREWORK, FLOWER_STEP, FOUNTAIN, GRID, PALETTE, PULSE, RAINBOW, RAIN_COLUMNS, RAMP, STAR_ORDER, TIDE, VORTEX, WAVE } from './effectTables'

/** Keys (LEDs 0..83); the side bars follow: 84..89 left, 90..95 right. */
const N = 84
const COLS = 23
const ROWS = 6
const SIDE_FIRST = N
const SIDE_LEDS = 6
export const NUM_LEDS = N + 2 * SIDE_LEDS

export type Rgb = [number, number, number]

// Effect numbers (firmware/src/light.rs).
const KEY_CUSTOM = 0
const KEY_SPECTRUM = 1
const KEY_GRADIENT = 2
const KEY_STATIC = 3
const KEY_BREATHE = 4
const KEY_FLOWER = 5
const KEY_WAVE = 6
const KEY_WAVE_UPR = 7
const KEY_FOUNTAIN = 8
const KEY_GLISTEN = 9
const KEY_VORTEX = 10
const KEY_TIDE = 11
const KEY_SWING = 12
const KEY_RIPPLE = 13
const KEY_RIPPLE_ON = 14
const KEY_SINGLE = 15
const KEY_CELL = 16
const KEY_KNOCK = 17
const KEY_ACROSS = 18
const KEY_RAIN = 19
const KEY_STARRY = 20
const KEY_FIREWORK = 21
const KEY_WAVE_BAR = 22
const KEY_DIRECT = 0xff
const SIDE_ACROSS = 0
const SIDE_RAINBOW = 1
const SIDE_STATIC = 2
const SIDE_BREATHE = 3

/** The firmware's `LightState`. `dir`: bit 0 direction, bit 1 multicolour. */
export interface KeyLight {
  mode: number
  hue: number
  sat: number
  val: number
  speed: number
  dir: number
}
export interface SideLight {
  mode: number
  hue: number
  sat: number
  val: number
  speed: number
  rainbow: boolean
}
export interface LightState {
  key: KeyLight
  side: SideLight
  custom: readonly (readonly number[])[]
}

const u8 = (x: number) => x & 0xff

/** `(c · f + c) >> 8`. */
const sc = (c: Rgb, f: number): Rgb => [(c[0] * f + c[0]) >> 8, (c[1] * f + c[1]) >> 8, (c[2] * f + c[2]) >> 8]

/** Hue `h` of the 224-step rainbow. */
function rb(h: number): Rgb {
  const i = (h % 224) * 3
  return [RAINBOW[i], RAINBOW[i + 1], RAINBOW[i + 2]]
}

function pal8(i: number): Rgb {
  const k = (i & 7) * 3
  return [PALETTE[k], PALETTE[k + 1], PALETTE[k + 2]]
}

/** Folds a hue 224..255 into 0..223. */
const wrap224 = (x: number) => (x > 0xdf ? u8(x + 0x20) : x)

function grid(c: number, r: number): number | null {
  const v = GRID[c * ROWS + r]
  return v < N ? v : null
}

/** Grid column and row of each key. */
const CELL_OF: [number, number][] = (() => {
  const t: [number, number][] = Array.from({ length: N }, () => [0, 0])
  for (let i = 0; i < COLS * ROWS; i++) {
    const v = GRID[i]
    if (v < N) t[v] = [Math.floor(i / ROWS), i % ROWS]
  }
  return t
})()

/** The firmware's `openrgb::hsv_to_rgb`. */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  if (s === 0) return [v, v, v]
  const region = Math.floor(h / 43)
  const rem = (h - region * 43) * 6
  const p = (v * (255 - s)) >> 8
  const q = (v * (255 - ((s * rem) >> 8))) >> 8
  const t = (v * (255 - ((s * (255 - rem)) >> 8))) >> 8
  switch (region) {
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

/** Threshold `base + k · s` scaled by 255, with s = 0..4 from the speed (255 = s 0). */
const threshold = (base: number, k: number, speed: number) => base * 255 + k * (255 - speed) * 4

class Masks {
  upLeft = new Uint8Array(COLS)
  upRight = new Uint8Array(COLS)
  downRight = new Uint8Array(COLS)
  downLeft = new Uint8Array(COLS)

  any(c: number): number {
    return this.upLeft[c] | this.upRight[c] | this.downRight[c] | this.downLeft[c]
  }

  setAll(c: number, bits: number) {
    this.upLeft[c] |= bits
    this.upRight[c] |= bits
    this.downRight[c] |= bits
    this.downLeft[c] |= bits
  }

  /** One step of diagonal propagation. */
  propagate() {
    const [a, b, c, d] = [this.upLeft.slice(), this.upRight.slice(), this.downRight.slice(), this.downLeft.slice()]
    const next = (m: Uint8Array, i: number) => (i + 1 < COLS ? m[i + 1] : 0)
    const prev = (m: Uint8Array, i: number) => (i > 0 ? m[i - 1] : 0)
    for (let i = 0; i < COLS; i++) {
      this.upLeft[i] = (a[i] >> 1) | next(a, i)
      this.upRight[i] = (b[i] >> 1) | prev(b, i)
      this.downRight[i] = u8(c[i] << 1) | prev(c, i)
      this.downLeft[i] = u8(d[i] << 1) | next(d, i)
    }
  }
}

/** The effects' state, advanced by `render` every millisecond (like the firmware's main loop). */
export class Effects {
  /** LED colours as the effects leave them (what the keyboard reports for the preview). */
  readonly leds: Rgb[] = Array.from({ length: NUM_LEDS }, (): Rgb => [0, 0, 0])

  private mode = 0xfe
  private lastStep = 0
  private steps = 0
  private p = 0
  private hAcc = 0
  private ci = 0
  private aux = 0
  private idx = 0
  private hue = new Uint8Array(N)
  private life = new Uint8Array(N)
  private masks = new Masks()
  private colHue = new Uint8Array(COLS)
  private swingPos = 0
  private swingDir = 1
  private held: boolean[] = Array<boolean>(N).fill(false)
  private sideMode = 0xfe
  private sideLast = 0
  private sideP = 0
  private sidePhase = 0
  private sideCi = 0

  private set(i: number, c: Rgb) {
    if (i < NUM_LEDS) this.leds[i] = c
  }

  private init(mode: number) {
    this.mode = mode
    this.steps = 0
    this.p = 0
    this.idx = 0
    this.aux = 0
    this.masks = new Masks()
    this.life = new Uint8Array(N)
    this.hue = new Uint8Array(N)
    switch (mode) {
      case KEY_FLOWER: {
        let h = 0
        for (let i = 0; i < N; i++) {
          h = wrap224(u8(h + FLOWER_STEP[i]))
          this.hue[i] = h
        }
        break
      }
      case KEY_GLISTEN: {
        let ph = 0
        for (const v of STAR_ORDER) {
          ph = (ph + 5) % 112
          if (v < N) this.life[v] = ph
        }
        break
      }
      case KEY_SWING:
        this.swingPos = 0
        this.swingDir = 1
        break
      case KEY_RIPPLE_ON:
        this.life.fill(1)
        break
      case KEY_ACROSS:
      case KEY_STARRY:
      case KEY_FIREWORK:
        this.life.fill(0x5f)
        break
      case KEY_RAIN:
        this.life.fill(0x5f)
        for (let c = 0; c < COLS; c++) this.colHue[c] = u8(8 * c)
        break
    }
  }

  /** Records presses and releases (`pressed`: per key, now). */
  observe(pressed: readonly boolean[], light: LightState) {
    for (let i = 0; i < N; i++) {
      const p = pressed[i] ?? false
      if (p !== this.held[i]) {
        this.held[i] = p
        this.onKey(i, p, light.key)
      }
    }
  }

  private onKey(i: number, pressed: boolean, k: KeyLight) {
    if (k.mode !== this.mode) return
    const [c, r] = CELL_OF[i]
    const b = 1 << r
    switch (k.mode) {
      case KEY_RIPPLE:
      case KEY_RIPPLE_ON:
        if (pressed) this.masks.setAll(c, b)
        break
      case KEY_SINGLE:
        if (pressed) {
          this.life[i] = 64
          this.hue[i] = this.aux
          if (k.dir & 2) this.aux = wrap224(u8(this.aux + 16))
        } else {
          this.life[i] = 63
        }
        break
      case KEY_CELL: {
        const m = this.masks.upLeft
        if (pressed) {
          if (c > 0) m[c - 1] |= b | u8(b << 1)
          if (c + 1 < COLS) m[c + 1] |= b | (b >> 1)
          m[c] |= (b >> 1) | u8(b << 1)
        } else {
          m[c] |= b
        }
        break
      }
    }
  }

  render(light: LightState, ms: number) {
    // OpenRGB direct mode: the host supplies all colours.
    if (light.key.mode === KEY_DIRECT) {
      this.mode = KEY_DIRECT
      return
    }
    if (light.key.mode !== this.mode) {
      this.init(light.key.mode)
      this.lastStep = ms - 1000
    }
    this.keyStep(light, ms)
    this.sideStep(light.side, ms)
  }

  // Keys

  /** Whether the threshold (in half-ms) has elapsed; if so, restarts the count. */
  private due(ms: number, base: number, k: number, speed: number, strict: boolean): boolean {
    const cnt = Math.min(ms - this.lastStep, 60_000) * 2 * 255
    const thr = threshold(base, k, speed)
    const ok = strict ? cnt > thr : cnt >= thr
    if (ok) {
      this.lastStep = ms
      this.steps++
    }
    return ok
  }

  private keyStep(light: LightState, ms: number) {
    const k = light.key
    const colorful = (k.dir & 2) !== 0
    const fwd = (k.dir & 1) !== 0
    const user = hsvToRgb(k.hue, k.sat, 255)
    const v = k.val
    const s = k.speed
    const base = (h: number) => (colorful ? rb(h) : user)
    const colKeys = (c: number) => {
      const out: number[] = []
      for (let r = 0; r < ROWS; r++) {
        const i = grid(c, r)
        if (i !== null) out.push(i)
      }
      return out
    }
    /** Phase step of the wave-like effects. */
    const advance = () => {
      const m = colorful ? 224 : 112
      this.p = fwd ? (this.p + 3) % m : (this.p + m - 3) % m
    }

    switch (k.mode) {
      case KEY_CUSTOM:
        if (this.due(ms, 51, 0, s, false)) {
          for (let i = 0; i < N; i++) {
            const c = light.custom[i] ?? [0, 0, 0]
            this.set(i, sc([c[0], c[1], c[2]], v))
          }
        }
        break
      case KEY_SPECTRUM:
        if (this.due(ms, 20, 8, s, true)) {
          this.p = fwd ? (this.p + 1) % 224 : (this.p + 223) % 224
          for (let i = 0; i < N; i++) this.set(i, sc(rb(this.p), v))
        }
        break
      case KEY_GRADIENT:
        if (this.due(ms, 51, 0, s, false)) {
          for (let c = 0; c < COLS; c++) {
            const [r0, g0, b0] = colorful ? rb(6 * c) : user
            const mix = (x: number, to: number) => u8(x + Math.trunc(((to - x) * c) / 23))
            const col: Rgb = [mix(r0, 192), mix(g0, 255), mix(b0, 255)]
            const f = Math.trunc((v * (23 - c)) / 23)
            for (const i of colKeys(c)) this.set(i, sc(col, f))
          }
        }
        break
      case KEY_STATIC:
        if (this.due(ms, 51, 0, s, false)) {
          for (let c = 0; c < COLS; c++) {
            const col = colorful ? rb(9 * c) : user
            for (const i of colKeys(c)) this.set(i, sc(col, v))
          }
        }
        break
      case KEY_BREATHE:
        if (this.due(ms, 22, 10, s, true)) {
          this.p = (this.p + 126) % 128
          if (colorful && this.p === 0) this.ci = (this.ci + 1) & 7
          const c = sc(sc(colorful ? pal8(this.ci) : user, BREATH[this.p]), v)
          for (let i = 0; i < N; i++) this.set(i, c)
        }
        break
      case KEY_FLOWER:
        if (this.due(ms, 25, 12, s, true)) {
          for (let i = 0; i < N; i++) {
            this.hue[i] = wrap224(u8(this.hue[i] + 3))
            this.set(i, sc(rb(this.hue[i]), v))
          }
        }
        break
      case KEY_WAVE:
      case KEY_WAVE_UPR:
        if (this.due(ms, 15, 8, s, true)) {
          advance()
          for (let c = 0; c < COLS; c++) {
            for (let r = 0; r < ROWS; r++) {
              const i = grid(c, r)
              if (i === null) continue
              const n = k.mode === KEY_WAVE ? c : r
              const col = colorful ? rb(this.p + 11 * n) : sc(user, WAVE[(this.p + 9 * n) % 112])
              this.set(i, sc(col, v))
            }
          }
        }
        break
      case KEY_FOUNTAIN:
        if (this.due(ms, 25, 8, s, false)) {
          advance()
          for (let g = 0; g < 12; g++) {
            const col = colorful ? rb(this.p + 16 * g) : sc(user, WAVE[(this.p + 16 * g) % 112])
            for (const led of FOUNTAIN.subarray(g * 13, g * 13 + 13)) if (led < N) this.set(led, sc(col, v))
          }
        }
        break
      case KEY_GLISTEN:
        if (this.due(ms, 5, 10, s, true)) {
          for (let i = 0; i < N; i++) {
            const col = colorful ? rb(7 * CELL_OF[i][0]) : user
            this.set(i, sc(sc(col, v), WAVE[this.life[i] % 112]))
            this.life[i] = (this.life[i] + 1) % 112
          }
        }
        break
      case KEY_VORTEX:
        if (this.due(ms, 20, 5, s, true)) {
          advance()
          let q = this.p
          for (const e of VORTEX) {
            const led = e & 0x7f
            if (led < N) this.set(led, sc(colorful ? rb(q) : sc(user, WAVE[q % 112]), v))
            if (e & 0x80) q = colorful ? (q + 18) % 224 : (q + 17) % 112
          }
        }
        break
      case KEY_TIDE:
        if (this.due(ms, 20, 6, s, true)) {
          this.p = (this.p + 117) % 120
          const t = TIDE[this.p]
          for (let c = 0; c < COLS; c++) {
            let col = sc(colorful ? rb(7 * c) : user, v)
            // Row 5 (bottom) gets t¹, row 0 gets t⁶.
            for (let r = ROWS - 1; r >= 0; r--) {
              col = sc(col, t)
              const i = grid(c, r)
              if (i !== null) this.set(i, col)
            }
          }
        }
        break
      case KEY_SWING:
        if (this.due(ms, 8, 5, s, false)) {
          this.decay(1, colorful, user, v)
          if (this.steps % 5 === 0) {
            this.masks = new Masks()
            this.masks.upRight[this.swingPos] = 0xff
            this.hit(63, 2, 0)
            this.masks = new Masks()
            if (this.swingPos + this.swingDir < 0 || this.swingPos + this.swingDir >= COLS) this.swingDir = -this.swingDir
            this.swingPos += this.swingDir
          }
        }
        break
      case KEY_RIPPLE:
        if (this.due(ms, 20, 10, s, false)) {
          this.decay(5, colorful, user, v)
          this.hit(63, 1, 16)
          this.masks.propagate()
          if (this.life.every((l) => l === 0)) this.hue.fill(this.hue[0])
        }
        break
      case KEY_RIPPLE_ON:
        if (this.due(ms, 15, 10, s, false)) {
          for (let i = 0; i < N; i++) {
            const l = this.life[i]
            this.set(i, sc(sc(base(this.hue[i]), RAMP[Math.min(l, 64)]), v))
            this.life[i] = l === 0 ? 0 : l <= 53 ? l + 10 : l <= 63 ? l + 1 : 64
          }
          this.hit(1, 2, 0)
          this.masks.propagate()
          // Lit keys move one step towards the latest hue.
          const target = this.hAcc
          for (let i = 0; i < N; i++) if (this.life[i] === 64 && this.hue[i] !== target) this.hue[i] = wrap224(u8(this.hue[i] + 1))
        }
        break
      case KEY_SINGLE:
        if (this.due(ms, 5, 10, s, true)) this.decay(1, colorful, user, v)
        break
      case KEY_CELL:
        if (this.due(ms, 15, 10, s, false)) {
          this.hit(63, 1, 16)
          this.decay(2, colorful, user, v)
          this.masks = new Masks()
        }
        break
      case KEY_KNOCK:
        if (this.due(ms, 18, 10, s, false)) {
          const shrink = this.steps % 3 === 0
          const bars = this.masks.upRight
          for (let c = 0; c < COLS; c++) {
            const held = colKeys(c).some((i) => this.held[i])
            if (held) bars[c] = (u8(bars[c] << 1) | 1) & 0x3f
            else if (shrink) bars[c] >>= 1
          }
          const m = bars.slice()
          for (let c = 0; c < COLS; c++) {
            const shown = m[c] | (c > 0 ? m[c - 1] >> 2 : 0) | (c + 1 < COLS ? m[c + 1] >> 2 : 0)
            const col = sc(colorful ? rb(8 * c) : user, v)
            for (let r = 0; r < ROWS; r++) {
              const i = grid(c, r)
              // Bit k = row 5 − k: bars grow from the bottom.
              if (i !== null) this.set(i, shown & (1 << (5 - r)) ? col : [0, 0, 0])
            }
          }
        }
        break
      case KEY_ACROSS:
        if (this.due(ms, 20, 8, s, true)) {
          if (this.steps % 3 === 0) {
            // Heads advance one column; each row starts 4 columns later.
            const m = this.masks.upRight
            for (let c = COLS - 1; c >= 1; c--) m[c] = m[c - 1]
            const t = this.idx % COLS
            m[0] = t % 4 === 0 && Math.floor(t / 4) < ROWS ? 1 << Math.floor(t / 4) : 0
            if (t === 20) this.aux = u8(this.aux + 96)
            this.idx = (this.idx + 1) & 0xffff
          }
          this.heads(this.masks.upRight, false)
          this.trailRender(3, colorful, user, v)
        }
        break
      case KEY_RAIN:
        if (this.due(ms, 24, 12, s, true)) {
          if (this.steps % 3 === 0) {
            const m = this.masks.downRight
            for (let c = 0; c < COLS; c++) m[c] = u8(m[c] << 1) & 0x3f
            this.p = this.p === 0 ? 32 : this.p - 1
            const col = RAIN_COLUMNS[this.p]
            if (m[col] === 0) this.colHue[col] = u8(this.colHue[col] + 32)
            m[col] |= 1
          }
          this.heads(this.masks.downRight, true)
          this.trailRender(3, colorful, user, v)
        }
        break
      case KEY_STARRY:
        if (this.due(ms, 22, 8, s, true)) {
          this.trailRender(2, colorful, user, v)
          if (this.steps % 3 === 0) {
            this.idx = (this.idx + 1) % 160
            const key = STAR_ORDER[this.idx]
            if (key < N) {
              this.life[key] = 0
              this.hue[key] = this.aux
            }
            this.aux = wrap224(u8(this.aux + 16))
          }
        }
        break
      case KEY_FIREWORK:
        if (this.due(ms, 20, 15, s, true)) {
          this.trailRender(2, colorful, user, v)
          if (this.steps % 3 === 0) {
            for (;;) {
              this.idx = (this.idx + 1) % 158
              const e = FIREWORK[this.idx]
              const key = e & 0x7f
              if (key >= N) break // pause
              this.hue[key] = this.aux
              this.life[key] = 0
              if ((e & 0x80) === 0) break
            }
            this.aux = wrap224(u8(this.aux + 8))
          }
        }
        break
      case KEY_WAVE_BAR:
        if (this.due(ms, 20, 8, s, true)) {
          this.decay(colorful ? 1 : 2, colorful, user, v)
          if (this.steps % 2 === 0) {
            const m = this.masks
            if (m.any(8) === 0) {
              m.downRight[8] |= 1
              m.downLeft[8] |= 1
            } else if (m.any(8) === 0x80) {
              m.upLeft[8] |= 0x20
              m.upRight[8] |= 0x20
            }
            this.hit(63, 1, 24)
            this.masks.propagate()
          }
        }
        break
    }
  }

  /**
   * Lights the cells set in the masks with life `l` and a hue chosen by `how` (1: add `step`,
   * 2: hit hue, 0: a different hue per key).
   */
  private hit(l: number, how: number, step: number) {
    this.hAcc = wrap224(u8(this.hAcc + 16))
    for (let c = 0; c < COLS; c++) {
      const bits = this.masks.any(c)
      for (let r = 0; r < ROWS; r++) {
        if ((bits & (1 << r)) === 0) continue
        const i = grid(c, r)
        if (i === null) continue
        this.life[i] = l
        if (how === 1) this.hue[i] = wrap224(u8(this.hue[i] + step))
        else if (how === 2) this.hue[i] = this.hAcc
        else {
          this.hAcc = wrap224(u8(this.hAcc + 33))
          this.hue[i] = this.hAcc
        }
      }
    }
  }

  /** Draws each key by its life (fade ramp) and decrements it by `d`. Life 64 = stays lit. */
  private decay(d: number, colorful: boolean, user: Rgb, v: number) {
    for (let i = 0; i < N; i++) {
      const l = this.life[i]
      this.set(i, l === 0 ? [0, 0, 0] : sc(sc(colorful ? rb(this.hue[i]) : user, RAMP[Math.min(l, 64)]), v))
      if (l !== 0 && l !== 64) this.life[i] = l < d ? l - 1 : l - d
    }
  }

  /** Trails: `PULSE` advances `d` per step until it ends (0x5F). */
  private trailRender(d: number, colorful: boolean, user: Rgb, v: number) {
    for (let i = 0; i < N; i++) {
      const l = this.life[i]
      this.set(i, sc(sc(colorful ? rb(this.hue[i]) : user, PULSE[Math.min(l, 95)]), v))
      this.life[i] = l + d <= 0x5f ? l + d : 0x5f
    }
  }

  /** Head cells (trails / drops) restart their pulse with their column's hue. */
  private heads(mask: Uint8Array, rain: boolean) {
    for (let c = 0; c < COLS; c++) {
      for (let r = 0; r < ROWS; r++) {
        if ((mask[c] & (1 << r)) === 0) continue
        const i = grid(c, r)
        if (i === null) continue
        this.life[i] = 0
        this.hue[i] = rain ? this.colHue[c] : u8(this.aux + u8(8 * c))
      }
    }
  }

  // Side bars

  private sideDue(ms: number, base: number, k: number, speed: number, strict: boolean): boolean {
    const cnt = Math.min(ms - this.sideLast, 60_000) * 255
    const thr = threshold(base, k, speed)
    const ok = strict ? cnt > thr : cnt >= thr
    if (ok) this.sideLast = ms
    return ok
  }

  private sideStep(s: SideLight, ms: number) {
    if (s.mode !== this.sideMode) {
      this.sideMode = s.mode
      this.sideP = 0
      this.sidePhase = 0
      this.sideLast = ms - 1000
    }
    const user = hsvToRgb(s.hue, s.sat, 255)
    const all = (c: Rgb) => {
      const out = sc(c, s.val)
      for (let j = 0; j < SIDE_LEDS * 2; j++) this.set(SIDE_FIRST + j, out)
    }
    switch (s.mode) {
      case SIDE_ACROSS:
        if (this.sideDue(ms, 10, 10, s.speed, true)) {
          this.sideP = (this.sideP + 3) % (224 * 112)
          for (let j = 0; j < SIDE_LEDS * 2; j++) {
            const q = (this.sideP + 224 * 112 - 16 * (j % SIDE_LEDS)) % (224 * 112)
            this.set(SIDE_FIRST + j, sc(s.rainbow ? rb(q) : sc(user, WAVE[q % 112]), s.val))
          }
        }
        break
      case SIDE_RAINBOW:
        if (this.sideDue(ms, 10, 10, s.speed, true)) {
          this.sideP = (this.sideP + 1) % 224
          all(rb(this.sideP))
        }
        break
      case SIDE_STATIC:
        if (this.sideDue(ms, 51, 0, s.speed, false)) all(s.rainbow ? pal8(this.sideCi) : user)
        break
      case SIDE_BREATHE:
        if (this.sideDue(ms, 8, 10, s.speed, true)) {
          this.sidePhase = (this.sidePhase + 127) % 128
          if (s.rainbow && this.sidePhase === 0) this.sideCi = (this.sideCi + 1) & 7
          all(sc(s.rainbow ? pal8(this.sideCi) : user, BREATH[this.sidePhase]))
        }
        break
      default:
        all([0, 0, 0])
    }
  }
}
