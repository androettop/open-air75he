// Factory configuration of the three modes, as the firmware builds it (firmware/src/config.rs).

import { DEFAULT_KEY_SETTINGS, KC_GAME_MODE, KC_RGB_BRIGHTER, KC_RGB_COLOR_MODE, KC_RGB_DIMMER, KC_RGB_NEXT_EFFECT, KC_RGB_NEXT_SIDE, KC_RGB_PRESET, KC_TRNS, DKS_SLOTS, KEY_LAYOUT, EMPTY_DKS, EMPTY_MOD_TAP, MOD_TAP_SLOTS, TOGGLE_KEY_SLOTS, type Dks, type ModTap, type SocdMode, type KeySettings, type Lighting, type SocdPair } from '@open-air75he/protocol'

export const KEYS = KEY_LAYOUT.length
export const LAYERS = 8
export const LEDS = 96
export const MODES = 3
export const SOCD_PAIRS = 8
export const MACRO_SLOTS = 32
export const MACRO_STEPS = 120

/** HID usage of each key (firmware order); 0 = Fn. */
export const KEY_HID: readonly number[] = [
  41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 73, 76, 53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42, 75, 43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49, 78, 57, 4, 22, 7, 9, 10,
  11, 13, 14, 15, 51, 52, 40, 74, 225, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 82, 77, 224, 227, 226, 44, 230, 0, 228, 80, 81, 79,
]

const FN_LAYER = 1
const mo = (layer: number) => 0x2000 | (layer & 0x0f)
const consumer = (usage: number) => 0x1000 | (usage & 0x0fff)
const C = { prev: 0xb6, playPause: 0xcd, next: 0xb5, mute: 0xe2, volDown: 0xea, volUp: 0xe9 }
const MAC_TOP_ROW = [consumer(0x070), consumer(0x06f), consumer(0x29f), consumer(0x2a2), KC_RGB_DIMMER, KC_RGB_BRIGHTER, consumer(C.prev), consumer(C.playPause), consumer(C.next), consumer(C.mute), consumer(C.volDown), consumer(C.volUp)]

export type Rgb = [number, number, number]

export interface ModeConfig {
  name: string
  keymaps: number[][]
  keySettings: KeySettings[]
  socd: SocdPair[]
  dks: Dks[]
  modTaps: ModTap[]
  toggleKeys: number[]
  socdModes: SocdMode[]
  lighting: Lighting
  customColors: Rgb[]
  gameMode: boolean
  snapTap: boolean
  brightness: number
}

const NAMES = ['Gaming', 'Windows', 'macOS']
const GAMING = 0
const MAC = 2

function baseLayer(mac: boolean): number[] {
  return KEY_HID.map((hid) => {
    if (hid === 0) return mo(FN_LAYER)
    if (mac && hid === 0xe2) return 0xe3
    if (mac && hid === 0xe3) return 0xe2
    if (mac && hid === 0xe6) return 0xe7
    if (mac && hid >= 0x3a && hid <= 0x45) return MAC_TOP_ROW[hid - 0x3a]
    return hid
  })
}

const FN_KEYS: Record<number, number> = {
  0x3a: KC_RGB_DIMMER,
  0x3b: KC_RGB_BRIGHTER,
  0x3c: KC_RGB_NEXT_EFFECT,
  0x3d: KC_RGB_COLOR_MODE,
  0x3e: KC_RGB_NEXT_SIDE,
  0x40: consumer(C.prev),
  0x41: consumer(C.playPause),
  0x42: consumer(C.next),
  0x43: consumer(C.mute),
  0x44: consumer(C.volDown),
  0x45: consumer(C.volUp),
  0x27: KC_RGB_PRESET,
  0x0a: KC_GAME_MODE,
}

function fnLayer(mac: boolean): number[] {
  return KEY_HID.map((hid) => {
    if (mac && hid >= 0x3a && hid <= 0x45) return hid
    if (mac && hid === 0x2f) return KC_RGB_COLOR_MODE
    if (mac && hid === 0x30) return KC_RGB_NEXT_SIDE
    if (mac && hid === 0x31) return KC_RGB_NEXT_EFFECT
    if (hid >= 0x1e && hid <= 0x26) return KC_RGB_PRESET + (hid - 0x1e + 1)
    return FN_KEYS[hid] ?? KC_TRNS
  })
}

const keyIndex = (hid: number) => KEY_HID.indexOf(hid)

/** Factory configuration of mode `index` (0 Gaming, 1 Windows, 2 macOS). */
export function factoryMode(index: number): ModeConfig {
  const gaming = index === GAMING
  const mac = index === MAC
  const keymaps = Array.from({ length: LAYERS }, () => Array<number>(KEYS).fill(KC_TRNS))
  keymaps[0] = baseLayer(mac)
  keymaps[FN_LAYER] = fnLayer(mac)
  const settings: KeySettings = gaming ? { actuation: 71, rapidTrigger: true, continuous: false, rtPress: 11, rtRelease: 11 } : { ...DEFAULT_KEY_SETTINGS, actuation: 114 }
  const lighting: Lighting = gaming
    ? { key: { mode: 6, hue: 0, saturation: 255, value: 255, speed: 160, reverse: false, rainbow: true }, side: { mode: 1, hue: 0, saturation: 255, value: 255, speed: 160, rainbow: true } }
    : { key: { mode: 3, hue: 0, saturation: 0, value: 255, speed: 128, reverse: false, rainbow: false }, side: { mode: mac ? 0 : 2, hue: 0, saturation: 0, value: 255, speed: 128, rainbow: false } }
  return {
    name: NAMES[index] ?? `M${index + 1}`,
    keymaps,
    keySettings: Array.from({ length: KEYS }, () => ({ ...settings })),
    socd: gaming ? [[keyIndex(0x04), keyIndex(0x07)]] : [],
    dks: Array.from({ length: DKS_SLOTS }, () => EMPTY_DKS),
    modTaps: Array.from({ length: MOD_TAP_SLOTS }, () => EMPTY_MOD_TAP),
    toggleKeys: Array.from({ length: TOGGLE_KEY_SLOTS }, () => 0),
    socdModes: Array.from({ length: SOCD_PAIRS }, () => 'last' as const),
    lighting,
    customColors: Array.from({ length: KEYS }, (): Rgb => [255, 255, 255]),
    gameMode: gaming,
    snapTap: true,
    brightness: 60,
  }
}
