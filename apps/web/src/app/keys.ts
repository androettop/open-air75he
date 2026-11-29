import i18n from '../i18n'
import { KC_TRNS, KEY_LAYOUT, parseLayerCode, unitsToMm, type Locale } from '@open-air75he/protocol'

const byName = new Map(KEY_LAYOUT.map((k) => [k.name, k.index]))
const indices = (names: readonly string[]) => names.map((n) => byName.get(n)).filter((i): i is number => i !== undefined)

/** Groups for selecting several keys at once (label in `keyGroups.<id>`). */
export const KEY_GROUPS: readonly { id: 'wasd' | 'letters' | 'numbers' | 'arrows' | 'fkeys'; keys: readonly number[] }[] = [
  { id: 'wasd', keys: indices(['W', 'A', 'S', 'D']) },
  { id: 'letters', keys: KEY_LAYOUT.filter((k) => /^[A-Z]$/.test(k.name)).map((k) => k.index) },
  { id: 'numbers', keys: KEY_LAYOUT.filter((k) => /^[0-9]$/.test(k.name)).map((k) => k.index) },
  { id: 'arrows', keys: indices(['Up Arrow', 'Down Arrow', 'Left Arrow', 'Right Arrow']) },
  { id: 'fkeys', keys: KEY_LAYOUT.filter((k) => /^F\d+$/.test(k.name)).map((k) => k.index) },
]

/** i18n ids (`keyNames.<id>`) of the layout keys whose name is a phrase rather than a legend. */
const KEY_NAME_IDS: Record<string, string> = {
  'Left Shift': 'leftShift',
  'Right Shift': 'rightShift',
  'Left Ctrl': 'leftCtrl',
  'Right Ctrl': 'rightCtrl',
  'Left Win': 'leftWin',
  'Left Alt': 'leftAlt',
  'Right Alt': 'rightAlt',
  Space: 'space',
  'Up Arrow': 'upArrow',
  'Down Arrow': 'downArrow',
  'Left Arrow': 'leftArrow',
  'Right Arrow': 'rightArrow',
}

/** Localized name of a layout key (`name` is the English name from `KEY_LAYOUT`). */
export const keyName = (name: string, locale: Locale) => {
  const id = KEY_NAME_IDS[name]
  return id ? i18n.t(`keyNames.${id}`, { lng: locale }) : name
}

export const keyIndex = (name: string) => byName.get(name)

/** Effective keycode of a key for the given active layers (highest wins; TRNS falls through). */
export function resolveKey(keymaps: readonly (readonly number[])[], mask: number, index: number): { code: number; layer: number } {
  for (let layer = keymaps.length - 1; layer >= 0; layer--) {
    if ((mask & (1 << layer)) === 0) continue
    const code = keymaps[layer]?.[index] ?? KC_TRNS
    if (code !== KC_TRNS) return { code, layer }
  }
  return { code: 0, layer: 0 }
}

/** Target layer of a layer keycode (MO/TG/TO/DF/LT), or null. */
export const targetLayer = (code: number) => parseLayerCode(code)?.layer ?? null

/** HSV 0..255 → RGB, matching the firmware. */
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  if (s === 0) return [v, v, v]
  const region = Math.floor(h / 43)
  const rem = (h - region * 43) * 6
  const p = (v * (255 - s)) >> 8
  const q = (v * (255 - ((s * rem) >> 8))) >> 8
  const t = (v * (255 - ((s * (255 - rem)) >> 8))) >> 8
  return [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][Math.min(region, 5)] as [number, number, number]
}

/** QMK-style HSV (0..255) → CSS color. */
export function hsvCss(h: number, s: number, v: number): string {
  return `hsl(${Math.round((h / 255) * 360)} ${Math.round((s / 255) * 100)}% ${Math.round((v / 255) * 50 + (1 - s / 255) * (v / 255) * 50)}%)`
}

/** Millimetres with the locale's decimal separator. */
export const mm = (units: number, locale: Locale, digits = 2) => `${formatMm(unitsToMm(units), locale, digits)} mm`

const formatters = new Map<string, Intl.NumberFormat>()

/** Cached formatter (live views format depths every frame). */
function mmFormat(locale: Locale, digits: number) {
  const id = `${locale}:${digits}`
  let f = formatters.get(id)
  if (!f) {
    f = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
    formatters.set(id, f)
  }
  return f
}

export const formatMm = (value: number, locale: Locale, digits = 2) => mmFormat(locale, digits).format(value)
