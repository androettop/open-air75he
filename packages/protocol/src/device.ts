/** Keyboard client in normal mode: open-air75he (configuration + OpenRGB) or NuPhy's stock firmware. */

import { HidChannel, hasUsagePage, PRODUCT_ID_APP, PRODUCT_ID_IAP, VENDOR_ID } from './hid'
import { ROUTINE_NAME_LEN, decodeNode, encodeNode, type Routine, type RoutineStatus, type RoutineSummary } from './routines'

/** Usage page of open-air75he's interface 1 (the one OpenRGB expects). */
export const CUSTOM_USAGE_PAGE = 0xff60
/** Interface 1 of the stock firmware uses usage page Generic Desktop / usage 0. */
export const STOCK_USAGE_PAGE = 0x0001
/** NuPhy bootloader interface. */
export const IAP_USAGE_PAGE = 0xff00

export type DeviceKind = 'custom' | 'stock' | 'bootloader' | 'unknown'

/** `navigator.hid.requestDevice` filters covering the keyboard's three modes. */
export const HID_FILTERS: HIDDeviceFilter[] = [
  { vendorId: VENDOR_ID, productId: PRODUCT_ID_APP, usagePage: CUSTOM_USAGE_PAGE, usage: 0x61 },
  { vendorId: VENDOR_ID, productId: PRODUCT_ID_APP, usagePage: STOCK_USAGE_PAGE, usage: 0x00 },
  { vendorId: VENDOR_ID, productId: PRODUCT_ID_IAP },
]

export function deviceKind(device: HIDDevice): DeviceKind {
  if (device.vendorId !== VENDOR_ID) return 'unknown'
  if (device.productId === PRODUCT_ID_IAP) return 'bootloader'
  if (device.productId !== PRODUCT_ID_APP) return 'unknown'
  if (hasUsagePage(device, CUSTOM_USAGE_PAGE)) return 'custom'
  if (device.collections.some((c) => c.usagePage === STOCK_USAGE_PAGE && c.usage === 0x00)) return 'stock'
  return 'unknown'
}

/** Configuration protocol version this client speaks. */
export const PROTOCOL_VERSION = 3

export interface DeviceInfo {
  protocol: number
  firmwareVersion: string
  keys: number
  layers: number
  leds: number
  modes: number
  socdPairs: number
  /** Started with Esc held: no gamepad interface (and, later, no routines). */
  safeMode: boolean
  macros: number
  macroSteps: number
  /** Gamepad interface present since boot. */
  usbLayout: GamepadLayout
  /** Macros and routines are encrypted with a passphrase. */
  encrypted: boolean
  /** Macros and routines can't be used now (locked, or safe mode). */
  dataLocked: boolean
  /** Dynamic keystroke keys per mode (0: the firmware predates them). */
  dksSlots: number
  /** Mod taps and toggle keys per mode (0: the firmware predates them). */
  modTapSlots: number
  toggleKeySlots: number
  /** The Snap Tap pairs have a mode each (Rapid Shift and the rest). */
  pairModes: boolean
  /** The calibrated travel of the keys can be read and written. */
  travel: boolean
  /** Touch sliders the keyboard has (`getSliders`); 0 on firmware without them. */
  sliders: number
  /** MIDI keys (`KC_MIDI`) and the USB MIDI interfaces. */
  midi: boolean
  /** The magnetic field at each key can be read (`getField`). */
  field: boolean
  /** The rest of every key can be measured again (`measureRest`). */
  rest: boolean
}

/**
 * Touch slider: a light swipe along keys `first..last` (one row, left to right) sends `forward`
 * for every key moved right and `back` for every key moved left. Global (not per mode).
 */
export interface TouchSlider {
  first: number
  last: number
  forward: number
  back: number
  /** Finger movement per step, in 1/16 keys (4–64; 16 = one key). */
  spacing: number
}

/** Finger movement per step of a new touch slider (1/16 keys): one key. */
export const SLIDER_SPACING = 16

export type EnrollState = 'idle' | 'first' | 'confirm' | 'match' | 'mismatch' | 'tooShort'
const ENROLL_STATES: EnrollState[] = ['idle', 'first', 'confirm', 'match', 'mismatch', 'tooShort']
export type ConfirmPurpose = 'read' | 'disable' | 'wipe'
const PURPOSES: (ConfirmPurpose | null)[] = [null, 'read', 'disable', 'wipe']

/** Encryption of macros and routines (passphrase typed on the keyboard). */
export interface SecurityStatus {
  encrypted: boolean
  /** Encrypted and the passphrase was typed: the data is in use. */
  unlocked: boolean
  /** Confirmed on the keyboard: macro steps and routine nodes can be read and changed. */
  readGranted: boolean
  /** Waiting for the passphrase on the keyboard. */
  prompting: boolean
  /** Choosing a new passphrase on the keyboard. */
  enrolling: boolean
  /** Deriving the key (about a second). */
  working: boolean
  /** Wrong three times or skipped: running without macros and routines. */
  lockedOut: boolean
  /** Macros and routines can be used. */
  available: boolean
  attemptsLeft: number
  enroll: EnrollState
  /** Characters typed so far (passphrase or enrolment). */
  length: number
  classes: { lower: boolean; upper: boolean; digit: boolean; symbol: boolean }
  iterations: number
  /** A confirmation waiting for Enter on the keyboard. */
  confirming: ConfirmPurpose | null
}

function parseSecurity(r: Uint8Array): SecurityStatus {
  const f = r[1]
  const c = r[5]
  return {
    encrypted: (f & 1) !== 0,
    unlocked: (f & 2) !== 0,
    readGranted: (f & 4) !== 0,
    prompting: (f & 8) !== 0,
    enrolling: (f & 16) !== 0,
    working: (f & 32) !== 0,
    lockedOut: (f & 64) !== 0,
    available: (f & 128) !== 0,
    attemptsLeft: r[2],
    enroll: ENROLL_STATES[r[3]] ?? 'idle',
    length: r[4],
    classes: { lower: (c & 1) !== 0, upper: (c & 2) !== 0, digit: (c & 4) !== 0, symbol: (c & 8) !== 0 },
    iterations: r[6] | (r[7] << 8) | (r[8] << 16) | (r[9] << 24),
    confirming: PURPOSES[r[10]] ?? null,
  }
}

export type GamepadLayout = 'none' | 'hid' | 'xinput'
const LAYOUTS: GamepadLayout[] = ['none', 'hid', 'xinput']

