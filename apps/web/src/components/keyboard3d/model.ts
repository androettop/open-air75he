import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U, type KeyPosition } from '@open-air75he/protocol'
import { RENDER } from '../keyboard/geometry'

/**
 * Measures of the 3D model, in key units (1 u = 19.05 mm). The keyboard's local frame: x to the
 * right, y up, z towards the user; the origin is the centre of the frame at the bottom of the case.
 * Layout coordinates (KEY_LAYOUT: x in u, rows) map to local x/z with `OX`/`OZ`.
 */
export const MM = 1 / 19.05

/** Frame (outer case) size, from the same reference drawing as the 2D view. */
export const FRAME_W = KEYBOARD_WIDTH_U / RENDER.plate.width
export const FRAME_H = KEYBOARD_ROWS / RENDER.plate.height
/** Local position of layout (0, 0): the top-left corner of the key area. */
export const OX = RENDER.plate.left * FRAME_W - FRAME_W / 2
export const OZ = RENDER.plate.top * FRAME_H - FRAME_H / 2

export const FRAME_TOP = 0.48
/**
 * Keycap skirt bottom at rest (a hair, ~0.2 mm, below the frame's top face), keycap height and the
 * gap between neighbouring caps.
 */
export const CAP_BOTTOM = FRAME_TOP - 0.01
/** Plate (switches sit on it): a fixed drop below the caps, so the stem keeps its length. */
export const PLATE_Y = CAP_BOTTOM - 0.21
/**
 * NuPhy low-profile cap, measured from the real ones: 18.05 mm footprint (~1 mm gaps) with a
 * 1.3 mm corner radius and a 0.9 mm vertical lip, flat walls tapering to a flat ~14.75 mm top
 * (3.8 mm corners) shifted towards the back (front wall longest), 5.5 mm tall.
 */
export const CAP_H = 5.5 * MM
export const CAP_GAP = 1 - 18.05 * MM
export const CAP_LIP = 0.9 * MM
export const CAP_FOOT_R = 1.3 * MM
/** Top face of a 1 u cap, relative to the key centre (z: negative is the back). */
export const CAP_TOP = { half: (9.025 - 1.65) * MM, back: -(9.025 - 1.1) * MM, front: (9.025 - 2.2) * MM, r: 3.8 * MM } as const
/** Wall/top thickness of the hollow translucent caps. */
export const CAP_WALL = 1.1 * MM
/** Stem position (z offset from the key centre): the LED sits south, the stem slightly north. */
export const STEM_Z = -0.06
/** Switch: housing on the plate, its LED window at the south edge (z offset from the key centre). */
export const SWITCH_H = 0.09
/** Key travel to bottom-out (magnetic low-profile switch). */
export const KEY_TRAVEL = 3.5 * MM
export const LED_Z = 0.29

/** Margin of the key well (and of the under-key light) around the key area. */
export const WELL_MARGIN = 0.045

/** Side light bars: on the frame top, level with rows 0 and 1 (as in the 2D drawing). */
export const BAR = {
  /** Local x of the left bar's centre (the right one is mirrored). */
  x: -FRAME_W / 2 + RENDER.bar.inset * FRAME_W + (RENDER.bar.width * FRAME_W) / 2,
  z0: RENDER.bar.top * FRAME_H - FRAME_H / 2,
  length: RENDER.bar.height * FRAME_H,
  radius: 0.032,
} as const

export const LEFT_BAR_LED = 84
export const RIGHT_BAR_LED = 90
export const BAR_LEDS = 6
/** LED data texture width (96 LEDs, power of two). */
export const LED_TEX = 128

export type CapKind = 'alpha' | 'dark' | 'accent' | 'clear'

/** NuPhy Air75 HE colourway: slate alphas, black modifiers, iris Esc/Enter, translucent lilac nav cluster. */
const CLEAR = new Set(['PrintScreen', 'Insert', 'Delete', 'Backspace', 'PageUp', '\\', 'PageDown', 'Home', 'End'])
const ACCENT = new Set(['Esc', 'Enter'])
const DARK = new Set([
  '`',
  'F5',
  'F6',
  'F7',
  'F8',
  'Tab',
  'CapsLock',
  'Left Shift',
  'Right Shift',
  'Left Ctrl',
  'Left Win',
  'Left Alt',
  'Right Alt',
  'Fn',
  'Right Ctrl',
  'Up Arrow',
  'Down Arrow',
  'Left Arrow',
  'Right Arrow',
])

export function capKind(pos: KeyPosition): CapKind {
  if (CLEAR.has(pos.name)) return 'clear'
  if (ACCENT.has(pos.name)) return 'accent'
  if (DARK.has(pos.name)) return 'dark'
  return 'alpha'
}

export const CAP_KINDS: readonly CapKind[] = ['alpha', 'dark', 'accent', 'clear']

/** Keys grouped by keycap kind (one instanced mesh each). */
export const KEYS_BY_KIND: Record<CapKind, readonly KeyPosition[]> = {
  alpha: KEY_LAYOUT.filter((p) => capKind(p) === 'alpha'),
  dark: KEY_LAYOUT.filter((p) => capKind(p) === 'dark'),
  accent: KEY_LAYOUT.filter((p) => capKind(p) === 'accent'),
  clear: KEY_LAYOUT.filter((p) => capKind(p) === 'clear'),
}
