import type { SecurityStatus } from '@open-air75he/protocol'

/** Rough strength from what the keyboard reports (length and character kinds), 0..4. */
export function strength(s: Pick<SecurityStatus, 'length' | 'classes'>): number {
  const kinds = Object.values(s.classes).filter(Boolean).length
  const bits = s.length * Math.log2([0, 26, 52, 62, 90][kinds] || 26)
  return bits < 40 ? 0 : bits < 55 ? 1 : bits < 70 ? 2 : bits < 90 ? 3 : 4
}