export interface GamepadSettings {
  enabled: boolean
  /** XInput (Xbox controller, Windows) instead of a standard HID gamepad. */
  xinput: boolean
  /** Keys not bound to the gamepad keep typing while it is on. */
  withKeyboard: boolean
  /** Keys bound to the gamepad send only gamepad input (else also the key on the layers below). */
  exclusive: boolean
  /** Each stick's travel is limited to a circle (no faster diagonals), like a real stick. */
  circular: boolean
}

export interface GamepadStatus {
  settings: GamepadSettings
  /** Switched on (a key can switch it off). */
  on: boolean
  /** Interface in use since boot; if it no longer matches the settings, a restart applies them. */
  usbLayout: GamepadLayout
}

/** Interface the settings ask for. */
export const gamepadLayout = (s: GamepadSettings): GamepadLayout => (!s.enabled ? 'none' : s.xinput ? 'xinput' : 'hid')

export type MacroStep = { kind: 'down' | 'up' | 'tap'; code: number } | { kind: 'wait'; ms: number }

/** Play once, repeat while the key is held, or repeat until pressed again. */
export type MacroRepeat = 'once' | 'hold' | 'toggle'
export const MACRO_REPEATS: readonly MacroRepeat[] = ['once', 'hold', 'toggle']

export interface Macro {
  name: string
  repeat: MacroRepeat
  /** Fixed delay after every key step (ms); 0 = the recorded waits. */
  fixedDelay: number
  steps: MacroStep[]
}

/** A stored macro without its steps. */
export interface MacroSummary {
  name: string
  repeat: MacroRepeat
  fixedDelay: number
  stepCount: number
}

export const MACRO_NAME_LEN = 12

const STEP_KINDS = { down: 1, up: 2, tap: 3, wait: 4 } as const

export function encodeStep(s: MacroStep): number {
  const arg = s.kind === 'wait' ? Math.min(Math.max(0, Math.round(s.ms)), 0xffffff) : s.code & 0xffff
  return ((STEP_KINDS[s.kind] << 24) | arg) >>> 0
}

function parseSliders(r: Uint8Array): (TouchSlider | null)[] {
  return Array.from({ length: r[2] }, (_, k) => {
    const o = 3 + 7 * k
    if (r[o] === 0xff) return null
    return { first: r[o], last: r[o + 1], forward: r[o + 2] | (r[o + 3] << 8), back: r[o + 4] | (r[o + 5] << 8), spacing: r[o + 6] }
  })
}

export function decodeStep(w: number): MacroStep | null {
  const kind = w >>> 24
  const arg = w & 0xffffff
  if (kind === 4) return { kind: 'wait', ms: arg }
  if (kind === 1) return { kind: 'down', code: arg & 0xffff }
  if (kind === 2) return { kind: 'up', code: arg & 0xffff }
  if (kind === 3) return { kind: 'tap', code: arg & 0xffff }
  return null
}

/** Firmware depth scale: 0 = at rest, 250 = bottomed out. */
export const DEPTH_FULL = 250
/** Total switch travel (the Air75 HE's magnetic Gateron switches). */
export const TRAVEL_MM = 3.5

export const unitsToMm = (units: number): number => (units / DEPTH_FULL) * TRAVEL_MM
export const mmToUnits = (mm: number): number => Math.round((mm / TRAVEL_MM) * DEPTH_FULL)

export const KEY_FLAG_RAPID_TRIGGER = 1 << 0
export const KEY_FLAG_RT_CONTINUOUS = 1 << 1

/** Analog settings of a key (in 0..250 units). */
export interface KeySettings {
  actuation: number
  rapidTrigger: boolean
  /** Continuous RT: re-arms at any depth, not only past the actuation point. */
  continuous: boolean
  rtPress: number
  rtRelease: number
}

export const DEFAULT_KEY_SETTINGS: KeySettings = {
  actuation: 100,
  rapidTrigger: false,
  continuous: false,
  rtPress: 15,
  rtRelease: 15,
}

/** What a dynamic keystroke binding does at one point of the travel. */
export type DksAction = 'none' | 'tap' | 'press' | 'release'
const DKS_ACTIONS: readonly DksAction[] = ['none', 'tap', 'press', 'release']

/** Points of the travel a dynamic keystroke acts at, in the order a full press crosses them. */
export const DKS_POINTS = ['down', 'bottom', 'lift', 'up'] as const
export const DKS_BINDINGS = 4
/** Closest the two points can be (0..250 units). */
export const DKS_MIN_GAP = 20
export const DKS_MIN = 5
export const DKS_MAX = 245

export interface DksBinding {
  /** Keycode sent (any key but gamepad inputs, transparent and dynamic keystrokes); 0 = none. */
  code: number
  /** One action per point (`DKS_POINTS`). */
  actions: readonly [DksAction, DksAction, DksAction, DksAction]
}

/**
 * Dynamic keystroke: sends up to four keys depending on how deep its key is pressed. A key uses
 * dynamic keystroke `n` with the keycode `KC_DKS + n`.
 */
export interface Dks {
  /** First point (0..250 units): crossed going down (`down`) and coming back up (`up`). */
  top: number
  /** Deep point: crossed going down (`bottom`) and when lifting from it (`lift`). */
  bottom: number
  bindings: readonly [DksBinding, DksBinding, DksBinding, DksBinding]
}

const EMPTY_BINDING: DksBinding = { code: 0, actions: ['none', 'none', 'none', 'none'] }

/** A dynamic keystroke with nothing bound (points at 1 mm and 3 mm). */
export const EMPTY_DKS: Dks = { top: 71, bottom: 214, bindings: [EMPTY_BINDING, EMPTY_BINDING, EMPTY_BINDING, EMPTY_BINDING] }

/** Both points within range and far enough apart, moving the other one if needed. */
export function clampDksPoints(top: number, bottom: number, moved: 'top' | 'bottom'): { top: number; bottom: number } {
  if (moved === 'top') {
    const t = Math.min(Math.max(Math.round(top), DKS_MIN), DKS_MAX - DKS_MIN_GAP)
    return { top: t, bottom: Math.max(bottom, t + DKS_MIN_GAP) }
  }
  const b = Math.min(Math.max(Math.round(bottom), DKS_MIN + DKS_MIN_GAP), DKS_MAX)
  return { top: Math.min(top, b - DKS_MIN_GAP), bottom: b }
}

function encodeDks(d: Dks): number[] {
  const actions = d.bindings.map((b) => b.actions.reduce((v, a, p) => v | (DKS_ACTIONS.indexOf(a) << (2 * p)), 0))
  return [d.top, d.bottom, ...d.bindings.flatMap((b) => [b.code & 0xff, (b.code >> 8) & 0xff]), ...actions]
}

