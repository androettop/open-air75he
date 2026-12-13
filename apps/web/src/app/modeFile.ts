import { DKS_BINDINGS, DKS_MAX, DKS_MIN, DKS_MIN_GAP, DKS_SLOTS, MOD_TAP_SLOTS, MOD_TAP_TERM_MAX, MOD_TAP_TERM_MIN, SOCD_MODES, TOGGLE_KEY_SLOTS, type Dks, type ModTap, type SocdMode, type KeySettings, type Lighting } from '@open-air75he/protocol'
import type { ModeData } from '../state/keyboardContext'

/** Exported mode file (JSON). */
export interface ModeFile {
  format: 'open-air75he-mode'
  version: 2
  name: string
  gameMode: boolean
  /** Missing in files from before Snap Tap could be switched off (= on). */
  snapTap?: boolean
  brightness: number
  keymaps: number[][]
  keySettings: KeySettings[]
  /** Snap Tap pairs (key indices). */
  socd: [number, number][]
  /** Dynamic keystrokes by slot (the keys using them are in `keymaps`, as `KC_DKS + slot`). */
  dks?: Dks[]
  /** Mod taps and toggle keys by slot (`KC_MOD_TAP + slot`, `KC_TOGGLE_KEY + slot`). */
  modTaps?: ModTap[]
  toggleKeys?: number[]
  /** Mode of each pair in `socd`. */
  socdModes?: SocdMode[]
  lighting: Lighting
  customColors: [number, number, number][]
}

export class ModeFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ModeFileError'
  }
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const byte = (v: unknown): v is number => isInt(v, 0, 255)

function checkKeySettings(v: unknown): v is KeySettings {
  if (typeof v !== 'object' || v === null) return false
  const k = v as Record<string, unknown>
  return byte(k.actuation) && typeof k.rapidTrigger === 'boolean' && typeof k.continuous === 'boolean' && byte(k.rtPress) && byte(k.rtRelease)
}

const DKS_ACTIONS: readonly unknown[] = ['none', 'tap', 'press', 'release']

function checkDks(v: unknown): v is Dks {
  if (typeof v !== 'object' || v === null) return false
  const d = v as Record<string, unknown>
  return (
    isInt(d.top, DKS_MIN, DKS_MAX - DKS_MIN_GAP) &&
    isInt(d.bottom, (d.top as number) + DKS_MIN_GAP, DKS_MAX) &&
    Array.isArray(d.bindings) &&
    d.bindings.length === DKS_BINDINGS &&
    d.bindings.every((b: unknown) => {
      const { code, actions } = (b ?? {}) as { code?: unknown; actions?: unknown }
      return isInt(code, 0, 0xffff) && Array.isArray(actions) && actions.length === 4 && actions.every((a) => DKS_ACTIONS.includes(a))
    })
  )
}

function checkModTap(v: unknown): v is ModTap {
  if (typeof v !== 'object' || v === null) return false
  const m = v as Record<string, unknown>
  return isInt(m.tap, 0, 0xffff) && isInt(m.hold, 0, 0xffff) && isInt(m.term, MOD_TAP_TERM_MIN, MOD_TAP_TERM_MAX)
}

function checkLighting(v: unknown): v is Lighting {
  if (typeof v !== 'object' || v === null) return false
  const { key, side } = v as { key?: Record<string, unknown>; side?: Record<string, unknown> }
  if (!key || !side) return false
  return (
    byte(key.mode) &&
    byte(key.hue) &&
    byte(key.saturation) &&
    byte(key.value) &&
    byte(key.speed) &&
    typeof key.reverse === 'boolean' &&
    typeof key.rainbow === 'boolean' &&
    byte(side.mode) &&
    byte(side.hue) &&
    byte(side.saturation) &&
    byte(side.speed) &&
    typeof side.rainbow === 'boolean'
  )
}

/** A mode as a file. */
export function modeFileOf(d: ModeData): ModeFile {
  return {
    format: 'open-air75he-mode',
    version: 2,
    name: d.mode.name,
    gameMode: d.mode.gameMode,
    snapTap: d.mode.snapTap,
    brightness: d.mode.brightness,
    keymaps: d.keymaps,
    keySettings: d.keySettings,
    socd: d.socd.map((p) => [p.a, p.b]),
    socdModes: d.socd.map((p) => p.mode),
    dks: d.dks,
    modTaps: d.modTaps,
    toggleKeys: d.toggleKeys,
    lighting: { key: d.lighting.key, side: d.lighting.side },
    customColors: d.customColors,
  }
}

/** Validates an imported file against the connected keyboard's shape. */
export function parseModeFile(text: string, keys: number, layers: number): ModeFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new ModeFileError('json')
  }
  const p = data as Partial<ModeFile>
  const ok =
    p.format === 'open-air75he-mode' &&
    p.version === 2 &&
    typeof p.name === 'string' &&
    typeof p.gameMode === 'boolean' &&
    (p.snapTap === undefined || typeof p.snapTap === 'boolean') &&
    byte(p.brightness) &&
    Array.isArray(p.keymaps) &&
    p.keymaps.length === layers &&
    p.keymaps.every((l) => Array.isArray(l) && l.length === keys && l.every((c) => isInt(c, 0, 0xffff))) &&
    Array.isArray(p.keySettings) &&
    p.keySettings.length === keys &&
    p.keySettings.every(checkKeySettings) &&
    Array.isArray(p.socd) &&
    p.socd.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every((i) => isInt(i, 0, keys - 1))) &&
    (p.dks === undefined || (Array.isArray(p.dks) && p.dks.length <= DKS_SLOTS && p.dks.every(checkDks))) &&
    (p.modTaps === undefined || (Array.isArray(p.modTaps) && p.modTaps.length <= MOD_TAP_SLOTS && p.modTaps.every(checkModTap))) &&
    (p.toggleKeys === undefined || (Array.isArray(p.toggleKeys) && p.toggleKeys.length <= TOGGLE_KEY_SLOTS && p.toggleKeys.every((c) => isInt(c, 0, 0xffff)))) &&
    (p.socdModes === undefined || (Array.isArray(p.socdModes) && p.socdModes.every((m) => (SOCD_MODES as readonly unknown[]).includes(m)))) &&
    checkLighting(p.lighting) &&
    Array.isArray(p.customColors) &&
    p.customColors.length === keys &&
    p.customColors.every((c) => Array.isArray(c) && c.length === 3 && c.every(byte))
  if (!ok) throw new ModeFileError('shape')
  return p as ModeFile
}

/** Downloads mode `index` as a JSON file (`open-air75he-M1-Gaming.json`). */
export function downloadMode(mode: ModeFile, index: number) {
  const blob = new Blob([JSON.stringify(mode, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const name = mode.name.trim().replace(/[^\w-]+/g, '_')
  a.download = `open-air75he-M${index + 1}${name ? `-${name}` : ''}.json`
  a.click()
  URL.revokeObjectURL(url)
}
