import { describeKeycode, dksSlot, gamepadLayout, modTapSlot, toggleKeySlot, isGamepadCode, isMidiCode, macroSlot, type GamepadStatus, type Locale, type MacroSummary } from '@open-air75he/protocol'
import i18n from '../i18n'

/** Gamepad input of a keycode, for `GamepadIcon` (the on / off key gets the controller icon). */
export function gamepadInput(code: number): number | null {
  if (isGamepadCode(code)) return code - 0x2600
  return code === 0x2620 ? 0x20 : null
}

/** Outline colors of gamepad and macro keys, on the keyboard and in the palette. */
export const MACRO_TINT = '#d97706'
/** Keys with an advanced function: dynamic keystroke, mod tap, toggle key. */
export const ADVANCED_TINT = '#eab308'
/** MIDI keys (notes, octave, sustain). */
export const MIDI_TINT = '#0ea5e9'

export interface KeycodeDisplay {
  label: string
  name: string
  /** A macro key whose slot has no macro. */
  empty: boolean
  tint?: string
  /** Small text under the label (the number of an advanced key). */
  sub?: string
}

/** How a keycode is shown: like `describeKeycode`, with macro keys named after their macro. */
export function keycodeDisplay(code: number, locale: Locale, macros: readonly (MacroSummary | null)[]): KeycodeDisplay {
  const info = describeKeycode(code)
  const slot = macroSlot(code)
  if (slot !== null) {
    const m = macros[slot] ?? null
    const n = slot + 1
    if (!m) return { label: info.label[locale], name: i18n.t('macros.keyEmpty', { n, lng: locale }), empty: true, tint: MACRO_TINT }
    const named = m.name.trim()
    return { label: named || info.label[locale], name: i18n.t('macros.keyName', { n, name: named || info.label[locale], lng: locale }), empty: false, tint: MACRO_TINT }
  }
  const advanced = ([['DKS', dksSlot(code)], ['MT', modTapSlot(code)], ['TK', toggleKeySlot(code)]] as const).find(([, n]) => n !== null)
  if (advanced) return { label: advanced[0], sub: String((advanced[1] ?? 0) + 1), name: info.name[locale], empty: false, tint: ADVANCED_TINT }
  return { label: info.label[locale], name: info.name[locale], empty: false, tint: isMidiCode(code) ? MIDI_TINT : undefined }
}

/** The gamepad keys do nothing now: disabled, or enabled but waiting for a restart. */
export function gamepadIdle(g: GamepadStatus | null): 'disabled' | 'restart' | null {
  if (!g) return null
  if (!g.settings.enabled) return 'disabled'
  return g.usbLayout !== gamepadLayout(g.settings) ? 'restart' : null
}