function decodeDks(r: Uint8Array, o: number): Dks {
  const binding = (b: number): DksBinding => ({
    code: r[o + 2 + 2 * b] | (r[o + 3 + 2 * b] << 8),
    actions: [0, 1, 2, 3].map((p) => DKS_ACTIONS[(r[o + 2 + 2 * DKS_BINDINGS + b] >> (2 * p)) & 3]) as unknown as DksBinding['actions'],
  })
  return { top: r[o], bottom: r[o + 1], bindings: [binding(0), binding(1), binding(2), binding(3)] }
}

/** Mod tap: sends `tap` when tapped and `hold` while held (keycodes; 0 = none). */
export interface ModTap {
  tap: number
  hold: number
  /** Time after which the key is a hold (ms); another key going down also makes it one. */
  term: number
}

export const MOD_TAP_TERM_MIN = 50
export const MOD_TAP_TERM_MAX = 1000
export const EMPTY_MOD_TAP: ModTap = { tap: 0, hold: 0, term: 200 }

/**
 * How a Snap Tap pair picks the key to send while both are held: the last one pressed (Snap Tap),
 * the one pressed deeper (Rapid Shift; both once both are bottomed out), neither, or always its
 * first or second key.
 */
export type SocdMode = 'last' | 'deeper' | 'neutral' | 'first' | 'second'
export const SOCD_MODES: readonly SocdMode[] = ['last', 'deeper', 'neutral', 'first', 'second']

/** Snap Tap pair: two keys (indices) and how it picks the one to send. */
export interface SocdPair {
  a: number
  b: number
  mode: SocdMode
}

export interface ModeState {
  index: number
  name: string
  gameMode: boolean
  /** Snap Tap pairs apply (they are kept while off). */
  snapTap: boolean
  /** Global lighting brightness, 0..255. */
  brightness: number
}

export interface LayerState {
  /** Default layer (0 or the one set with `DF`). */
  defaultLayer: number
  /** Bitmap of active layers. */
  mask: number
  /** Position of the switch on the back (0 left, 1 middle, 2 right). */
  switchPosition: number
  /** Active mode. */
  mode: number
  /** Changes when a key changes a setting (the configuration should be re-read). */
  configRev: number
  gamepadOn: boolean
  recording: boolean
  /** Macro playing now. */
  playingMacro: number | null
  /** Macros and routines are encrypted. */
  encrypted: boolean
  /** Macros and routines can be used. */
  dataAvailable: boolean
  /** Confirmed on the keyboard: encrypted macros and routines can be read. */
  readGranted: boolean
  /** The keyboard is taking keys for itself (passphrase or confirmation). */
  keyboardBusy: boolean
}

export interface CalibrationState {
  active: boolean
  /** Keys that have bottomed out during calibration. */
  done: boolean[]
  /** The rest of the keys is being measured (`measureRest`). */
  measuringRest: boolean
  /** Keys whose sensor drift the last `measureRest` compensated. */
  compensated: number
}

/** Color mode: `precise` = gamma + calibrated white balance; `bright` = no correction. */
export type ColorMode = 'precise' | 'bright'

/** Key lighting effect. */
export interface KeyLighting {
  mode: number
  hue: number
  saturation: number
  /** Effect brightness (global brightness lives in the mode). */
  value: number
  speed: number
  /** Reversed direction (directional effects). */
  reverse: boolean
  /** Multicolor instead of the chosen color. */
  rainbow: boolean
}

/** Side bar lighting effect. */
export interface SideLighting {
  mode: number
  hue: number
  saturation: number
  /** Brightness of the bars' color (0 = off). */
  value: number
  speed: number
  /** Multicolor instead of the chosen color. */
  rainbow: boolean
}

export interface Lighting {
  key: KeyLighting
  side: SideLighting
  /**
   * Read only (firmware 1.11+): OpenRGB or SignalRGB drives the LEDs (Direct mode). Kept outside the
   * mode, so `key` is still the mode's own effect; setting the lighting gives the LEDs back.
   */
  host?: boolean
}

/** Which settings each effect supports. */
export interface EffectInfo<Id extends string> {
  id: Id
  mode: number
  color: boolean
  speed: boolean
  direction: boolean
}

const fx = <Id extends string>(id: Id, mode: number, color: boolean, speed: boolean, direction = false): EffectInfo<Id> => ({ id, mode, color, speed, direction })

/** Key effects, in display order. */
export const KEY_EFFECTS = [
  fx('spectrum', 1, false, true, true),
  fx('staircase', 2, true, false),
  fx('static', 3, true, false),
  fx('breathing', 4, true, true),
  fx('hundredFlowers', 5, false, true),
  fx('custom', 0, false, false),
  fx('wave', 6, true, true, true),
  fx('upDownWave', 7, true, true, true),
  fx('fountain', 8, true, true, true),
  fx('galaxy', 9, true, true),
  fx('rotation', 10, true, true, true),
  fx('tide', 11, true, true),
  fx('seaWave', 12, true, true),
  fx('ripple', 13, true, true),
  fx('constantRipple', 14, true, true),
  fx('singlePoint', 15, true, true),
  fx('grid', 16, true, true),
  fx('piano', 17, true, true),
  fx('flowingLight', 18, true, true),
  fx('fallingRain', 19, true, true),
  fx('waveBand', 22, true, true),
  fx('starry', 20, true, true),
  fx('firework', 21, true, true),
] as const

export type KeyEffectId = (typeof KEY_EFFECTS)[number]['id']

/** OpenRGB sends colors LED by LED. Stored as the mode's effect by firmware 1.10 and earlier only. */
export const KEY_MODE_DIRECT = 0xff
export const KEY_MODE_CUSTOM = 0

/** Side bar effects. */
export const SIDE_EFFECTS = [fx('flowingLight', 0, true, true), fx('neon', 1, false, true), fx('static', 2, true, false), fx('breathe', 3, true, true), fx('off', 4, false, false)] as const

export type SideEffectId = (typeof SIDE_EFFECTS)[number]['id']

