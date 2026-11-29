import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U } from '@open-air75he/protocol'
import { LED_Z, WELL_MARGIN } from './model'

/**
 * Light under the keycaps as a small texture in layout space: each key's LED (south-facing, near
 * the bottom of the key) spreads a soft spot on the plate. The spots are precomputed as weights,
 * so a new frame is a few thousand multiply-adds on the CPU and one tiny texture upload.
 */
const LIGHT_PER_U = 8
export const LIGHT_W = Math.round((KEYBOARD_WIDTH_U + 2 * WELL_MARGIN) * LIGHT_PER_U)
export const LIGHT_H = Math.round((KEYBOARD_ROWS + 2 * WELL_MARGIN) * LIGHT_PER_U)

/** Where the LED sits in its key, from the top (rows): the switch's LED window. */
const LED_ROW = 0.5 + LED_Z
const MIN_WEIGHT = 0.03

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const linearToSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** 8-bit sRGB → linear. */
export const TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255))
const ENCODE_STEPS = 2048
/** Linear (0..1) → 8-bit sRGB. */
const ENCODE = Uint8Array.from({ length: ENCODE_STEPS + 1 }, (_, i) => Math.round(linearToSrgb(i / ENCODE_STEPS) * 255))

interface Weights {
  /** Per texel: start offset in `keys`/`w` (length texels + 1). */
  start: Uint32Array
  keys: Uint8Array
  w: Float32Array
}

function buildWeights(): Weights {
  const start = new Uint32Array(LIGHT_W * LIGHT_H + 1)
  const keys: number[] = []
  const w: number[] = []
  for (let j = 0; j < LIGHT_H; j++) {
    const lz = (j + 0.5) / LIGHT_PER_U - WELL_MARGIN
    for (let i = 0; i < LIGHT_W; i++) {
      const lx = (i + 0.5) / LIGHT_PER_U - WELL_MARGIN
      start[j * LIGHT_W + i] = keys.length
      for (const p of KEY_LAYOUT) {
        // A wider key spreads its single LED wider (its diffuser is longer).
        const sx = 0.42 + 0.22 * (p.w - 1)
        const dx = (lx - (p.x + p.w / 2)) / sx
        const dz = (lz - (p.row + LED_ROW)) / 0.42
        const k = Math.exp(-(dx * dx + dz * dz))
        if (k >= MIN_WEIGHT) {
          keys.push(p.index)
          w.push(k)
        }
      }
    }
  }
  start[LIGHT_W * LIGHT_H] = keys.length
  return { start, keys: Uint8Array.from(keys), w: Float32Array.from(w) }
}

let weights: Weights | null = null

/**
 * Writes the under-key light for `linear` (key LEDs, linear RGB, 3 floats each) into `out`
 * (RGBA8, sRGB-encoded, LIGHT_W × LIGHT_H).
 */
export function fillLight(linear: Float32Array, out: Uint8Array) {
  weights ??= buildWeights()
  const { start, keys, w } = weights
  const texels = LIGHT_W * LIGHT_H
  for (let t = 0; t < texels; t++) {
    let r = 0
    let g = 0
    let b = 0
    for (let c = start[t]; c < start[t + 1]; c++) {
      const k = keys[c] * 3
      const f = w[c]
      r += linear[k] * f
      g += linear[k + 1] * f
      b += linear[k + 2] * f
    }
    const o = t * 4
    out[o] = ENCODE[Math.min(ENCODE_STEPS, (r * ENCODE_STEPS) | 0)]
    out[o + 1] = ENCODE[Math.min(ENCODE_STEPS, (g * ENCODE_STEPS) | 0)]
    out[o + 2] = ENCODE[Math.min(ENCODE_STEPS, (b * ENCODE_STEPS) | 0)]
    out[o + 3] = 255
  }
}
