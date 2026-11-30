// LED frames of the simulated keyboard: an approximation of the firmware's effects
// (firmware/src/effects.rs), good enough for the preview.

import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U, type Lighting } from '@open-air75he/protocol'
import { KEY_HID, KEYS, LEDS, type Rgb } from './defaults'

/** Side bars: 6 LEDs each, after the keys. */
const LEFT_BAR = KEYS
const BAR_LEDS = 6

/** Key centres in 0..1. */
const POS = KEY_LAYOUT.map((k) => ({ x: (k.x + k.w / 2) / KEYBOARD_WIDTH_U, y: (k.row + 0.5) / KEYBOARD_ROWS }))

/** HSV (0..255 each) to RGB. */
export function hsv(h: number, s: number, v: number): Rgb {
  const hh = ((((h % 256) + 256) % 256) / 256) * 6
  const i = Math.floor(hh)
  const f = hh - i
  const S = s / 255
  const V = v / 255
  const p = V * (1 - S)
  const q = V * (1 - S * f)
  const t = V * (1 - S * (1 - f))
  const [r, g, b] = [
    [V, t, p],
    [q, V, p],
    [p, V, t],
    [p, q, V],
    [t, p, V],
    [V, p, q],
  ][i % 6]
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)]
}

/** Effect speed 0..255 → cycles per second. */
const rate = (speed: number) => 0.15 + (speed / 255) * 1.2
/** A per-key value that doesn't change (pseudo-random). */
const noise = (i: number) => {
  const x = Math.sin(i * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

type KeyFx = (i: number, t: number, l: Lighting['key'], custom: readonly Rgb[]) => Rgb

function hueAt(l: Lighting['key'], offset: number): number {
  return l.rainbow ? offset * 256 : l.hue
}

/** Brightness of a travelling wave at phase `p` (0..1). */
const band = (p: number) => 0.15 + 0.85 * (0.5 + 0.5 * Math.cos(p * Math.PI * 2)) ** 2

const KEY_FX: Record<number, KeyFx> = {
  // Custom (per key).
  0: (i, _t, _l, custom) => custom[i] ?? [0, 0, 0],
  // Spectrum: the whole keyboard cycles through the rainbow.
  1: (_i, t, l) => hsv(t * rate(l.speed) * 64 * (l.reverse ? -1 : 1), 255, l.value),
  // Staircase: one hue per row.
  2: (i, _t, l) => hsv(l.hue + POS[i].y * 96, l.saturation, l.value),
  // Static.
  3: (_i, _t, l) => hsv(l.hue, l.saturation, l.value),
  // Breathing.
  4: (_i, t, l) => hsv(l.hue, l.saturation, l.value * (0.1 + 0.9 * (0.5 - 0.5 * Math.cos(t * rate(l.speed) * Math.PI)))),
  // Hundred flowers: every key its own slowly changing hue.
  5: (i, t, l) => hsv(noise(i) * 256 + t * rate(l.speed) * 40, 255, l.value),
}

/** Directional and other effects: a band sweeping across, in the chosen colour or the rainbow. */
function travelling(i: number, t: number, l: Lighting['key']): Rgb {
  const p = POS[i]
  const dir = l.reverse ? -1 : 1
  const along = l.mode === 7 ? p.y : l.mode === 8 || l.mode === 10 || l.mode === 13 || l.mode === 14 ? Math.hypot(p.x - 0.5, (p.y - 0.5) * 0.4) : p.x
  const phase = along * 1.4 - t * rate(l.speed) * dir
  const level = l.mode === 9 || l.mode === 19 || l.mode === 20 || l.mode === 21 ? 0.15 + 0.85 * Math.max(0, Math.sin((noise(i) + t * rate(l.speed) * 0.6) * Math.PI * 2)) ** 8 : band(phase)
  return hsv(hueAt(l, l.rainbow ? phase : 0), l.saturation, l.value * level)
}

function keyColor(i: number, t: number, l: Lighting['key'], custom: readonly Rgb[]): Rgb {
  return (KEY_FX[l.mode] ?? travelling)(i, t, l, custom)
}

function sideColor(k: number, t: number, s: Lighting['side']): Rgb {
  const r = rate(s.speed)
  switch (s.mode) {
    case 0: // Flowing light: a dot running along the bars.
      return hsv(s.rainbow ? t * r * 64 : s.hue, s.saturation, s.value * band(k / BAR_LEDS - t * r))
    case 1: // Neon: rainbow cycling.
      return hsv(t * r * 64 + k * 20, 255, s.value)
    case 2: // Static.
      return hsv(s.hue, s.saturation, s.value)
    case 3: // Breathe.
      return hsv(s.hue, s.saturation, s.value * (0.1 + 0.9 * (0.5 - 0.5 * Math.cos(t * r * Math.PI))))
    default:
      return [0, 0, 0]
  }
}

const scale = ([r, g, b]: Rgb, f: number): Rgb => [Math.round(r * f), Math.round(g * f), Math.round(b * f)]

/** One frame at time `t` (seconds), with the mode's brightness (0..255) applied. */
export function ledFrame(t: number, lighting: Lighting, custom: readonly Rgb[], brightness: number, pressed: ReadonlySet<number>): Rgb[] {
  // The real LEDs are dim at low brightness; the preview keeps some light so it stays readable.
  const f = 0.25 + 0.75 * (brightness / 255)
  const out: Rgb[] = []
  for (let i = 0; i < LEDS; i++) {
    if (i < KEYS) {
      const c = keyColor(i, t, lighting.key, custom)
      // Pressed keys light up a bit (like the reactive effects do).
      out.push(scale(pressed.has(i) ? [Math.min(255, c[0] + 90), Math.min(255, c[1] + 90), Math.min(255, c[2] + 90)] : c, f))
    } else {
      const k = (i - LEFT_BAR) % BAR_LEDS
      out.push(scale(sideColor(k, t, lighting.side), f))
    }
  }
  return out
}

const HID = { enter: 0x28, esc: 0x29, backspace: 0x2a, f1: 0x3a }
const isChar = (hid: number) => (hid >= 0x04 && hid <= 0x27) || (hid >= 0x2c && hid <= 0x38)

/**
 * The passphrase prompt, as the keyboard lights it: characters white (cyan while repeating it),
 * Enter green, Backspace amber, Esc red, the F keys counting what was typed — or, while checking
 * (`progress` 0..1), a blue bar sweeping left to right.
 */
export function passphraseFrame(typed: number, repeating: boolean, progress: number | null, t: number): Rgb[] {
  const out: Rgb[] = Array.from({ length: LEDS }, (): Rgb => [0, 0, 0])
  for (let i = 0; i < KEYS; i++) {
    const hid = KEY_HID[i]
    if (progress !== null) {
      out[i] = POS[i].x <= progress ? [0, 90, 255] : [0, 8, 30]
      continue
    }
    if (hid === HID.enter) out[i] = [0, Math.round(80 + 150 * Math.abs(Math.sin(t * 3))), 40]
    else if (hid === HID.backspace) out[i] = [200, 110, 0]
    else if (hid === HID.esc) out[i] = [200, 0, 0]
    else if (hid >= HID.f1 && hid < HID.f1 + 12) out[i] = hid - HID.f1 < typed ? [255, 150, 0] : [0, 0, 0]
    else if (isChar(hid)) out[i] = repeating ? [60, 200, 220] : [190, 190, 190]
  }
  return out
}