const CMD = {
  getInfo: 0x40,
  getKeymap: 0x41,
  setKeymap: 0x42,
  getPressed: 0x43,
  getDepth: 0x44,
  getKeySettings: 0x45,
  setKeySettings: 0x46,
  save: 0x47,
  resetDefaults: 0x48,
  getSocd: 0x49,
  setSocd: 0x4a,
  getMode: 0x4b,
  setMode: 0x4c,
  setOptions: 0x4d,
  calibration: 0x4e,
  getLayerState: 0x4f,
  setHidMute: 0x50,
  colorCal: 0x51,
  lighting: 0x52,
  customColors: 0x53,
  ledFrame: 0x55,
  macroHeader: 0x56,
  macroSteps: 0x57,
  macroCommit: 0x58,
  macroRecord: 0x59,
  gamepad: 0x5a,
  macroPlay: 0x5b,
  routineHeader: 0x5c,
  routineNodes: 0x5d,
  routineCommit: 0x5e,
  routineStatus: 0x5f,
  routineRun: 0x60,
  secStatus: 0x61,
  secEnroll: 0x62,
  secEnable: 0x63,
  secConfirm: 0x64,
  secLock: 0x65,
  routinePeek: 0x66,
  switchKeys: 0x67,
  modeNames: 0x68,
  dks: 0x69,
  modTap: 0x6a,
  toggleKey: 0x6b,
  socdModes: 0x6c,
  travel: 0x6d,
  sliders: 0x6e,
  field: 0x6f,
} as const

const NODE_CHUNK = 4
const PEEK_CHUNK = 15

const MACRO_CHUNK = 14
const GAMEPAD_FLAGS = { enabled: 1, xinput: 2, withKeyboard: 4, exclusive: 8, circular: 16 } as const

const u32 = (r: Uint8Array, o: number) => (r[o] | (r[o + 1] << 8) | (r[o + 2] << 16) | (r[o + 3] << 24)) >>> 0
const le32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]

/** The switch on the back: a keycode per position (left, centre, right) and its position now. */
export interface SwitchState {
  position: number
  keys: [number, number, number]
}

/** Factory switch keys: modes M1, M2, M3. */
export const DEFAULT_SWITCH_KEYS: [number, number, number] = [0x2300, 0x2301, 0x2302]

function parseSwitch(r: Uint8Array): SwitchState {
  const k = (i: number) => r[2 + 2 * i] | (r[3 + 2 * i] << 8)
  return { position: r[1], keys: [k(0), k(1), k(2)] }
}

function parseGamepad(r: Uint8Array): GamepadStatus {
  const f = r[1]
  return {
    settings: { enabled: (f & 1) !== 0, xinput: (f & 2) !== 0, withKeyboard: (f & 4) !== 0, exclusive: (f & 8) !== 0, circular: (f & 16) !== 0 },
    on: r[2] !== 0,
    usbLayout: LAYOUTS[r[3]] ?? 'none',
  }
}

const KEYMAP_CHUNK = 29
const DEPTH_CHUNK = 30
const SETTINGS_CHUNK = 15
const NAME_LEN = 12
const CUSTOM_CHUNK = 19
const LED_FRAME_CHUNK = 20
/** OpenRGB DIRECT_SET_LEDS: `[09, n, (index, r, g, b) × n]`, up to 15 LEDs a report. */
const OPENRGB_DIRECT_SET_LEDS = 0x09
const DIRECT_CHUNK = 15

function parseLighting(r: Uint8Array): Lighting {
  return {
    key: { mode: r[1], hue: r[2], saturation: r[3], value: r[4], speed: r[5], reverse: (r[6] & 1) !== 0, rainbow: (r[6] & 2) !== 0 },
    side: { mode: r[7], hue: r[8], saturation: r[9], value: r[12], speed: r[10], rainbow: r[11] !== 0 },
    host: r[13] === 1,
  }
}

export class DeviceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeviceError'
  }
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function encodeSettings(s: KeySettings): number[] {
  const flags = (s.rapidTrigger ? KEY_FLAG_RAPID_TRIGGER : 0) | (s.continuous ? KEY_FLAG_RT_CONTINUOUS : 0)
  return [s.actuation, flags, s.rtPress, s.rtRelease]
}

/** Keyboard running open-air75he. */
export class Air75Device {
  readonly channel: HidChannel

  constructor(device: HIDDevice) {
    this.channel = new HidChannel(device)
  }

  get hid(): HIDDevice {
    return this.channel.device
  }

  open(): Promise<void> {
    return this.channel.open()
  }

  close(): Promise<void> {
    return this.channel.close()
  }

  async getInfo(): Promise<DeviceInfo> {
    const r = await this.channel.request([CMD.getInfo])
    return {
      protocol: r[1],
      firmwareVersion: `${r[2]}.${r[3]}.${r[4]}`,
      keys: r[5],
      layers: r[6],
      leds: r[7],
      modes: r[8],
      socdPairs: r[9],
      safeMode: (r[10] & 1) !== 0,
      macros: r[11],
      macroSteps: r[12],
      usbLayout: LAYOUTS[r[13]] ?? 'none',
      encrypted: (r[10] & 2) !== 0,
      dataLocked: (r[10] & 4) !== 0,
      dksSlots: r[14],
      modTapSlots: r[16],
      toggleKeySlots: r[17],
      pairModes: r[18] >= SOCD_MODES.length,
      travel: r[19] !== 0,
      sliders: r[20],
      midi: r[21] !== 0,
      field: r[22] !== 0,
      rest: r[23] !== 0,
    }
  }

  async getKeymap(layer: number, keys: number): Promise<number[]> {
    const codes: number[] = []
    for (let start = 0; start < keys; start += KEYMAP_CHUNK) {
      const r = await this.channel.request([CMD.getKeymap, layer, start, Math.min(KEYMAP_CHUNK, keys - start)])
      const count = r[3]
      for (let k = 0; k < count; k++) codes.push(r[4 + 2 * k] | (r[5 + 2 * k] << 8))
    }
    return codes
  }

  async setKeymap(layer: number, codes: readonly number[]): Promise<void> {
    for (let start = 0; start < codes.length; start += KEYMAP_CHUNK) {
      const chunk = codes.slice(start, start + KEYMAP_CHUNK)
      const payload = [CMD.setKeymap, layer, start, chunk.length]
      for (const c of chunk) payload.push(c & 0xff, (c >> 8) & 0xff)
      const r = await this.channel.request(payload)
      if (r[1] !== 0) throw new DeviceError(`The keyboard rejected the keymap (layer ${layer}, from ${start})`)
    }
  }

