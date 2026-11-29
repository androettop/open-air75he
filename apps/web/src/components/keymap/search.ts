import { KC_TRNS, KEYCODES, type KeycodeInfo, type Locale } from '@open-air75he/protocol'

/** Keycodes matching a search, best matches first (legend, then name prefix, then anywhere in the name). */
export function searchKeycodes(query: string, locale: Locale, allowTransparent: boolean): KeycodeInfo[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const scored: { k: KeycodeInfo; score: number }[] = []
  for (const k of KEYCODES) {
    if (k.code === KC_TRNS && !allowTransparent) continue
    const label = k.label[locale].toLowerCase()
    const name = k.name[locale].toLowerCase()
    const score = label === q ? 0 : name === q ? 1 : label.startsWith(q) ? 2 : name.startsWith(q) ? 3 : name.includes(q) ? 4 : -1
    if (score >= 0) scored.push({ k, score })
  }
  return scored.sort((a, b) => a.score - b.score).map((s) => s.k)
}
