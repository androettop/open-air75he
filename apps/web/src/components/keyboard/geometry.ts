import { KEY_LAYOUT, KEYBOARD_ROWS, KEYBOARD_WIDTH_U, type KeyPosition } from '@open-air75he/protocol'

/** Gesture index of the switch on the back (after the 84 keys). */
export const SWITCH_KEY = KEY_LAYOUT.length

/**
 * Keyboard geometry as fractions of a 1680 × 708 reference: frame, plate and light bars.
 * Key pitch: 101 px; keycap: ~91 px.
 */
export const RENDER = {
  aspect: 1680 / 708,
  plate: { left: 32 / 1680, top: 65 / 708, width: 1616 / 1680, height: 610 / 708 },
  /** Light bars: on the frame, level with rows 0 and 1. */
  bar: { inset: 11 / 1680, width: 5 / 1680, top: 70 / 708, height: 95 / 708 },
  gapU: 0.1,
} as const

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Outer rectangle of a key (its skirt) on a `w` × `h` drawing, matching the DOM keys. */
export function keyRect(pos: KeyPosition, w: number, h: number): Rect {
  const { plate, gapU } = RENDER
  const u = (plate.width * w) / KEYBOARD_WIDTH_U
  const row = (plate.height * h) / KEYBOARD_ROWS
  const g = gapU / 2
  return { x: plate.left * w + (pos.x + g) * u, y: plate.top * h + (pos.row + g) * row, w: (pos.w - 2 * g) * u, h: (1 - 2 * g) * row }
}
