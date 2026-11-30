// The passphrase lighting of the simulated keyboard: the firmware's `Security::overlay`
// (firmware/src/security.rs), drawn over the effects like the keyboard does.

import { KEY_HID } from './defaults'
import { LED_X } from './effectTables'
import { NUM_LEDS, type Rgb } from './effects'

const N = KEY_HID.length
const HID_ENTER = 0x28
const HID_ESC = 0x29
const HID_BACKSPACE = 0x2a

/** Keys that make up a passphrase: letters, digits, space and symbols. */
const isChar = (hid: number) => (hid >= 0x04 && hid <= 0x27) || (hid >= 0x2c && hid <= 0x38)

export interface OverlayState {
  /** A whole-keyboard flash between `from` and `until` (ms): green right, red wrong. */
  flash: { from: number; until: number; rgb: Rgb } | null
  /** Checking the passphrase: progress 0..224, or null. */
  progress: number | null
  /** Taking the passphrase: the first entry or the repetition. */
  capture: 'none' | 'unlock' | 'enroll1' | 'enroll2'
  /** Waiting for Enter (confirm) or Esc. */
  confirm: boolean
  /** Characters typed. */
  len: number
}

/** Draws the overlay into `leds` (nothing when the keyboard isn't asking for anything). */
export function securityOverlay(leds: Rgb[], s: OverlayState, ms: number) {
  if (s.flash && ms >= s.flash.from && ms < s.flash.until) {
    for (let i = 0; i < NUM_LEDS; i++) leds[i] = s.flash.rgb
    return
  }
  if (s.progress !== null) {
    // A blue progress bar sweeping left to right (never red or green, which mean wrong and right).
    for (let i = 0; i < NUM_LEDS; i++) leds[i] = LED_X[i] <= s.progress ? [0, 90, 255] : [0, 8, 30]
    return
  }
  if (s.capture === 'none' && !s.confirm) return
  const chars: Rgb = s.capture === 'enroll2' ? [0, 200, 255] : [180, 180, 180]
  let pulse = Math.floor(ms / 3) % 256
  pulse = pulse > 127 ? 255 - pulse : pulse
  for (let i = 0; i < N; i++) {
    const hid = KEY_HID[i]
    let rgb: Rgb = [0, 0, 0]
    if (hid === HID_ENTER) rgb = [0, 80 + pulse, 40]
    else if (hid === HID_ESC) rgb = [200, 0, 0]
    else if (hid === HID_BACKSPACE && !s.confirm) rgb = [200, 110, 0]
    else if (!s.confirm && isChar(hid)) rgb = chars
    else if (!s.confirm && hid >= 0x3a && hid <= 0x45 && hid - 0x3a < s.len) rgb = [255, 150, 0]
    leds[i] = rgb
  }
  for (let i = N; i < NUM_LEDS; i++) leds[i] = [0, 0, 0]
}