  async setKey(layer: number, index: number, code: number): Promise<void> {
    const r = await this.channel.request([CMD.setKeymap, layer, index, 1, code & 0xff, (code >> 8) & 0xff])
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected key ${index}`)
  }

  async getPressed(keys: number): Promise<boolean[]> {
    const r = await this.channel.request([CMD.getPressed])
    return Array.from({ length: keys }, (_, i) => (r[1 + (i >> 3)] & (1 << (i & 7))) !== 0)
  }

  /** Depth of each key in thousandths of full travel (0..1000). */
  async getDepths(keys: number): Promise<number[]> {
    const depths: number[] = []
    for (let start = 0; start < keys; start += DEPTH_CHUNK) {
      const r = await this.channel.request([CMD.getDepth, start, Math.min(DEPTH_CHUNK, keys - start)], 300)
      const count = r[2]
      for (let k = 0; k < count; k++) depths.push(r[3 + 2 * k] | (r[4 + 2 * k] << 8))
    }
    return depths
  }

  /**
   * Magnetic field at each key relative to its rest, in ADC counts (negative as when the key goes
   * down). While read, the keyboard holds its rest baselines and, with `lights`, shows the field on
   * its LEDs (full colour at `lights.full` counts) for 1.5 s.
   */
  async getField(keys: number, lights: { full: number } | null): Promise<number[]> {
    const field: number[] = []
    const full = lights ? Math.min(255, Math.max(1, Math.round(lights.full / 8))) : 0
    for (let start = 0; start < keys; start += 30) {
      const r = await this.channel.request([CMD.field, start, Math.min(30, keys - start), lights ? 1 : 0, full], 300)
      for (let k = 0; k < r[2]; k++) field.push(((r[3 + 2 * k] | (r[4 + 2 * k] << 8)) << 16) >> 16)
    }
    return field
  }

  /** Every touch slider, `null` where unused. */
  async getSliders(): Promise<(TouchSlider | null)[]> {
    return parseSliders(await this.channel.request([CMD.sliders, 0]))
  }

  /** Writes and saves every touch slider (`null`: unused). */
  async setSliders(sliders: readonly (TouchSlider | null)[]): Promise<(TouchSlider | null)[]> {
    const bytes = sliders.flatMap((s) => (s ? [s.first, s.last, s.forward & 0xff, s.forward >> 8, s.back & 0xff, s.back >> 8, s.spacing] : [0xff, 0xff, 0, 0, 0, 0, SLIDER_SPACING]))
    return parseSliders(await this.channel.request([CMD.sliders, 1, ...bytes], 2000))
  }

  async getKeySettings(keys: number): Promise<KeySettings[]> {
    const out: KeySettings[] = []
    for (let start = 0; start < keys; start += SETTINGS_CHUNK) {
      const r = await this.channel.request([CMD.getKeySettings, start, Math.min(SETTINGS_CHUNK, keys - start)])
      const count = r[2]
      for (let k = 0; k < count; k++) {
        const o = 3 + 4 * k
        out.push({
          actuation: r[o],
          rapidTrigger: (r[o + 1] & KEY_FLAG_RAPID_TRIGGER) !== 0,
          continuous: (r[o + 1] & KEY_FLAG_RT_CONTINUOUS) !== 0,
          rtPress: r[o + 2],
          rtRelease: r[o + 3],
        })
      }
    }
    return out
  }

  /** Updates the given keys' settings (index → settings), batching consecutive keys. */
  async setKeySettings(changes: ReadonlyMap<number, KeySettings>): Promise<void> {
    const indices = [...changes.keys()].sort((a, b) => a - b)
    let i = 0
    while (i < indices.length) {
      const start = indices[i]
      const run: KeySettings[] = []
      while (i < indices.length && indices[i] === start + run.length && run.length < SETTINGS_CHUNK) {
        run.push(changes.get(indices[i]) as KeySettings)
        i++
      }
      const r = await this.channel.request([CMD.setKeySettings, start, run.length, ...run.flatMap(encodeSettings)])
      if (r[1] !== 0) throw new DeviceError(`The keyboard rejected the key settings (from key ${start})`)
    }
  }

  /** The mode's Snap Tap pairs. `modes`: the firmware has a mode per pair (else all are `last`). */
  async getSocd(modes: boolean): Promise<SocdPair[]> {
    const r = await this.channel.request([CMD.getSocd])
    const m = modes ? await this.channel.request([CMD.socdModes, 0]) : null
    const pairs: SocdPair[] = []
    for (let k = 0; k < r[1]; k++) {
      const a = r[2 + 2 * k]
      const b = r[3 + 2 * k]
      if (a !== 0xff && b !== 0xff) pairs.push({ a, b, mode: (m && SOCD_MODES[m[3 + k]]) || 'last' })
    }
    return pairs
  }

  async setSocd(pairs: readonly SocdPair[], modes: boolean): Promise<void> {
    const r = await this.channel.request([CMD.setSocd, pairs.length, ...pairs.flatMap((p) => [p.a, p.b])])
    if (r[1] !== 0) throw new DeviceError('The keyboard rejected the Snap Tap pairs')
    if (modes) await this.channel.request([CMD.socdModes, 1, ...pairs.map((p) => SOCD_MODES.indexOf(p.mode))])
  }

  /** The mode's dynamic keystrokes, one per slot (none on firmware without them). */
  async getDks(slots: number): Promise<Dks[]> {
    const out: Dks[] = []
    for (let slot = 0; slot < slots; slot++) out.push(decodeDks(await this.channel.request([CMD.dks, 0, slot]), 3))
    return out
  }

  async setDks(slot: number, dks: Dks): Promise<void> {
    const r = await this.channel.request([CMD.dks, 1, slot, ...encodeDks(dks)])
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected dynamic keystroke ${slot + 1}`)
  }

  /** The mode's mod taps, one per slot. */
  async getModTaps(slots: number): Promise<ModTap[]> {
    const out: ModTap[] = []
    for (let slot = 0; slot < slots; slot++) {
      const r = await this.channel.request([CMD.modTap, 0, slot])
      out.push({ tap: r[3] | (r[4] << 8), hold: r[5] | (r[6] << 8), term: r[7] * 10 })
    }
    return out
  }

  async setModTap(slot: number, m: ModTap): Promise<void> {
    const term = Math.round(Math.min(Math.max(m.term, MOD_TAP_TERM_MIN), MOD_TAP_TERM_MAX) / 10)
    const r = await this.channel.request([CMD.modTap, 1, slot, m.tap & 0xff, m.tap >> 8, m.hold & 0xff, m.hold >> 8, term])
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected mod tap ${slot + 1}`)
  }

  /** Keycode of each of the mode's toggle keys. */
  async getToggleKeys(slots: number): Promise<number[]> {
    const out: number[] = []
    for (let slot = 0; slot < slots; slot++) {
      const r = await this.channel.request([CMD.toggleKey, 0, slot])
      out.push(r[3] | (r[4] << 8))
    }
    return out
  }

  async setToggleKey(slot: number, code: number): Promise<void> {
    const r = await this.channel.request([CMD.toggleKey, 1, slot, code & 0xff, code >> 8])
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected toggle key ${slot + 1}`)
  }

  async getMode(): Promise<ModeState> {
    const r = await this.channel.request([CMD.getMode])
    const nameBytes = r.slice(4, 4 + NAME_LEN)
    const end = nameBytes.indexOf(0)
    return {
      index: r[1],
      gameMode: (r[2] & 1) !== 0,
      snapTap: (r[2] & 2) === 0,
      brightness: r[3],
      name: decoder.decode(end >= 0 ? nameBytes.slice(0, end) : nameBytes),
    }
  }

  /** Every mode's name, in order. */
  async getModeNames(): Promise<string[]> {
    const r = await this.channel.request([CMD.modeNames])
    return Array.from({ length: r[1] }, (_, k) => {
      const bytes = r.slice(2 + NAME_LEN * k, 2 + NAME_LEN * (k + 1))
      const end = bytes.indexOf(0)
      return decoder.decode(end >= 0 ? bytes.slice(0, end) : bytes)
    })
  }

  /** What each position of the switch on the back does (left to right), and where it is now. */
  async getSwitch(): Promise<SwitchState> {
    return parseSwitch(await this.channel.request([CMD.switchKeys, 0]))
  }

  /** Sets (and saves) what each position of the switch does. */
  async setSwitch(keys: readonly [number, number, number]): Promise<SwitchState> {
    return parseSwitch(await this.channel.request([CMD.switchKeys, 1, ...keys.flatMap((k) => [k & 0xff, (k >> 8) & 0xff])], 2000))
  }

  /** Activates a mode. */
  async setMode(index: number): Promise<void> {
    const r = await this.channel.request([CMD.setMode, index], 3000)
    if (r[1] !== 0) throw new DeviceError(`Invalid mode: ${index}`)
  }

  async setOptions(o: { gameMode: boolean; snapTap: boolean; brightness: number; name?: string }): Promise<void> {
    const payload = [CMD.setOptions, (o.gameMode ? 1 : 0) | (o.snapTap ? 0 : 2), o.brightness]
    if (o.name !== undefined) {
      const name = new Uint8Array(NAME_LEN)
      name.set(encoder.encode(o.name.trim() || ' ').slice(0, NAME_LEN))
      payload.push(...name)
    }
    const r = await this.channel.request(payload)
    if (r[1] !== 0) throw new DeviceError('The keyboard rejected the options')
  }

  /** 0 = status, 1 = start, 2 = finish and save, 3 = factory reset, 4 = measure the rest again. */
  async calibration(action: 0 | 1 | 2 | 3 | 4, keys: number): Promise<CalibrationState> {
    const r = await this.channel.request([CMD.calibration, action], 2000)
    return {
      active: r[1] !== 0,
      done: Array.from({ length: keys }, (_, i) => (r[2 + (i >> 3)] & (1 << (i & 7))) !== 0),
      measuringRest: r[13] !== 0,
      compensated: r[14],
    }
  }

  /**
   * Measures every key's rest again, as the keyboard does at power-up (no key may be touched; it
   * takes ~40 ms). Keys whose sensor drifted since power-up get their travel shortened to match,
   * until power-off. Resolves with how many.
   */
  async measureRest(keys: number): Promise<number> {
    await this.calibration(4, keys)
    for (let tries = 0; tries < 20; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      const s = await this.calibration(0, keys)
      if (!s.measuringRest) return s.compensated
    }
    throw new DeviceError('The keyboard did not finish measuring the rest')
  }

  async getLayerState(): Promise<LayerState> {
    const r = await this.channel.request([CMD.getLayerState], 300)
    return {
      defaultLayer: r[1],
      mask: r[2],
      switchPosition: r[3],
      mode: r[4],
      configRev: r[5],
      gamepadOn: (r[6] & 1) !== 0,
      recording: (r[6] & 4) !== 0,
      playingMacro: (r[6] & 2) !== 0 ? r[7] : null,
      encrypted: (r[6] & 8) !== 0,
      dataAvailable: (r[6] & 16) !== 0,
      readGranted: (r[6] & 32) !== 0,
      keyboardBusy: (r[6] & 64) !== 0,
    }
  }

  async getSecurity(): Promise<SecurityStatus> {
    return parseSecurity(await this.channel.request([CMD.secStatus], 300))
  }

  /** Starts choosing a passphrase: the user types it on the keyboard, then again to confirm. */
  async startEnroll(): Promise<SecurityStatus> {
    return parseSecurity(await this.channel.request([CMD.secEnroll, 1]))
  }

  async cancelEnroll(): Promise<SecurityStatus> {
    return parseSecurity(await this.channel.request([CMD.secEnroll, 2]))
  }

  /** Encrypts macros and routines with the enrolled passphrase (`salt`: 16 random bytes). */
  async enableEncryption(salt: Uint8Array): Promise<void> {
    const r = await this.channel.request([CMD.secEnable, ...salt.slice(0, 16)])
    if (r[1] !== 0) throw new DeviceError('The keyboard could not start the encryption')
  }

  /** Asks the user to confirm on the keyboard (Enter); the result shows in `getSecurity`. */
  async requestConfirm(purpose: ConfirmPurpose): Promise<void> {
    const r = await this.channel.request([CMD.secConfirm, PURPOSES.indexOf(purpose)])
    if (r[1] !== 0) throw new DeviceError('The keyboard refused the request')
  }

  async cancelConfirm(): Promise<void> {
    await this.channel.request([CMD.secConfirm, 0])
  }

  /** Locks the encrypted data now (the keyboard asks for the passphrase again). */
  async lock(): Promise<void> {
    await this.channel.request([CMD.secLock])
  }

  /** Header of a stored macro, or null if the slot is empty. */
  async getMacroSummary(slot: number): Promise<MacroSummary | null> {
    const r = await this.channel.request([CMD.macroHeader, 0, slot])
    if (r[2] !== 1) return null
    const nameBytes = r.slice(7, 7 + MACRO_NAME_LEN)
    const end = nameBytes.indexOf(0)
    return {
      name: decoder.decode(end >= 0 ? nameBytes.slice(0, end) : nameBytes),
      stepCount: r[3],
      repeat: MACRO_REPEATS[r[4]] ?? 'once',
      fixedDelay: r[5] | (r[6] << 8),
    }
  }

  /** Every slot's header (null = empty). */
  async getMacroSummaries(slots: number): Promise<(MacroSummary | null)[]> {
    return Promise.all(Array.from({ length: slots }, (_, i) => this.getMacroSummary(i)))
  }

  async getMacro(slot: number): Promise<Macro | null> {
    const h = await this.getMacroSummary(slot)
    if (!h) return null
    const steps: MacroStep[] = []
    for (let start = 0; start < h.stepCount; start += MACRO_CHUNK) {
      const r = await this.channel.request([CMD.macroSteps, 0, slot, start, Math.min(MACRO_CHUNK, h.stepCount - start)])
      for (let k = 0; k < r[3]; k++) {
        const s = decodeStep(u32(r, 4 + 4 * k))
        if (s) steps.push(s)
      }
    }
    return { name: h.name, repeat: h.repeat, fixedDelay: h.fixedDelay, steps }
  }

  /** Stores a macro (rewrites one flash sector). */
  async setMacro(slot: number, m: Macro, maxSteps: number): Promise<void> {
    const steps = m.steps.slice(0, maxSteps).map(encodeStep)
    const name = new Uint8Array(MACRO_NAME_LEN)
    name.set(encoder.encode(m.name.trim()).slice(0, MACRO_NAME_LEN))
    const delay = Math.min(Math.max(0, Math.round(m.fixedDelay)), 0xffff)
    await this.channel.request([CMD.macroHeader, 1, slot, steps.length, MACRO_REPEATS.indexOf(m.repeat), delay & 0xff, delay >> 8, ...name])
    for (let start = 0; start < steps.length; start += MACRO_CHUNK) {
      const chunk = steps.slice(start, start + MACRO_CHUNK)
      await this.channel.request([CMD.macroSteps, 1, slot, start, chunk.length, ...chunk.flatMap(le32)])
    }
    const r = await this.channel.request([CMD.macroCommit, slot, 1], 2000)
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected macro ${slot + 1}`)
  }

  async eraseMacro(slot: number): Promise<void> {
    const r = await this.channel.request([CMD.macroCommit, slot, 2], 2000)
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected macro ${slot + 1}`)
  }

  /** Starts recording key presses on the keyboard (mute its output meanwhile). */
  async startRecording(): Promise<void> {
    await this.channel.request([CMD.macroRecord, 1, 0])
  }

  async stopRecording(): Promise<void> {
    await this.channel.request([CMD.macroRecord, 2, 0])
  }

  /** Recording state and the steps recorded so far. */
  async getRecording(): Promise<{ recording: boolean; steps: MacroStep[] }> {
    const steps: MacroStep[] = []
    let recording = false
    for (let start = 0; ; start += MACRO_CHUNK) {
      const r = await this.channel.request([CMD.macroRecord, 3, start], 300)
      recording = r[1] !== 0
      const total = r[2]
      for (let k = 0; k < r[4]; k++) {
        const s = decodeStep(u32(r, 5 + 4 * k))
        if (s) steps.push(s)
      }
      if (start + MACRO_CHUNK >= total || r[4] === 0) break
    }
    return { recording, steps }
  }

  /** Plays a stored macro (null stops it). */
  async playMacro(slot: number | null): Promise<void> {
    await this.channel.request([CMD.macroPlay, slot ?? 0xff])
  }

  async getGamepad(): Promise<GamepadStatus> {
    return parseGamepad(await this.channel.request([CMD.gamepad, 0, 0]))
  }

  /** Applies and saves the gamepad settings; interface changes need `restart`. */
  async setGamepad(s: GamepadSettings): Promise<GamepadStatus> {
    const flags = (Object.keys(GAMEPAD_FLAGS) as (keyof GamepadSettings)[]).reduce((f, k) => (s[k] ? f | GAMEPAD_FLAGS[k] : f), 0)
    return parseGamepad(await this.channel.request([CMD.gamepad, 1, flags], 2000))
  }

  async getRoutineSummary(slot: number): Promise<RoutineSummary | null> {
    const r = await this.channel.request([CMD.routineHeader, 0, slot])
    if (r[2] !== 1) return null
    const nameBytes = r.slice(5, 5 + ROUTINE_NAME_LEN)
    const end = nameBytes.indexOf(0)
    return { name: decoder.decode(end >= 0 ? nameBytes.slice(0, end) : nameBytes), enabled: r[4] !== 0, nodeCount: r[3] }
  }

  async getRoutineSummaries(slots: number): Promise<(RoutineSummary | null)[]> {
    return Promise.all(Array.from({ length: slots }, (_, i) => this.getRoutineSummary(i)))
  }

  async getRoutine(slot: number): Promise<Routine | null> {
    const h = await this.getRoutineSummary(slot)
    if (!h) return null
    const nodes = []
    for (let start = 0; start < h.nodeCount; start += NODE_CHUNK) {
      const r = await this.channel.request([CMD.routineNodes, 0, slot, start, Math.min(NODE_CHUNK, h.nodeCount - start)])
      for (let k = 0; k < r[3]; k++) nodes.push(decodeNode(r, 4 + 12 * k))
    }
    return { name: h.name, enabled: h.enabled, nodes }
  }

  /** Stores a routine (rewrites one flash sector; running routines stop). */
  async setRoutine(slot: number, routine: Routine): Promise<void> {
    const name = new Uint8Array(ROUTINE_NAME_LEN)
    name.set(encoder.encode(routine.name.trim()).slice(0, ROUTINE_NAME_LEN))
    await this.channel.request([CMD.routineHeader, 1, slot, routine.nodes.length, routine.enabled ? 1 : 0, ...name])
    for (let start = 0; start < routine.nodes.length; start += NODE_CHUNK) {
      const chunk = routine.nodes.slice(start, start + NODE_CHUNK)
      await this.channel.request([CMD.routineNodes, 1, slot, start, chunk.length, ...chunk.flatMap(encodeNode)])
    }
    const r = await this.channel.request([CMD.routineCommit, slot, 1], 2000)
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected routine ${slot + 1}`)
  }

  async eraseRoutine(slot: number): Promise<void> {
    const r = await this.channel.request([CMD.routineCommit, slot, 2], 2000)
    if (r[1] !== 0) throw new DeviceError(`The keyboard rejected routine ${slot + 1}`)
  }

  async getRoutineStatus(): Promise<RoutineStatus> {
    const r = await this.channel.request([CMD.routineStatus], 300)
    const view = new DataView(r.buffer, r.byteOffset, r.byteLength)
    return { running: r[1], disabled: r[2] !== 0, vars: Array.from({ length: 8 }, (_, k) => view.getInt32(5 + 4 * k, true)) }
  }

  /**
   * Live values of routine `slot`'s sensor nodes (0 for the other nodes), in node order. The
   * keyboard evaluates them while asked for (a couple of seconds after each call).
   */
  async getRoutineSensors(slot: number, count: number): Promise<number[]> {
    const values: number[] = []
    for (let start = 0; start < count; start += PEEK_CHUNK) {
      const r = await this.channel.request([CMD.routinePeek, slot, start], 300)
      const view = new DataView(r.buffer, r.byteOffset, r.byteLength)
      for (let k = 0; k < r[3] && start + k < count; k++) values.push(view.getInt32(4 + 4 * k, true))
      if (r[3] === 0) break
    }
    return values
  }

  /** Runs a routine now (null stops them all). */
  async runRoutine(slot: number | null): Promise<void> {
    await this.channel.request([CMD.routineRun, slot ?? 0xff])
  }

  /** Restarts the keyboard (it disconnects and comes back with the new USB interfaces). */
  async restart(): Promise<void> {
    await this.channel.request([CMD.gamepad, 2, 0])
  }

  /** Colour calibration as the keyboard stores it: key gains (r, g, b), precise mode, side bar gains. */
  async getColorCal(): Promise<number[]> {
    const r = await this.channel.request([CMD.colorCal, 0])
    return [...r.slice(1, 8)]
  }

  /** Applies a colour calibration (persisted by `save`). */
  async setColorCal(cal: readonly number[]): Promise<void> {
    await this.channel.request([CMD.colorCal, 1, ...cal.slice(0, 7)])
  }

  async getColorMode(): Promise<ColorMode> {
    return (await this.getColorCal())[3] !== 0 ? 'precise' : 'bright'
  }

  /** Changes the color mode (applies immediately; persisted by `save`), keeping the calibration. */
  async setColorMode(mode: ColorMode): Promise<void> {
    const cal = await this.getColorCal()
    await this.setColorCal([...cal.slice(0, 3), mode === 'precise' ? 1 : 0, ...cal.slice(4)])
  }

  /** Travel of each key as measured by the calibration (sensor counts). */
  async getTravel(keys: number): Promise<number[]> {
    const travel: number[] = []
    for (let start = 0; start < keys; start += KEYMAP_CHUNK) {
      const r = await this.channel.request([CMD.travel, 0, start, Math.min(KEYMAP_CHUNK, keys - start)])
      for (let k = 0; k < r[3]; k++) travel.push(r[4 + 2 * k] | (r[5 + 2 * k] << 8))
    }
    return travel
  }

  /** Stores the travel of every key, as if it had just been calibrated. */
  async setTravel(travel: readonly number[]): Promise<void> {
    for (let start = 0; start < travel.length; start += KEYMAP_CHUNK) {
      const chunk = travel.slice(start, start + KEYMAP_CHUNK)
      const r = await this.channel.request([CMD.travel, 1, start, chunk.length, ...chunk.flatMap((t) => [t & 0xff, t >> 8])])
      if (r[1] !== 0) throw new DeviceError('The keyboard rejected the calibration')
    }
    await this.channel.request([CMD.travel, 2], 2000)
  }

  /** Stops sending keys to the host for 1.5 s; must be renewed while capturing keys. */
  async setHidMute(on: boolean): Promise<void> {
    await this.channel.request([CMD.setHidMute, on ? 1 : 0], 300)
  }

  async save(): Promise<void> {
    await this.channel.request([CMD.save], 2000)
  }

  async resetDefaults(): Promise<void> {
    await this.channel.request([CMD.resetDefaults], 2000)
  }

  async getLighting(): Promise<Lighting> {
    return parseLighting(await this.channel.request([CMD.lighting, 0]))
  }

  async setLighting(l: Lighting): Promise<void> {
    const k = l.key
    const s = l.side
    const dir = (k.reverse ? 1 : 0) | (k.rainbow ? 2 : 0)
    await this.channel.request([CMD.lighting, 1, k.mode, k.hue, k.saturation, k.value, k.speed, dir, s.mode, s.hue, s.saturation, s.speed, s.rainbow ? 1 : 0, s.value])
  }

  /** Per-key colors of the Custom effect (`[r, g, b]` per key). */
  async getCustomColors(keys: number): Promise<[number, number, number][]> {
    const out: [number, number, number][] = []
    for (let start = 0; start < keys; start += CUSTOM_CHUNK) {
      const r = await this.channel.request([CMD.customColors, 0, start, Math.min(CUSTOM_CHUNK, keys - start)])
      for (let k = 0; k < r[2]; k++) out.push([r[3 + 3 * k], r[4 + 3 * k], r[5 + 3 * k]])
    }
    return out
  }

  /** Updates the given keys' colors (index → color), batching consecutive keys. */
  async setCustomColors(changes: ReadonlyMap<number, readonly [number, number, number]>): Promise<void> {
    const indices = [...changes.keys()].sort((a, b) => a - b)
    let i = 0
    while (i < indices.length) {
      const start = indices[i]
      const run: number[] = []
      while (i < indices.length && indices[i] === start + run.length / 3 && run.length / 3 < CUSTOM_CHUNK) {
        run.push(...(changes.get(indices[i]) as readonly number[]))
        i++
      }
      await this.channel.request([CMD.customColors, 1, start, run.length / 3, ...run])
    }
  }

  /**
   * Sets the color of every LED from `colors[0]` on, while the host drives them (Direct mode, set
   * with `setLighting` and `key.mode` = `KEY_MODE_DIRECT`). OpenRGB's DIRECT_SET_LEDS, 15 a report,
   * without answers.
   */
  async setDirectLeds(colors: readonly (readonly [number, number, number])[]): Promise<void> {
    for (let start = 0; start < colors.length; start += DIRECT_CHUNK) {
      const count = Math.min(DIRECT_CHUNK, colors.length - start)
      const bytes = [OPENRGB_DIRECT_SET_LEDS, count]
      for (let k = 0; k < count; k++) bytes.push(start + k, ...colors[start + k])
      await this.channel.send(bytes)
    }
  }

  /**
   * Colors of the last frame sent to the LEDs (for the live preview). If the chunks come from
   * different frames, retries once to avoid showing a torn frame.
   */
  async getLedColors(leds: number): Promise<[number, number, number][]> {
    for (let attempt = 0; ; attempt++) {
      const out: [number, number, number][] = []
      const frames = new Set<number>()
      for (let start = 0; start < leds; start += LED_FRAME_CHUNK) {
        const count = Math.min(LED_FRAME_CHUNK, leds - start)
        const r = await this.channel.request([CMD.ledFrame, start, count], 300)
        frames.add(r[3])
        for (let k = 0; k < r[2]; k++) out.push([r[4 + 3 * k], r[5 + 3 * k], r[6 + 3 * k]])
      }
      if (frames.size === 1 || attempt >= 1) return out
    }
  }
}

/** Asks the keyboard (open-air75he or stock firmware) to enter update mode. */
export async function requestBootloader(device: HIDDevice): Promise<void> {
  const channel = new HidChannel(device)
  await channel.open()
  await channel.send([0x55, 0x06, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x01])
  await channel.close().catch(() => undefined)
}
